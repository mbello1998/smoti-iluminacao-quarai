const path = require('path');
const { randomBytes } = require('node:crypto');
const express = require('express');
const cors = require('cors');
const compression = require('compression');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('./db');
const liveTeam = require('./live-team');
const { broadcast } = liveTeam;

const app = express();
const PORT = process.env.PORT || 3000;
if (process.env.NODE_ENV === 'production' && !process.env.JWT_SECRET) throw new Error('JWT_SECRET é obrigatório em produção');
const JWT_SECRET = process.env.JWT_SECRET || randomBytes(32);

app.use(cors());
app.use(compression({
  filter: (req, res) => req.path !== '/api/events' && compression.filter(req, res)
}));
app.use(express.json({ limit: '15mb' }));
app.use('/vendor/leaflet-1.9.4', express.static(path.dirname(require.resolve('leaflet')), {
  maxAge: '1y', immutable: true, index: false
}));
app.use(express.static(path.join(__dirname, '..', 'public')));

// ===== TEMPO REAL (Server-Sent Events) =====
// Clientes conectados (abas abertas) ficam numa conexão HTTP aberta recebendo eventos.
// Quando qualquer mutação acontece (chamado criado/atualizado/recusado, ativo editado,
// material alterado, equipe alterada), todo mundo conectado recebe um aviso e o
// front dispara um recarregamento dos dados — sem precisar apertar F5.
// LIMITAÇÃO conhecida: isso é em memória, de um único processo Node. Funciona perfeito
// com 1 instância do servidor (como este projeto roda hoje). Se um dia o app escalar
// para várias instâncias atrás de um load balancer, precisa trocar por um pub/sub
// externo (Redis, por exemplo) — não dá pra saber disso sem o dado de como vai hospedar.
app.get('/api/events', async (req, res) => {
  // EventSource (API nativa do navegador) não permite mandar header Authorization,
  // então o token vem por query string aqui — só nesta rota.
  const token = req.query.token;
  let user;
  try {
    user = jwt.verify(token, JWT_SECRET);
  } catch {
    return res.status(401).end();
  }
  try {
    const account = await db.findActiveUserById(user.id);
    if (account?.id !== user.id) return res.status(401).end();
    user.name = account.name;
    user.role = account.role;
  } catch {
    return res.status(503).end();
  }
  res.set({
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    'X-Accel-Buffering': 'no',
    Connection: 'keep-alive'
  });
  res.flushHeaders();
  res.write('retry: 3000\n\n');
  liveTeam.connect(res, user);
});

function authMiddleware(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Token ausente' });
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    res.status(401).json({ error: 'Token inválido' });
  }
}

function requireManager(req, res, next) {
  if (req.user.role !== 'chefe' && req.user.role !== 'adjunto') {
    return res.status(403).json({ error: 'Acesso restrito ao Chefe de Setor ou Secretário Adjunto' });
  }
  next();
}

app.get('/api/health', (req, res) => {
  res.json({ ok: true, service: 'smoti-iluminacao-quarai', time: new Date().toISOString() });
});

