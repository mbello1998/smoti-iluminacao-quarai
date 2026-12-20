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
    users: [], materials: [], seq: { tickets: 9 }, assets: [{ id: 1, type: 'poste', status: 'defeito', lat: -30.387, lng: -56.451, pole_count: 3 }],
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
  const carlos = { id: 3, name: 'Carlos', role: 'tecnico' };
  const joao = { id: 4, name: 'João', role: 'tecnico' };
  const manager = await db.findActiveUserById(1);
  const deputy = await db.findActiveUserById(2);
  const technician = await db.findActiveUserById(4);
  await assert.rejects(db.upsertTicket({ id: 8, status: 'concluido' }, carlos), { status: 409 });
  assert.equal(await db.acceptTicket({ id: 8 }, deputy), null);
  const [accepted, conflict] = await Promise.all([db.acceptTicket({ id: 8 }, carlos), db.acceptTicket({ id: 8 }, joao)]);
  assert.equal(accepted.assigned_to, carlos.id);
  assert.equal(accepted.assigned_name, carlos.name);
  assert.equal(conflict, null);
  assert.equal((await db.acceptTicket({ id: 8 }, carlos)).started_at, accepted.started_at);
  assert.equal(await db.hasActiveTicket(8, carlos.id), true);
  await assert.rejects(db.upsertTicket({ id: 8, status: 'concluido' }, joao), { status: 409 });
  await assert.rejects(db.upsertTicket({ id: 8, status: 'concluido' }, manager), { status: 409 });
  assert.equal((await db.listAssets())[0].status, 'manutencao');

  const far = { lat: -30.395, lng: -56.46, accuracy: 8 };
  const completedFar = await db.upsertTicket(
    { id: 8, status: 'concluido', assigned_to: joao.id, assigned_name: joao.name, resolved_by: joao.id, repair_position: far },
    carlos
  );
  assert.equal(completedFar.assigned_to, carlos.id);
  assert.equal(completedFar.assigned_name, carlos.name);
  assert.equal(completedFar.resolved_by, carlos.id);
  await assert.rejects(db.rejectTicket(8, { reason_type: 'outro' }, manager), { status: 409 });
  const edited = await db.editTicketFields(8, { title: 'Título corrigido', assigned_name: joao.name }, manager);
  assert.equal(edited.title, 'Título corrigido');
  assert.equal(edited.assigned_name, carlos.name);
  assert.equal(await db.hasActiveTicket(8, carlos.id), false);
  assert.equal(completedFar.repair_verified_at, undefined);
  assert.equal((await db.listAssets())[0].status, 'ativo');
  assert.equal((await db.listAssets())[0].lat, -30.387);

  const next = await db.upsertTicket(
    { title: 'Rua com retorno', asset_id: 1, client_id: 'retorno', assigned_to: joao.id, assigned_name: joao.name },
    manager
  );
  assert.equal(next.assigned_to, null);
  assert.equal(next.assigned_name, '');
  await db.acceptTicket({ id: next.id }, carlos);
  const nearby = { lat: -30.3871, lng: -56.4511, accuracy: 8 };
  const complete = await db.upsertTicket({ id: next.id, status: 'concluido', repair_position: nearby }, carlos);
  assert.ok(complete.repair_verified_at);
  const asset = (await db.listAssets())[0];
  assert.equal(asset.location_verified_at, complete.repair_verified_at);
  assert.equal(asset.lat, nearby.lat);
  assert.equal(asset.pole_count, 3);

  await db.upsertTicket({ id: next.id, status: 'concluido', repair_position: { ...nearby, lat: -30.3872 } }, carlos);
  assert.equal((await db.listAssets())[0].lat, nearby.lat);

  const own = await db.upsertTicket({ title: 'Conserto do chefe', client_id: 'conserto-chefe' }, manager);
  assert.equal((await db.acceptTicket({ id: own.id }, manager)).assigned_to, manager.id);
  const doneByManager = await db.upsertTicket({ id: own.id, status: 'concluido' }, manager);
  assert.equal(doneByManager.resolved_by, manager.id);
  assert.equal(doneByManager.resolved_name, manager.name);

  const delegated = await db.upsertTicket({ title: 'Conserto em campo', client_id: 'conserto-equipe' }, manager);
  await db.acceptTicket({ client_id: delegated.client_id }, manager);
  await assert.rejects(db.upsertTicket({ id: delegated.id, status: 'concluido' }, carlos), { status: 409 });
  await assert.rejects(db.upsertTicket({ id: delegated.id, status: 'concluido', resolved_by: deputy.id }, manager), { status: 409 });
  const doneByTechnician = await db.upsertTicket(
    { client_id: delegated.client_id, status: 'concluido', resolved_by: technician.id, resolved_name: 'Nome enviado' }, manager
  );
  assert.equal(doneByTechnician.assigned_to, manager.id);
  assert.equal(doneByTechnician.resolved_by, technician.id);
  assert.equal(doneByTechnician.resolved_name, technician.name);
  assert.equal((await db.acceptTicket({ id: delegated.id }, manager)).status, 'concluido');
  const retried = await db.upsertTicket({ id: delegated.id, status: 'concluido', resolved_by: manager.id }, manager);
  assert.equal(retried.resolved_by, technician.id);
  const adminEdit = await db.editTicketFields(delegated.id, { resolved_by: manager.id, resolved_name: manager.name }, manager);
  assert.equal(adminEdit.resolved_name, technician.name);
});
