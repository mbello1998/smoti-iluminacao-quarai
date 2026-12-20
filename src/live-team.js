const clients = new Map();
const positions = new Map();
const positionLifetime = 90_000;

function send(res, event, data) {
  if (!res.destroyed && !res.writableEnded) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

function connectedTechnicians() {
  const technicians = new Map();
  for (const user of clients.values()) {
    if (user.role === 'tecnico') technicians.set(user.id, { id: user.id, name: user.name, role: user.role });
  }
  return technicians;
}

function canViewTechnician(viewer, technicianId) {
  return viewer.role === 'chefe' || viewer.role === 'adjunto' || viewer.id === technicianId;
}

function sendTeam(res, user, technicians) {
  const now = Date.now();
  send(res, 'live-team', {
    online: [...technicians.values()].filter(({ id }) => canViewTechnician(user, id)),
    positions: [...positions.values()].filter((position) => (
      technicians.has(position.technicianId) && now - position.updatedAt < positionLifetime &&
      canViewTechnician(user, position.technicianId)
    ))
  });
}

function publishTeam() {
  const technicians = connectedTechnicians();
  for (const [res, user] of clients) sendTeam(res, user, technicians);
}

function connect(res, user) {
  clients.set(res, user);
  const heartbeat = setInterval(() => {
    const now = Date.now();
    if (now >= user.exp * 1000) return res.end();
    res.write(': ping\n\n');
    let changed = false;
    for (const [id, position] of positions) {
      if (now - position.updatedAt >= positionLifetime) {
        positions.delete(id);
        changed = true;
      }
    }
    if (changed) publishTeam();
  }, 25_000);
  res.once('close', () => {
    clearInterval(heartbeat);
    if (!clients.delete(res) || user.role !== 'tecnico') return;
    if (!connectedTechnicians().has(user.id)) positions.delete(user.id);
    publishTeam();
  });
  if (user.role === 'tecnico') publishTeam();
  else sendTeam(res, user, connectedTechnicians());
}

function broadcast(event, data) {
  for (const res of clients.keys()) send(res, event, data);
}

function setPosition(user, position) {
  if (!connectedTechnicians().has(user.id)) return false;
  positions.set(user.id, { ...position, technicianId: user.id, updatedAt: Date.now() });
  publishTeam();
  return true;
}

function reconcileTicket(ticket) {
  let changed = false;
  for (const [id, position] of positions) {
    if (position.ticketId === ticket.id && (ticket.status !== 'em_andamento' || ticket.assigned_to !== id)) {
      positions.delete(id);
      changed = true;
    }
  }
  if (changed) publishTeam();
}

function updateTechnician(technician) {
  if (!technician.active) positions.delete(technician.id);
  for (const [res, user] of clients) {
    if (user.role !== 'tecnico' || user.id !== technician.id) continue;
    if (technician.active) user.name = technician.name;
    else {
      clients.delete(res);
      res.end();
    }
  }
  publishTeam();
}

module.exports = { broadcast, connect, setPosition, reconcileTicket, updateTechnician };