app.post('/api/login', async (req, res) => {
  try {
    const { username, password } = req.body || {};
    if (!username || !password) return res.status(400).json({ error: 'Usuário e senha obrigatórios' });
    const user = await db.findUserByUsername(String(username).trim().toLowerCase());
    if (!user) return res.status(401).json({ error: 'Usuário ou senha inválidos' });
    const valid = await bcrypt.compare(password, user.password_hash);
    if (!valid) return res.status(401).json({ error: 'Usuário ou senha inválidos' });

    const payload = { id: user.id, name: user.name, username: user.username, role: user.role };
    const token = jwt.sign(payload, JWT_SECRET, { expiresIn: '30d' });
    res.json({ token, user: payload });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/technicians', authMiddleware, async (req, res) => {
  try {
    res.json(await db.listTechnicians());
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/technicians/me/location', authMiddleware, async (req, res) => {
  if (req.user.role !== 'tecnico') return res.sendStatus(403);
  const { ticketId, lat, lng, accuracy } = req.body || {};
  if (!Number.isSafeInteger(ticketId) || ticketId < 1 || !Number.isFinite(lat) || Math.abs(lat) > 90 ||
      !Number.isFinite(lng) || Math.abs(lng) > 180 || !Number.isFinite(accuracy) || accuracy < 0 || accuracy > 200) {
    return res.status(400).json({ error: 'Localização inválida ou sem precisão suficiente' });
  }
  try {
    if (!await db.hasActiveTicket(ticketId, req.user.id)) return res.status(409).json({ error: 'O atendimento não está ativo' });
    if (!liveTeam.setPosition(req.user, { ticketId, lat, lng, accuracy })) {
      return res.status(409).json({ error: 'Conexão em tempo real indisponível' });
    }
    res.json({ ok: true });
  } catch {
    res.status(503).json({ error: 'Não foi possível atualizar o GPS' });
  }
});

app.get('/api/assets', authMiddleware, async (req, res) => {
  try {
    res.json(await db.listAssets());
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/assets', authMiddleware, requireManager, async (req, res) => {
  try {
    const asset = await db.upsertAsset(req.body, req.user.id);
    broadcast('assets', { id: asset.id });
    res.json(asset);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/technicians/all', authMiddleware, requireManager, async (req, res) => {
  try {
    res.json(await db.listTechniciansAdmin());
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/technicians', authMiddleware, requireManager, async (req, res) => {
  try {
    const { name, username, password } = req.body || {};
    if (!name || !username || !password) {
      return res.status(400).json({ error: 'Nome, usuário e senha são obrigatórios' });
    }
    const tech = await db.createTechnician({ name, username, password });
    broadcast('team', {});
    res.json(tech);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.patch('/api/technicians/:id', authMiddleware, requireManager, async (req, res) => {
  try {
    const tech = await db.updateTechnician(req.params.id, req.body || {});
    liveTeam.updateTechnician(tech);
    broadcast('team', {});
    res.json(tech);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/materials', authMiddleware, async (req, res) => {
  try {
    res.json(await db.listMaterials());
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/materials', authMiddleware, requireManager, async (req, res) => {
  try {
    const { name, unit, stock_quantity } = req.body || {};
    if (!name) return res.status(400).json({ error: 'Nome do material é obrigatório' });
    const mat = await db.createMaterial({ name, unit, stock_quantity });
    broadcast('materials', {});
    res.json(mat);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.patch('/api/materials/:id', authMiddleware, requireManager, async (req, res) => {
  try {
    const mat = await db.updateMaterial(req.params.id, req.body || {});
    broadcast('materials', {});
    res.json(mat);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/expansion', authMiddleware, async (req, res) => {
  try { res.json(await db.listExpansion()); }
  catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/expansion', authMiddleware, requireManager, async (req, res) => {
  try {
    const entry = await db.createExpansion(req.body || {});
    broadcast('expansion', {});
    res.status(201).json(entry);
  } catch (err) { res.status(400).json({ error: err.message }); }
});

app.patch('/api/expansion/:id', authMiddleware, requireManager, async (req, res) => {
  try {
    const entry = await db.updateExpansion(req.params.id, req.body || {});
    if (!entry) return res.status(404).json({ error: 'Registro não encontrado' });
    broadcast('expansion', {});
    res.json(entry);
  } catch (err) { res.status(400).json({ error: err.message }); }
});

app.get('/api/tickets', authMiddleware, async (req, res) => {
  try {
    res.json(await db.listTickets());
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/tickets', authMiddleware, requireManager, async (req, res) => {
  try {
    const ticket = await db.upsertTicket(req.body, req.user);
    broadcast('tickets', { id: ticket.id });
    res.json(ticket);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.patch('/api/tickets/:id', authMiddleware, async (req, res) => {
  try {
    const body = { ...req.body, id: Number(req.params.id) };
    if (req.user.role === 'tecnico') {
      if (body.status === 'em_andamento') {
        const account = await db.findActiveUserById(req.user.id);
        if (account?.id !== req.user.id) return res.status(403).json({ error: 'Conta de técnico indisponível' });
        const accepted = await db.acceptTicket(body, account);
        if (!accepted) return res.status(409).json({ error: 'Este chamado já saiu da fila' });
        broadcast('tickets', { id: accepted.id });
        return res.json(accepted);
      }
      if (body.status === 'concluido' && !await db.canFinishTicket(body, req.user.id)) {
        return res.status(409).json({ error: 'Este atendimento não está atribuído à sua conta' });
      }
      if (body.repair_position && !await db.findActiveUserById(req.user.id)) {
        return res.status(403).json({ error: 'Conta de técnico indisponível' });
      }
      const allowed = {
        id: body.id,
        status: body.status,
        resolution_notes: body.resolution_notes,
        materials_used: body.materials_used,
        materials_detail: body.materials_detail,
        photo_after: body.photo_after,
        lat: body.lat,
        lng: body.lng,
        repair_position: body.repair_position
      };
      const ticket = await db.upsertTicket(allowed, req.user);
      liveTeam.reconcileTicket(ticket);
      broadcast('tickets', { id: ticket.id });
      return res.json(ticket);
    }
    const ticket = await db.upsertTicket(body, req.user);
    liveTeam.reconcileTicket(ticket);
    broadcast('tickets', { id: ticket.id });
    res.json(ticket);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Recusar chamado: qualquer técnico atribuído ou gestor pode recusar, com motivo
// obrigatório. Volta pra fila de "aberto" sem técnico, visível pra reatribuição.
app.patch('/api/tickets/:id/reject', authMiddleware, async (req, res) => {
  try {
    const { reason_type, reason_text } = req.body || {};
    if (!reason_type) return res.status(400).json({ error: 'Selecione o motivo da recusa' });
    if (reason_type === 'outro' && !reason_text) {
      return res.status(400).json({ error: 'Descreva o motivo quando selecionar "Outro"' });
    }
    const ticket = await db.rejectTicket(req.params.id, { reason_type, reason_text }, req.user);
    liveTeam.reconcileTicket(ticket);
    broadcast('tickets', { id: ticket.id });
    res.json(ticket);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Edição administrativa (aba Relatório): só gestor, e fica registrado quem editou.
app.patch('/api/tickets/:id/edit', authMiddleware, requireManager, async (req, res) => {
  try {
    const ticket = await db.editTicketFields(req.params.id, req.body || {}, req.user);
    liveTeam.reconcileTicket(ticket);
    broadcast('tickets', { id: ticket.id });
    res.json(ticket);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/sync', authMiddleware, async (req, res) => {
  try {
    const { assets = [], tickets = [] } = req.body || {};
    if (req.user.role === 'chefe' || req.user.role === 'adjunto') {
      for (const a of assets) {
        await db.upsertAsset(a, req.user.id);
      }
      for (const t of tickets) {
        liveTeam.reconcileTicket(await db.upsertTicket(t, req.user));
      }
    } else {
      const account = await db.findActiveUserById(req.user.id);
      if (account?.id !== req.user.id) return res.status(403).json({ error: 'Conta de técnico indisponível' });
      const conflicts = new Set();
      for (const t of tickets) {
        const key = t.id || t.client_id;
        if (conflicts.has(key)) continue;
        if (t.status === 'em_andamento') {
          if (!await db.acceptTicket(t, account)) conflicts.add(key);
          continue;
        }
        if (t.status === 'concluido' && !await db.canFinishTicket(t, account.id)) {
          conflicts.add(key);
          continue;
        }
        liveTeam.reconcileTicket(await db.upsertTicket(
          {
            id: t.id,
            client_id: t.client_id,
            status: t.status,
            resolution_notes: t.resolution_notes,
            materials_used: t.materials_used,
            materials_detail: t.materials_detail,
            photo_after: t.photo_after,
            lat: t.lat,
            lng: t.lng,
            repair_position: t.repair_position
          },
          req.user
        ));
      }
      res.locals.ticketConflicts = [...conflicts];
    }
    const [freshAssets, freshTickets] = await Promise.all([db.listAssets(), db.listTickets()]);
    if (assets.length) broadcast('assets', {});
    if (tickets.length) broadcast('tickets', {});
    res.json({ ok: true, assets: freshAssets, tickets: freshTickets, ticketConflicts: res.locals.ticketConflicts || [] });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/metrics', authMiddleware, async (req, res) => {
  try {
    const [assets, tickets] = await Promise.all([db.listAssets(), db.listTickets()]);
    const now = new Date();
    const todayStr = now.toISOString().slice(0, 10);
    const monthStr = now.toISOString().slice(0, 7);

    const abertos = tickets.filter((t) => t.status === 'aberto').length;
    const em_andamento = tickets.filter((t) => t.status === 'em_andamento').length;
    const concluidos_hoje = tickets.filter((t) => t.status === 'concluido' && (t.completed_at || '').startsWith(todayStr)).length;
    const concluidos_mes = tickets.filter((t) => t.status === 'concluido' && (t.completed_at || '').startsWith(monthStr)).length;

    res.json({
      abertos,
      em_andamento,
      concluidos_hoje,
      concluidos_mes,
      total_chamados: tickets.length,
      total_postes: assets.filter((a) => a.type === 'poste').length,
      total_predios: assets.filter((a) => a.type === 'predio_prefeitura').length,
      total_casas: assets.filter((a) => a.type === 'casa_populacao').length
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'public', 'index.html'));
});

db.initDb()
  .then(() => {
    app.listen(PORT, () => {
      process.stdout.write(`${JSON.stringify({ event: 'server_listening', port: PORT })}\n`);
    });
  })
  .catch((err) => {
    console.error('Erro ao inicializar banco:', err);
    process.exit(1);
  });
