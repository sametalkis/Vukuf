import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { randomSecret, storeKey } from '../src/sync/crypto';

vi.mock('../src/store/useStore', () => ({ useStore: { setState: vi.fn() } }));
let storage: typeof import('../src/sync/storage');
let engine: typeof import('../src/sync/engine');

beforeEach(async () => {
    vi.resetModules();
    vi.stubGlobal('indexedDB', new IDBFactory());
    vi.stubGlobal('BroadcastChannel', class { postMessage() {} addEventListener() {} });
    vi.stubGlobal('navigator', { onLine: true });
    vi.stubGlobal('localStorage', { getItem: () => JSON.stringify({ state: {
        records: [], recordTypes: [], runningRecord: {
            id: 'local', recordTypeId: 'activity', startTime: '2026-12-19T12:00:00Z',
        },
    } }) });
    storage = await import('../src/sync/storage');
    await storage.syncStorage.getItem('simple-time-tracker');
    await storage.setMeta('credentials', { ...await storeKey(randomSecret()),
        vaultId: 'test', keyVersion: 1, token: 'local', role: 'write' });
    engine = await import('../src/sync/engine');
});
afterEach(async () => { (await storage.database()).close(); vi.unstubAllGlobals(); });

it('pulls the new revision on conflict, then resumes the same job after a lost commit reply', async () => {
    const starts: [string, number][] = [];
    let revision = 0;
    vi.stubGlobal('fetch', async (url: string, options: RequestInit) => {
        if (url.endsWith('/meta')) return Response.json({ initialized: true, keyVersion: 1, serverTime: Date.now() });
        if (url.includes('/packets?')) {
            if (revision === 1 && url.includes('after=0')) {
                const { seal, encode } = await import('../src/sync/crypto');
                const auth = await storage.getMeta<{ key: CryptoKey }>('credentials');
                const box = await seal(auth!.key, await encode([]), 'data:test:1:remote:0');
                return Response.json({ packets: [{ id: 'remote:0', box, seq: 1 }], more: false });
            }
            return Response.json({ packets: [], more: false });
        }
        if (url.endsWith('/commit')) {
            if (revision++ === 0) return Response.json({ error: 'revision_conflict' }, { status: 409 });
            throw new Error('simulated lost reply');
        }
        if (options.method === 'POST') {
            starts.push([url, JSON.parse(String(options.body)).expectedSeq]);
            return Response.json({ complete: revision === 2 });
        }
        return Response.json({ ok: true });
    });
    await engine.syncNow();
    expect(starts.map(s => s[1])).toEqual([0, 1]);
    expect(starts[0][0]).not.toBe(starts[1][0]);
    expect(await storage.pendingOperations()).toHaveLength(1);
    expect(await storage.getMeta('uploadJob')).toBeDefined();
    await engine.syncNow();
    expect(starts[2]).toEqual(starts[1]);
    expect(await storage.pendingOperations()).toHaveLength(0);
    expect(await storage.getMeta('uploadJob')).toBeUndefined();
});

it('keeps a conflicting offline start local until the parallel sessions are reviewed', async () => {
    const [local] = await storage.pendingOperations();
    await storage.ingest([{ ...local, deviceId: 'other', id: 'remote-op', entityId: 'remote',
        value: { ...local.value!, id: 'remote' } }], 3);
    const fetch = vi.fn(async (url: string) => Response.json(url.endsWith('/meta')
        ? { initialized: true, keyVersion: 1, serverTime: Date.now() } : { packets: [], more: false }));
    vi.stubGlobal('fetch', fetch);
    await engine.syncNow();
    expect(engine.getSyncState().errorCode).toBe('parallel_sessions');
    expect(engine.getSyncState().activeSessions).toHaveLength(2);
    expect(fetch.mock.calls.some(([url]) => url.includes('/uploads/'))).toBe(false);
    expect(await storage.pendingOperations()).toEqual([local]);
    expect(await storage.getMeta('cursor')).toBe(3);
    const chosen = engine.getSyncState().activeSessions.find(s => s.id === 'local')!;
    const remaining = engine.getSyncState().activeSessions.find(s => s.id === 'remote')!;
    await storage.finishReviewedSession(chosen, new Date('2026-12-19T12:15:00Z'));
    expect((await storage.uploadSnapshot()).needsReview).toBe(false);
    await expect(storage.finishReviewedSession(remaining)).rejects.toThrow();
    expect(await storage.pendingOperations()).toHaveLength(2);
});

it('stops after one retry under continuous contention without losing the outbox', async () => {
    let begins = 0;
    vi.stubGlobal('fetch', async (url: string) => {
        if (url.includes('/uploads/')) {
            begins++;
            return Response.json({ error: 'revision_conflict' }, { status: 409 });
        }
        return Response.json({ initialized: false, keyVersion: 1, serverTime: Date.now() });
    });
    await engine.syncNow();
    expect(begins).toBe(2);
    expect(engine.getSyncState().errorCode).toBe('revision_conflict');
    expect(await storage.pendingOperations()).toHaveLength(1);
    expect(await storage.getMeta('uploadJob')).toBeUndefined();
});

it('publishes only the last session and keeps the old cursor when a later page fails', async () => {
    const [local] = await storage.pendingOperations();
    await storage.acknowledge([local.id]);
    const { seal, encode } = await import('../src/sync/crypto');
    const auth = await storage.getMeta<{ key: CryptoKey }>('credentials');
    const { useStore } = await import('../src/store/useStore');
    let previous = local;
    const packets = [];
    for (const seq of [1, 2, 3]) {
        const startTime = '2026-12-19T1' + (2 + seq) + ':00:00Z';
        const stop = { ...previous, id: 'stop-' + seq, parents: [previous.id],
            value: { ...previous.value!, endTime: startTime, duration: 3600 } };
        const id = 'new-' + seq;
        const start = { ...local, id, entityId: id, value: { id, recordTypeId: 'activity', startTime } };
        const box = await seal(auth!.key, await encode([stop, start]), 'data:test:1:' + id);
        packets.push({ seq, id, box });
        previous = start;
    }
    let fail = true;
    const cursors: number[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
        if (url.endsWith('/meta')) return Response.json({ initialized: true, keyVersion: 1, serverTime: Date.now() });
        const after = Number(new URL(url, 'http://localhost').searchParams.get('after'));
        cursors.push(after);
        if (fail && after === 1) throw new Error('network interruption');
        return Response.json({ packets: packets.slice(after, after + 1), more: after + 1 < packets.length });
    });
    await engine.syncNow();
    expect(engine.getSyncState().error).toBe('network interruption');
    expect(await storage.getMeta('cursor')).toBeUndefined();
    expect(await storage.allOperations()).toEqual([local]);
    fail = false;
    await engine.syncNow();
    expect(cursors).toEqual([0, 1, 0, 1, 2]);
    expect(await storage.getMeta('cursor')).toBe(3);
    expect(await storage.allOperations()).toHaveLength(7);
    expect(vi.mocked(useStore.setState).mock.calls.map(([s]) => s.runningRecord.id)).toEqual(['local', 'new-3']);
});
