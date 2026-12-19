const path = require('path');
const express = require('express');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('./db');

const app = express();
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'smoti-quarai-iluminacao-2026-secret';

app.use(cors());
app.use(express.json({ limit: '15mb' }));
app.use(express.static(path.join(__dirname, '..', 'public')));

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
    res.json(tech);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.patch('/api/technicians/:id', authMiddleware, requireManager, async (req, res) => {
  try {
    const tech = await db.updateTechnician(req.params.id, req.body || {});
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
    const { name, unit } = req.body || {};
    if (!name) return res.status(400).json({ error: 'Nome do material é obrigatório' });
    const mat = await db.createMaterial({ name, unit });
    res.json(mat);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.patch('/api/materials/:id', authMiddleware, requireManager, async (req, res) => {
  try {
    const mat = await db.updateMaterial(req.params.id, req.body || {});
    res.json(mat);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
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
    res.json(ticket);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.patch('/api/tickets/:id', authMiddleware, async (req, res) => {
  try {
    const body = { ...req.body, id: Number(req.params.id) };
    if (req.user.role === 'tecnico') {
      const allowed = {
        id: body.id,
        status: body.status,
        resolution_notes: body.resolution_notes,
        materials_used: body.materials_used,
        photo_after: body.photo_after,
        lat: body.lat,
        lng: body.lng
      };
      const ticket = await db.upsertTicket(allowed, req.user);
      return res.json(ticket);
    }
    const ticket = await db.upsertTicket(body, req.user);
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
        await db.upsertTicket(t, req.user);
      }
    } else {
      for (const t of tickets) {
        await db.upsertTicket(
          {
            id: t.id,
            client_id: t.client_id,
            status: t.status,
            resolution_notes: t.resolution_notes,
            materials_used: t.materials_used,
            photo_after: t.photo_after,
            lat: t.lat,
            lng: t.lng
          },
          req.user
        );
      }
    }
    const [freshAssets, freshTickets] = await Promise.all([db.listAssets(), db.listTickets()]);
    res.json({ ok: true, assets: freshAssets, tickets: freshTickets });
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
      console.log(`SMOTI Iluminacao Quarai rodando na porta ${PORT}`);
    });
  })
  .catch((err) => {
    console.error('Erro ao inicializar banco:', err);
    process.exit(1);
  });
