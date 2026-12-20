const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { test } = require('node:test');
const liveTeam = require('../src/live-team');

class Stream extends EventEmitter {
  constructor(user) {
    super();
    this.messages = [];
    liveTeam.connect(this, { ...user, exp: Math.floor(Date.now() / 1000) + 60 });
  }

  write(message) {
    const body = message.match(/^data: (.+)$/m)?.[1];
    if (body) this.messages.push(JSON.parse(body));
  }

  get team() { return this.messages.at(-1); }

  end() {
    if (this.destroyed) return;
    this.destroyed = true;
    this.emit('close');
  }
}

test('a gestão vê os técnicos online e cada técnico recebe apenas a própria presença e posição', (t) => {
  const manager = new Stream({ id: 1, name: 'Gestão', role: 'chefe' });
  const deputy = new Stream({ id: 2, name: 'Adjunto', role: 'adjunto' });
  const technician = { id: 3, name: 'Carlos', role: 'tecnico' };
  const firstTab = new Stream(technician);
  const secondTab = new Stream(technician);
  const peer = new Stream({ id: 4, name: 'João', role: 'tecnico' });
  t.after(() => [firstTab, secondTab, peer, manager, deputy].forEach((stream) => stream.end()));

  assert.deepEqual(manager.team.online.map(({ id }) => id), [3, 4]);
  assert.deepEqual(deputy.team.online.map(({ id }) => id), [3, 4]);
  assert.deepEqual(firstTab.team.online.map(({ id }) => id), [3]);
  assert.deepEqual(peer.team.online.map(({ id }) => id), [4]);
  assert.equal(liveTeam.setPosition(technician, { ticketId: 8, lat: -30, lng: -56, accuracy: 10 }), true);
  assert.equal(manager.team.positions[0].ticketId, 8);
  assert.equal(firstTab.team.positions[0].ticketId, 8);
  assert.deepEqual(peer.team.positions, []);

  firstTab.end();
  assert.equal(manager.team.positions.length, 1);
  liveTeam.reconcileTicket({ id: 8, assigned_to: 3, status: 'concluido' });
  assert.deepEqual(manager.team.positions, []);

  liveTeam.updateTechnician({ id: 3, active: true, name: 'Carlos Silva' });
  assert.equal(manager.team.online.find(({ id }) => id === 3).name, 'Carlos Silva');
  secondTab.end();
  assert.deepEqual(manager.team.online.map(({ id }) => id), [4]);
  assert.deepEqual(peer.team.online.map(({ id }) => id), [4]);
  assert.equal(liveTeam.setPosition(technician, { ticketId: 8, lat: -30, lng: -56, accuracy: 10 }), false);
  deputy.end();
  assert.deepEqual(peer.team.online.map(({ id }) => id), [4]);
});
