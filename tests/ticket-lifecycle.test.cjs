const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

test('apenas um técnico assume o chamado e o ponto acompanha a conclusão', async (t) => {
  const out = path.join(__dirname, '..', 'out');
  fs.mkdirSync(out, { recursive: true });
  const root = fs.mkdtempSync(path.join(out, 'test-lifecycle-'));
  const modulePath = path.join(root, 'src', 'db.js');
  const databasePath = path.join(root, 'data', 'db.json');
  fs.mkdirSync(path.dirname(modulePath));
  fs.mkdirSync(path.dirname(databasePath));
  fs.copyFileSync(path.join(__dirname, '..', 'src', 'db.js'), modulePath);
  fs.writeFileSync(databasePath, JSON.stringify({
    users: [], materials: [], seq: {}, assets: [{ id: 1, status: 'defeito' }],
    tickets: [{ id: 8, asset_id: 1, status: 'aberto', assigned_to: 4 }]
  }));
  t.after(() => {
    fs.unlinkSync(modulePath);
    fs.unlinkSync(databasePath);
    fs.rmdirSync(path.dirname(modulePath));
    fs.rmdirSync(path.dirname(databasePath));
    fs.rmdirSync(root);
  });

  const databaseUrl = process.env.DATABASE_URL;
  delete process.env.DATABASE_URL;
  let db;
  try { db = require(modulePath); }
  finally { if (databaseUrl) process.env.DATABASE_URL = databaseUrl; }
  const bootstrapPassword = process.env.SMOTI_BOOTSTRAP_PASSWORD;
  try {
    delete process.env.SMOTI_BOOTSTRAP_PASSWORD;
    await assert.rejects(db.initDb(), /SMOTI_BOOTSTRAP_PASSWORD/);
    process.env.SMOTI_BOOTSTRAP_PASSWORD = randomUUID();
    await db.initDb();
    assert.equal((await db.findActiveUserById(1)).role, 'chefe');
  } finally {
    if (bootstrapPassword) process.env.SMOTI_BOOTSTRAP_PASSWORD = bootstrapPassword;
    else delete process.env.SMOTI_BOOTSTRAP_PASSWORD;
  }
  const carlos = { id: 3, name: 'Carlos' };
  const joao = { id: 4, name: 'João' };
  const [accepted, conflict] = await Promise.all([db.acceptTicket({ id: 8 }, carlos), db.acceptTicket({ id: 8 }, joao)]);
  assert.equal(accepted.assigned_to, carlos.id);
  assert.equal(conflict, null);
  assert.equal((await db.acceptTicket({ id: 8 }, carlos)).started_at, accepted.started_at);
  assert.equal(await db.hasActiveTicket(8, carlos.id), true);
  assert.equal(await db.canFinishTicket({ id: 8 }, carlos.id), true);
  assert.equal(await db.canFinishTicket({ id: 8 }, joao.id), false);
  assert.equal((await db.listAssets())[0].status, 'manutencao');

  await db.upsertTicket({ id: 8, status: 'concluido' }, carlos);
  assert.equal(await db.hasActiveTicket(8, carlos.id), false);
  assert.equal((await db.listAssets())[0].status, 'ativo');
});
