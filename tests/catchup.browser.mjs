import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';

const origin = process.env.STT_TEST_ORIGIN ?? 'https://127.0.0.1:5173';
if (!['localhost', '127.0.0.1'].includes(new URL(origin).hostname)) throw new Error('Local test servers only');
const browser = await chromium.launch({ headless: true });
try {
    const page = await browser.newPage({ ignoreHTTPSErrors: true, locale: 'tr-TR' });
    page.setDefaultTimeout(12000);
    await page.addInitScript(() => {
        window.reminders = [];
        window.Notification = class { static permission = 'granted'; };
        Object.defineProperty(navigator, 'serviceWorker', {
            value: { ready: Promise.resolve({ showNotification: title => window.reminders.push(title) }) },
        });
        if (!localStorage.getItem('simple-time-tracker')) {
            localStorage.setItem('simple-time-tracker', JSON.stringify({ version: 0, state: {
                notificationsEnabled: true, notificationMinutes: 30, notificationRepeat: true, notificationSound: false,
                records: [], recordTypes: [{ id: 'work', name: 'Test', color: '#123456', icon: 'Code' }],
                runningRecord: { id: 'cached', recordTypeId: 'work', startTime: new Date(Date.now() - 5 * 3600000).toISOString() },
            } }));
        }
    });
    await page.goto(origin);
    await page.waitForFunction(() => window.__STT_SYNC__?.getSyncState().ready);
    const packets = await page.evaluate(async () => {
        const storage = await import('/src/sync/storage');
        const { encode, randomSecret, seal, storeKey } = await import('/src/sync/crypto');
        const auth = { ...await storeKey(randomSecret()), token: 'test', vaultId: 'test', keyVersion: 1, role: 'write' };
        const initial = await storage.pendingOperations();
        await storage.acknowledge(initial.map(o => o.id));
        let previous = initial.find(o => o.entityId === 'cached');
        const packets = [];
        for (let i = 1; i <= 4; i++) {
            const at = new Date(Date.now() - (4 - i) * 3600000).toISOString();
            const closed = { ...previous, id: 'end-' + i, parents: [previous.id], createdAt: at,
                value: { ...previous.value, endTime: at, duration: (Date.parse(at) - Date.parse(previous.value.startTime)) / 1000 } };
            const id = 'session-' + i;
            const next = { id: 'start-' + i, entity: 'session', entityId: id, parents: [], deviceId: 'other',
                createdAt: at, value: { id, recordTypeId: 'work', startTime: at } };
            const box = await seal(auth.key, await encode([closed, next]), 'data:test:1:' + i);
            packets.push({ seq: i, id: String(i), box });
            previous = next;
        }
        await storage.setMeta('credentials', auth);
        return packets;
    });
    await page.route('**/api/sync/**', async route => {
        const url = new URL(route.request().url());
        if (url.pathname.endsWith('/meta')) return route.fulfill({ json: { initialized: true, keyVersion: 1, serverTime: Date.now() } });
        if (!url.pathname.endsWith('/packets')) return route.abort();
        const after = Number(url.searchParams.get('after'));
        await new Promise(resolve => setTimeout(resolve, 150));
        return route.fulfill({ json: { packets: packets.slice(after, after + 1), more: after + 1 < packets.length } });
    });
    await page.reload();
    await page.waitForFunction(() => window.__STT_SYNC__?.getSyncState().lastSync);
    const state = await page.evaluate(() => {
        const s = window.__STT_STORE__.getState();
        return { id: s.runningRecord.id, records: s.records.length, reminders: window.reminders.length };
    });
    console.log('Catch-up:', state);
    assert.deepEqual(state, { id: 'session-4', records: 4, reminders: 0 });
    await page.evaluate(() => {
        const now = Date.now();
        Date.now = () => now + 31 * 60000;
        const store = window.__STT_STORE__;
        store.setState({ recordTypes: [...store.getState().recordTypes] });
    });
    await page.waitForFunction(() => window.reminders.length > 0);
    assert.equal(await page.evaluate(() => window.reminders.length), 1);
    console.log('PASS: one live reminder after crossing the next threshold');
} finally {
    await browser.close();
}
