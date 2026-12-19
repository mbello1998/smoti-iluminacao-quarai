const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { test } = require('node:test');
const vm = require('node:vm');

test('sincronização mantém registros enfileirados durante o envio e isola contas', async () => {
  const data = new Map([['smoti_user', JSON.stringify({ id: 3 })]]);
  let respond;
  let sent;
  const sandbox = {
    window: {}, navigator: { onLine: true }, crypto: { randomUUID },
    localStorage: { getItem: (key) => data.get(key), setItem: (key, value) => data.set(key, value) },
    fetch: (_url, request) => {
      sent = JSON.parse(request.body);
      return new Promise((resolve) => { respond = resolve; });
    }
  };
  vm.runInNewContext(readFileSync('public/offline-sync.js', 'utf8'), sandbox);
  const queue = sandbox.window.OfflineSync;
  queue.enqueue('ticket', { id: 1 });
  const syncing = queue.flush('session-a');
  assert.equal(queue.flush('session-a'), syncing);
  queue.enqueue('ticket', { id: 2, client_id: 'local-ticket' });
  assert.deepEqual([...queue.pendingTicketKeys()], ['1', '2', 'local-ticket']);
  assert.deepEqual(sent.tickets, [{ id: 1 }]);
  respond({ ok: true, json: async () => ({ assets: [], tickets: [] }) });
  await syncing;
  assert.equal(queue.countPending(), 1);
  assert.deepEqual([...queue.pendingTicketKeys()], ['2', 'local-ticket']);
  data.set('smoti_user', JSON.stringify({ id: 4 }));
  assert.equal(queue.countPending(), 0);
  assert.deepEqual([...queue.pendingTicketKeys()], []);
  assert.equal((await queue.flush('session-b')).synced, 0);
  data.set('smoti_user', JSON.stringify({ id: 3 }));
  assert.equal(queue.countPending(), 1);
});
