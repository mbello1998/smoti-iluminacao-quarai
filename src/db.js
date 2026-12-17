const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const { Pool } = require('pg');

const USE_PG = Boolean(process.env.DATABASE_URL);
let pool = null;

const DATA_DIR = path.join(__dirname, '..', 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');

function loadLocalDb() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(DB_FILE)) {
    const initial = { users: [], assets: [], tickets: [], seq: { users: 1, assets: 1, tickets: 1 } };
    fs.writeFileSync(DB_FILE, JSON.stringify(initial, null, 2));
    return initial;
  }
  return JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
}

function saveLocalDb(db) {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
}

async function initDb() {
  if (USE_PG) {
    pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: process.env.DATABASE_SSL === 'false' ? false : { rejectUnauthorized: false }
    });

    await pool.query(`
      CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        name TEXT NOT NULL,
        username TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('chefe', 'adjunto', 'tecnico')),
        active BOOLEAN DEFAULT TRUE
      );

      CREATE TABLE IF NOT EXISTS assets (
        id SERIAL PRIMARY KEY,
        client_id TEXT UNIQUE,
        type TEXT NOT NULL CHECK (type IN ('poste', 'predio_prefeitura', 'casa_populacao')),
        code TEXT NOT NULL,
        name TEXT NOT NULL,
        address TEXT DEFAULT '',
        neighborhood TEXT DEFAULT '',
        lat DOUBLE PRECISION NOT NULL,
        lng DOUBLE PRECISION NOT NULL,
        status TEXT NOT NULL DEFAULT 'ativo' CHECK (status IN ('ativo', 'defeito', 'manutencao')),
        notes TEXT DEFAULT '',
        created_by INTEGER REFERENCES users(id),
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS tickets (
        id SERIAL PRIMARY KEY,
        client_id TEXT UNIQUE,
        asset_id INTEGER REFERENCES assets(id) ON DELETE SET NULL,
        asset_client_id TEXT,
        title TEXT NOT NULL,
        address TEXT DEFAULT '',
        description TEXT DEFAULT '',
        priority TEXT NOT NULL DEFAULT 'media' CHECK (priority IN ('baixa', 'media', 'alta', 'urgente')),
        status TEXT NOT NULL DEFAULT 'aberto' CHECK (status IN ('aberto', 'em_andamento', 'concluido')),
        assigned_to INTEGER REFERENCES users(id) ON DELETE SET NULL,
        assigned_name TEXT DEFAULT '',
        created_by INTEGER REFERENCES users(id),
        created_at TIMESTAMPTZ DEFAULT NOW(),
        started_at TIMESTAMPTZ,
        completed_at TIMESTAMPTZ,
        resolution_notes TEXT DEFAULT '',
        materials_used TEXT DEFAULT '',
        photo_before TEXT DEFAULT '',
        photo_after TEXT DEFAULT '',
        lat DOUBLE PRECISION,
        lng DOUBLE PRECISION
      );

      ALTER TABLE tickets ADD COLUMN IF NOT EXISTS address TEXT DEFAULT '';
      ALTER TABLE tickets ADD COLUMN IF NOT EXISTS materials_used TEXT DEFAULT '';
    `);

    const { rows } = await pool.query('SELECT COUNT(*)::int AS count FROM users');
    if (rows[0].count === 0) {
      const hash = await bcrypt.hash('smoti2026', 10);
      await pool.query(
        `INSERT INTO users (name, username, password_hash, role) VALUES
         ('Chefe de Iluminação', 'chefe', $1, 'chefe'),
         ('Secretário Adjunto SMOTI', 'adjunto', $1, 'adjunto'),
         ('Técnico Carlos', 'tecnico1', $1, 'tecnico'),
         ('Técnico João', 'tecnico2', $1, 'tecnico')`,
        [hash]
      );
    }

    const seedPath = path.join(__dirname, 'seed-assets.json');
    if (fs.existsSync(seedPath)) {
      const seedAssets = JSON.parse(fs.readFileSync(seedPath, 'utf8'));
      const assetCount = await pool.query('SELECT COUNT(*)::int AS count FROM assets');
      if (assetCount.rows[0].count === 0) {
        for (const a of seedAssets) {
          await pool.query(
            `INSERT INTO assets (client_id, type, code, name, address, neighborhood, lat, lng, status, notes)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT (client_id) DO NOTHING`,
            [a.client_id, a.type, a.code, a.name, a.address || '', a.neighborhood || 'Centro', a.lat, a.lng, a.status || 'ativo', a.notes || '']
          );
        }
      } else {
        for (const a of seedAssets) {
          await pool.query(
            `UPDATE assets SET neighborhood = $1 WHERE client_id = $2 AND (neighborhood = 'Quaraí' OR neighborhood = '')`,
            [a.neighborhood, a.client_id]
          );
        }
      }
    }
  } else {
    const db = loadLocalDb();
    if (db.users.length === 0) {
      const hash = await bcrypt.hash('smoti2026', 10);
      db.users = [
        { id: 1, name: 'Chefe de Iluminação', username: 'chefe', password_hash: hash, role: 'chefe', active: true },
        { id: 2, name: 'Secretário Adjunto SMOTI', username: 'adjunto', password_hash: hash, role: 'adjunto', active: true },
        { id: 3, name: 'Técnico Carlos', username: 'tecnico1', password_hash: hash, role: 'tecnico', active: true },
        { id: 4, name: 'Técnico João', username: 'tecnico2', password_hash: hash, role: 'tecnico', active: true }
      ];
      db.seq.users = 5;
      saveLocalDb(db);
    }
    if (db.assets.length === 0) {
      const seedPath = path.join(__dirname, 'seed-assets.json');
      if (fs.existsSync(seedPath)) {
        const seedAssets = JSON.parse(fs.readFileSync(seedPath, 'utf8'));
        const now = new Date().toISOString();
        for (const a of seedAssets) {
          db.assets.push({
            id: db.seq.assets++,
            ...a,
            created_by: 1,
            created_at: now,
            updated_at: now
          });
        }
        saveLocalDb(db);
      }
    }
  }
}

