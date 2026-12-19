const assert = require('node:assert/strict');
const base = 'http://127.0.0.1:3476';
async function req(path, token, body, method = 'POST') {
  const response = await fetch(base + '/api/' + path, {
    method: body === undefined ? 'GET' : method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  return { status: response.status, data: await response.json() };
}
(async () => {
  const log = async (username) => (await req('login', '', { username, password: 'smoti2026' })).data.token;
  const manager = await log('chefe');
  const tech = await log('tecnico1');
  assert.ok(manager && tech);
  const ctl = new AbortController();
  const stream = await fetch(base + '/api/events', { headers: { Authorization: 'Bearer ' + tech }, signal: ctl.signal });
  const reader = stream.body.getReader();
  assert.match(Buffer.from((await reader.read()).value).toString(), /connected/);
  const { data: asset } = await req('assets', manager, { type: 'poste', code: 'QA-01', name: 'Rua QA', lat: -30.38, lng: -56.45 });
  assert.ok(asset.id);
  assert.match(Buffer.from((await reader.read()).value).toString(), /changed/);
  assert.equal((await req('assets', manager, { ...asset, neighborhood: 'Centro' })).data.neighborhood, 'Centro');
  const { data: material } = await req('materials', manager, { name: 'Fio QA ' + Date.now(), unit: 'm', stock: 2000 });
  assert.ok(material.id);
  const open = async () => (await req('tickets', manager, { title: 'Poste QA', address: 'Rua QA — Nº 42', asset_id: asset.id, client_id: crypto.randomUUID() })).data;
  const ticket = await open();
  assert.equal(ticket.status, 'aberto');
  const patch = (target, actor, payload) => req('tickets/' + target.id, actor, payload, 'PATCH');
  assert.equal((await patch(ticket, tech, { action: 'aceitar' })).data.status, 'em_andamento');
  const qty = (quantity) => [{ id: material.id, quantity }];
  assert.equal((await patch(ticket, tech, { action: 'concluir', resolution_notes: 'Troca do fio', material_items: qty(2001) })).status, 409);
  const operation_id = crypto.randomUUID();
  const use = { action: 'concluir', resolution_notes: 'Troca do fio', material_items: qty(37.125), operation_id };
  assert.equal((await patch(ticket, tech, use)).data.status, 'concluido');
  assert.equal((await patch(ticket, tech, use)).data.status, 'concluido');
  const materials = (await req('materials', manager)).data;
  assert.equal(Number(materials.find((m) => m.id === material.id).stock), 1962.875);
  const edit = await patch(ticket, manager, { action: 'editar', title: 'Poste editado', expected_revision: 3 });
  assert.equal(edit.data.history.at(-1).user_name, 'Chefe de Iluminação');
  assert.equal((await patch(ticket, manager, { action: 'editar', title: 'Revisão antiga', expected_revision: 3 })).status, 409);
  const second = await open();
  assert.equal((await patch(second, tech, { action: 'recusar', reasons: [] })).status, 422);
  const deferred = await patch(second, tech, { action: 'adiar', resume_at: new Date(Date.now() + 86400000), reasons: [{ type: 'clima', description: 'Chuva' }, { type: 'material', description: 'Falta de cabo' }] });
  assert.equal(deferred.data.status, 'adiado');
  assert.equal(deferred.data.history.at(-1).reasons.length, 2);
  assert.equal((await patch(second, tech, { action: 'recusar', reasons: [{ type: 'fora_escopo', description: 'Rede particular' }] })).data.status, 'recusado');
  const third = await open();
  const batch = await req('sync', tech, { tickets: [
    { id: third.id, action: 'aceitar' },
    { id: third.id, action: 'concluir', resolution_notes: 'Consertado', material_items: [ ...qty(2), { id: -1, quantity: 1 } ] }
  ] });
  assert.equal(batch.data.rejected.length, 1);
  assert.equal(batch.data.tickets.find((t) => t.id === third.id).status, 'em_andamento');
  assert.equal(Number((await req('materials', manager)).data.find((m) => m.id === material.id).stock), 1962.875);
  ctl.abort();
  console.log('API OK: atualização em tempo real, ativos, aceite, inventário idempotente, revisão, recusa, adiamento e rollback offline.');
})().catch((error) => { console.error(error); process.exit(1); });
