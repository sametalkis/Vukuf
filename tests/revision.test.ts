import { afterAll, beforeAll, expect, it } from 'vitest';
import { build } from 'esbuild';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { digest, encode, randomSecret, seal, storeKey } from '../src/sync/crypto';

let worker: Miniflare;
const vault = crypto.randomUUID();
const root = '/vaults/' + vault;
const tokens = [randomSecret(), randomSecret()];
const ids = [crypto.randomUUID(), crypto.randomUUID()];
const secret = randomSecret();

async function request(client: number, path: string, method = 'GET', body?: unknown) {
    const response = await worker.dispatchFetch('http://localhost/api/sync' + path, {
        method, headers: { Authorization: 'Bearer ' + tokens[client], 'X-STT-Version': '1' },
        body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, data: await response.json() as Record<string, unknown> };
}

beforeAll(async () => {
    const bundle = await build({ entryPoints: ['worker/index.ts'], bundle: true, write: false,
        platform: 'browser', format: 'esm', external: ['cloudflare:workers'], target: 'es2022' });
    worker = new Miniflare(convertV4MiniflareOptions({ modules: true, script: bundle.outputFiles[0].text,
        compatibilityDate: '2026-09-11', bindings: { SYNC_REQUIRE_REVISION: 'true' },
        durableObjects: { SYNC_VAULTS: { className: 'SyncVault', useSQLite: true } } }));
    expect((await request(0, '/create', 'POST', { vaultId: vault, deviceId: ids[0],
        tokenHash: await digest(tokens[0]), recoveryHash: await digest(randomSecret()) })).status).toBe(200);
    expect((await request(0, root + '/devices', 'POST', { deviceId: ids[1], tokenHash: await digest(tokens[1]) })).status).toBe(200);
}, 20000);
afterAll(async () => { await worker?.dispose(); });

it('commits a whole encrypted batch once when two devices race and one loses its reply', async () => {
    const key = (await storeKey(secret)).key;
    const uploads = [crypto.randomUUID(), crypto.randomUUID()];
    const path = (i: number) => root + '/uploads/' + uploads[i];
    const begin = (i: number, expectedSeq: number) => request(i, path(i), 'POST', { count: 2, keyVersion: 1, expectedSeq });
    const commit = (i: number) => request(i, path(i) + '/commit', 'POST', {});
    const stage = async (i: number, seq: number) => {
        expect((await begin(i, seq)).status).toBe(200);
        for (let j = 0; j < 2; j++) {
            const box = await seal(key, await encode([]), 'data:' + vault + ':1:' + uploads[i] + ':' + j, 1);
            expect((await request(i, path(i) + '/' + j, 'PUT', box)).status).toBe(200);
        }
    };
    await Promise.all([stage(0, 0), stage(1, 0)]);
    const replies = await Promise.all([commit(0), commit(1)]);
    const winner = replies.findIndex(r => r.status === 200);
    expect(winner).toBeGreaterThanOrEqual(0);
    const loser = 1 - winner;
    expect(replies[loser]).toEqual({ status: 409, data: { error: 'revision_conflict' } });
    expect((await begin(winner, 0)).data.complete).toBe(true);
    expect((await commit(winner)).status).toBe(200);
    expect((await begin(loser, 2)).data.error).toBe('upload_conflict');
    expect((await request(loser, path(loser), 'DELETE')).status).toBe(200);
    expect((await begin(loser, 0)).data.error).toBe('revision_conflict');
    expect((await request(0, root + '/meta')).data.headSeq).toBe(2);
    uploads[loser] = crypto.randomUUID();
    await stage(loser, 2);
    expect((await commit(loser)).status).toBe(200);
    expect((await begin(winner, 0)).data.complete).toBe(true);
    expect((await request(0, root + '/meta')).data.headSeq).toBe(4);
}, 15000);

it('refuses unversioned uploads in strict mode and malformed revisions', async () => {
    const path = root + '/uploads/' + crypto.randomUUID();
    const body = { count: 1, keyVersion: 1 };
    expect((await request(0, path, 'POST', body)).data.error).toBe('upgrade_required');
    expect((await request(0, path, 'POST', { ...body, expectedSeq: -1 })).data.error).toBe('missing_revision');
});

it('rejects a stale client batch after an MCP write and refuses writes from a partial projection', async () => {
    const head = async () => Number((await request(0, root + '/meta')).data.headSeq);
    const seq = await head();
    const id = crypto.randomUUID();
    const path = root + '/uploads/' + id;
    const box = await seal((await storeKey(secret)).key, await encode([]), 'data:' + vault + ':1:' + id + ':0');
    expect((await request(0, path, 'POST', { count: 1, keyVersion: 1, expectedSeq: seq })).status).toBe(200);
    expect((await request(0, path + '/0', 'PUT', box)).status).toBe(200);
    const createActivity = async (key: string) => {
        const res = await worker.dispatchFetch('http://localhost/mcp', {
            method: 'POST', headers: { 'x-stt-auth': [vault, ids[1], tokens[1], key].join(':') },
            body: JSON.stringify({ id: 1, method: 'tools/call', jsonrpc: '2.0',
                params: { name: 'stt_create_activity', arguments: { name: crypto.randomUUID() } } }),
        });
        return (await res.json() as { result: { isError?: boolean } }).result;
    };
    expect((await createActivity(secret)).isError).toBeFalsy();
    expect((await request(0, path + '/commit', 'POST', {})).data.error).toBe('revision_conflict');
    expect((await createActivity(randomSecret())).isError).toBe(true);
    expect(await head()).toBe(seq + 1);
});

it('serves more than four small packets at once for web, keeping legacy pagination intact', async () => {
    const after = (await request(0, root + '/meta')).data.headSeq;
    const id = crypto.randomUUID();
    const path = root + '/uploads/' + id;
    const key = (await storeKey(secret)).key;
    expect((await request(0, path, 'POST', { count: 6, keyVersion: 1, expectedSeq: after })).status).toBe(200);
    for (let part = 0; part < 6; part++) {
        const box = await seal(key, await encode([]), 'data:' + vault + ':1:' + id + ':' + part);
        expect((await request(0, path + '/' + part, 'PUT', box)).status).toBe(200);
    }
    expect((await request(0, path + '/commit', 'POST', {})).status).toBe(200);
    const query = root + '/packets?keyVersion=1&after=' + after;
    const legacy = (await request(0, query)).data;
    expect(legacy.packets).toHaveLength(4);
    expect(legacy.more).toBe(true);
    const batch = (await request(0, query + '&batch=1')).data;
    expect(batch.packets).toHaveLength(6);
    expect(batch.more).toBe(false);
});