async function findUserByUsername(username) {
  if (USE_PG) {
    const { rows } = await pool.query('SELECT * FROM users WHERE username = $1 AND active = TRUE', [username]);
    return rows[0] || null;
  }
  const db = loadLocalDb();
  return db.users.find((u) => u.username === username && u.active) || null;
}

async function listTechnicians() {
  if (USE_PG) {
    const { rows } = await pool.query("SELECT id, name, username, role FROM users WHERE role = 'tecnico' AND active = TRUE ORDER BY name");
    return rows;
  }
  const db = loadLocalDb();
  return db.users.filter((u) => u.role === 'tecnico' && u.active).map(({ id, name, username, role }) => ({ id, name, username, role }));
}

async function listAssets() {
  if (USE_PG) {
    const { rows } = await pool.query('SELECT * FROM assets ORDER BY updated_at DESC, id DESC');
    return rows;
  }
  const db = loadLocalDb();
  return [...db.assets].sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at));
}

async function upsertAsset(data, userId) {
  const now = new Date().toISOString();
  if (USE_PG) {
    if (data.client_id) {
      const existing = await pool.query('SELECT id FROM assets WHERE client_id = $1', [data.client_id]);
      if (existing.rows[0]) {
        const { rows } = await pool.query(
          `UPDATE assets SET type=$1, code=$2, name=$3, address=$4, neighborhood=$5, lat=$6, lng=$7, status=$8, notes=$9, updated_at=NOW()
           WHERE client_id=$10 RETURNING *`,
          [data.type, data.code, data.name, data.address || '', data.neighborhood || '', data.lat, data.lng, data.status || 'ativo', data.notes || '', data.client_id]
        );
        return rows[0];
      }
    }
    const { rows } = await pool.query(
      `INSERT INTO assets (client_id, type, code, name, address, neighborhood, lat, lng, status, notes, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
      [data.client_id || null, data.type, data.code, data.name, data.address || '', data.neighborhood || '', data.lat, data.lng, data.status || 'ativo', data.notes || '', userId]
    );
    return rows[0];
  }

  const db = loadLocalDb();
  let item = data.client_id ? db.assets.find((a) => a.client_id === data.client_id) : null;
  if (!item && data.id) item = db.assets.find((a) => a.id === Number(data.id));
  if (item) {
    Object.assign(item, {
      type: data.type ?? item.type,
      code: data.code ?? item.code,
      name: data.name ?? item.name,
      address: data.address ?? item.address,
      neighborhood: data.neighborhood ?? item.neighborhood,
      lat: data.lat ?? item.lat,
      lng: data.lng ?? item.lng,
      status: data.status ?? item.status,
      notes: data.notes ?? item.notes,
      updated_at: now
    });
  } else {
    item = {
      id: db.seq.assets++,
      client_id: data.client_id || null,
      type: data.type,
      code: data.code,
      name: data.name,
      address: data.address || '',
      neighborhood: data.neighborhood || '',
      lat: Number(data.lat),
      lng: Number(data.lng),
      status: data.status || 'ativo',
      notes: data.notes || '',
      created_by: userId,
      created_at: now,
      updated_at: now
    };
    db.assets.push(item);
  }
  saveLocalDb(db);
  return item;
}

async function listTickets() {
  if (USE_PG) {
    const { rows } = await pool.query(`
      SELECT t.*, a.code AS asset_code, a.name AS asset_name, a.type AS asset_type, a.address AS asset_address
      FROM tickets t
      LEFT JOIN assets a ON t.asset_id = a.id
      ORDER BY t.created_at DESC, t.id DESC
    `);
    return rows;
  }
  const db = loadLocalDb();
  return [...db.tickets]
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
    .map((t) => {
      const a = db.assets.find((x) => x.id === t.asset_id || (t.asset_client_id && x.client_id === t.asset_client_id));
      return {
        ...t,
        asset_code: a?.code || '',
        asset_name: a?.name || '',
        asset_type: a?.type || '',
        asset_address: a?.address || ''
      };
    });
}

async function upsertTicket(data, user) {
  const now = new Date().toISOString();
  if (USE_PG) {
    let assetId = data.asset_id || null;
    if (!assetId && data.asset_client_id) {
      const aRes = await pool.query('SELECT id FROM assets WHERE client_id = $1', [data.asset_client_id]);
      if (aRes.rows[0]) assetId = aRes.rows[0].id;
    }

    let existing = null;
    if (data.id) {
      const res = await pool.query('SELECT * FROM tickets WHERE id = $1', [data.id]);
      existing = res.rows[0];
    } else if (data.client_id) {
      const res = await pool.query('SELECT * FROM tickets WHERE client_id = $1', [data.client_id]);
      existing = res.rows[0];
    }

    if (existing) {
      const status = data.status || existing.status;
      const startedAt = status === 'em_andamento' && !existing.started_at ? now : existing.started_at;
      const completedAt = status === 'concluido' && !existing.completed_at ? now : existing.completed_at;
      const { rows } = await pool.query(
        `UPDATE tickets SET
          title = COALESCE($1, title),
          address = COALESCE($2, address),
          description = COALESCE($3, description),
          priority = COALESCE($4, priority),
          status = $5,
          assigned_to = COALESCE($6, assigned_to),
          assigned_name = COALESCE($7, assigned_name),
          started_at = $8,
          completed_at = $9,
          resolution_notes = COALESCE($10, resolution_notes),
          materials_used = COALESCE($11, materials_used),
          photo_before = COALESCE($12, photo_before),
          photo_after = COALESCE($13, photo_after),
          lat = COALESCE($14, lat),
          lng = COALESCE($15, lng)
         WHERE id = $16 RETURNING *`,
        [
          data.title ?? null,
          data.address ?? null,
          data.description ?? null,
          data.priority ?? null,
          status,
          data.assigned_to ?? null,
          data.assigned_name ?? null,
          startedAt,
          completedAt,
          data.resolution_notes ?? null,
          data.materials_used ?? null,
          data.photo_before ?? null,
          data.photo_after ?? null,
          data.lat ?? null,
          data.lng ?? null,
          existing.id
        ]
      );
      if (assetId && status === 'concluido') {
        await pool.query("UPDATE assets SET status = 'ativo', updated_at = NOW() WHERE id = $1", [assetId]);
      } else if (assetId && status === 'em_andamento') {
        await pool.query("UPDATE assets SET status = 'manutencao', updated_at = NOW() WHERE id = $1", [assetId]);
      }
      return rows[0];
    }

    const { rows } = await pool.query(
      `INSERT INTO tickets (client_id, asset_id, asset_client_id, title, address, description, priority, status, assigned_to, assigned_name, created_by, photo_before, lat, lng)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING *`,
      [
        data.client_id || null,
        assetId,
        data.asset_client_id || null,
        data.title,
        data.address || '',
        data.description || '',
        data.priority || 'media',
        data.status || 'aberto',
        data.assigned_to || null,
        data.assigned_name || '',
        user.id,
        data.photo_before || '',
        data.lat || null,
        data.lng || null
      ]
    );
    if (assetId) {
      await pool.query("UPDATE assets SET status = 'defeito', updated_at = NOW() WHERE id = $1", [assetId]);
    }
    return rows[0];
  }

  const db = loadLocalDb();
  let asset = data.asset_id ? db.assets.find((a) => a.id === Number(data.asset_id)) : null;
  if (!asset && data.asset_client_id) asset = db.assets.find((a) => a.client_id === data.asset_client_id);

  let item = data.id ? db.tickets.find((t) => t.id === Number(data.id)) : null;
  if (!item && data.client_id) item = db.tickets.find((t) => t.client_id === data.client_id);

  if (item) {
    const nextStatus = data.status || item.status;
    if (nextStatus === 'em_andamento' && !item.started_at) item.started_at = now;
    if (nextStatus === 'concluido' && !item.completed_at) item.completed_at = now;
    Object.assign(item, {
      title: data.title ?? item.title,
      address: data.address ?? item.address,
      description: data.description ?? item.description,
      priority: data.priority ?? item.priority,
      status: nextStatus,
      assigned_to: data.assigned_to !== undefined ? data.assigned_to : item.assigned_to,
      assigned_name: data.assigned_name !== undefined ? data.assigned_name : item.assigned_name,
      resolution_notes: data.resolution_notes ?? item.resolution_notes,
      materials_used: data.materials_used ?? item.materials_used,
      photo_before: data.photo_before ?? item.photo_before,
      photo_after: data.photo_after ?? item.photo_after,
      lat: data.lat ?? item.lat,
      lng: data.lng ?? item.lng
    });
    if (asset) {
      asset.status = nextStatus === 'concluido' ? 'ativo' : nextStatus === 'em_andamento' ? 'manutencao' : 'defeito';
      asset.updated_at = now;
    }
  } else {
    item = {
      id: db.seq.tickets++,
      client_id: data.client_id || null,
      asset_id: asset ? asset.id : null,
      asset_client_id: data.asset_client_id || null,
      title: data.title,
      address: data.address || '',
      description: data.description || '',
      priority: data.priority || 'media',
      status: data.status || 'aberto',
      assigned_to: data.assigned_to || null,
      assigned_name: data.assigned_name || '',
      created_by: user.id,
      created_at: now,
      started_at: null,
      completed_at: null,
      resolution_notes: '',
      materials_used: '',
      photo_before: data.photo_before || '',
      photo_after: data.photo_after || '',
      lat: data.lat || null,
      lng: data.lng || null
    };
    db.tickets.push(item);
    if (asset) {
      asset.status = 'defeito';
      asset.updated_at = now;
    }
  }
  saveLocalDb(db);
  return item;
}

module.exports = {
  initDb,
  findUserByUsername,
  listTechnicians,
  listAssets,
  upsertAsset,
  listTickets,
  upsertTicket
};
