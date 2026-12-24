const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const { Pool } = require('pg');

const USE_PG = Boolean(process.env.DATABASE_URL);
let pool = null;

const DATA_DIR = path.join(__dirname, '..', 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');

const MATERIAL_CATALOG_MIGRATION = 'estoque-inicial-materiais-rede-iluminacao';
const MUNICIPAL_BUILDINGS_MIGRATION = 'cadastro-predios-municipais-quarai-2026';
const LEGACY_MUNICIPAL_BUILDINGS = {
  'seed-pref-2': { name: 'Vila kennedy', notes: 'Prédio público (community_centre)' },
  'seed-pref-4': { name: 'ESF PROFLURB', notes: 'Prédio público (clinic)' }
};
const INITIAL_STOCK_UNLISTED = 1;
// Saldos de partida para conferência e ajuste no depósito.
const DEFAULT_MATERIALS = [
  ['Reator 250W', 'un', 12, 'iluminacao'],
  ['Reator 400W', 'un', 8, 'iluminacao'],
  ['Lâmpada Vapor Metálico 250W', 'un', 16, 'iluminacao'],
  ['Lâmpada Vapor Metálico 400W', 'un', 10, 'iluminacao'],
  ['Lâmpada LED 50W', 'un', 30, 'iluminacao'],
  ['Lâmpada LED 100W', 'un', 24, 'iluminacao'],
  ['Refletor LED 100W', 'un', 16, 'iluminacao'],
  ['Refletor LED 200W', 'un', 12, 'iluminacao'],
  ['Refletor LED 400W', 'un', 6, 'iluminacao'],
  ['Relé Fotoelétrico', 'un', 60, 'iluminacao'],
  ['Base para Relé', 'un', 50, 'iluminacao'],
  ['Luminária Pública LED 50W', 'un', 30, 'iluminacao'],
  ['Luminária Pública LED 80W', 'un', 24, 'iluminacao'],
  ['Luminária Pública LED 100W', 'un', 24, 'iluminacao'],
  ['Luminária Pública LED 150W', 'un', 16, 'iluminacao'],
  ['Luminária Pública LED 200W', 'un', 10, 'iluminacao'],
  ['Driver LED 50W', 'un', 12, 'iluminacao'],
  ['Driver LED 100W', 'un', 12, 'iluminacao'],
  ['Driver LED 150W', 'un', 8, 'iluminacao'],
  ['DPS para Luminária LED 10 kV', 'un', 30, 'iluminacao'],
  ['Soquete E27', 'un', 24, 'iluminacao'],
  ['Soquete E40 de Porcelana', 'un', 18, 'iluminacao'],
  ['Braço para Luminária 1 m', 'un', 20, 'iluminacao'],
  ['Braço para Luminária 2 m', 'un', 16, 'iluminacao'],
  ['Braço para Luminária 3 m', 'un', 10, 'iluminacao'],
  ['Ramal', 'un', 20, 'iluminacao'],
  ['Conector Perfurante', 'un', 80, 'iluminacao'],
  ['Cabo / Fio', 'm', 150, 'iluminacao'],
  ['Disjuntor Monofásico 20A', 'un', 20, 'eletricista'],
  ['Disjuntor Bipolar 32A', 'un', 12, 'eletricista'],
  ['Tomada 10A/20A', 'un', 30, 'eletricista'],
  ['Interruptor Simples/Paralelo', 'un', 25, 'eletricista'],
  ['Lâmpada Tubular LED 18W', 'un', 40, 'eletricista'],
  ['Fita Isolante', 'un', 30, 'eletricista'],
  ['Módulo LED Semafórico Vermelho', 'un', 8, 'sinaleira'],
  ['Módulo LED Semafórico Amarelo', 'un', 8, 'sinaleira'],
  ['Módulo LED Semafórico Verde', 'un', 8, 'sinaleira'],
  ['Controlador Semafórico', 'un', 4, 'sinaleira'],
  ['Botoeira de Pedestre', 'un', 6, 'sinaleira'],
  ['Cabo PP 4x1,5mm', 'm', 100, 'sinaleira'],
  ['Cabo Multiplexado 2 × 16 mm²', 'm', 200],
  ['Cabo Multiplexado 3 × 35 + 35 mm²', 'm', 150],
  ['Cabo de Cobre Flexível 1,5 mm²', 'm', 200],
  ['Cabo de Cobre Flexível 2,5 mm²', 'm', 250],
  ['Cabo de Cobre Flexível 4 mm²', 'm', 150],
  ['Cabo de Cobre para Aterramento 16 mm²', 'm', 100],
  ['Conector de Derivação Paralela', 'un', 40],
  ['Terminal de Compressão 16 mm²', 'un', 50],
  ['Terminal de Compressão 35 mm²', 'un', 40],
  ['Grampo de Ancoragem para Cabo Multiplexado', 'un', 36],
  ['Grampo de Suspensão para Cabo Multiplexado', 'un', 36],
  ['Isolador Roldana de Porcelana', 'un', 30],
  ['Armação Secundária de 1 Estribo', 'un', 24],
  ['Haste de Aterramento 2,4 m', 'un', 12],
  ['Conector para Haste de Aterramento', 'un', 18],
  ['Cinta Circular para Poste 180 mm', 'un', 30],
  ['Cinta Circular para Poste 200 mm', 'un', 30],
  ['Parafuso Galvanizado M16 × 200 mm', 'un', 60],
  ['Arruela Lisa Galvanizada M16', 'un', 100],
  ['Porca Galvanizada M16', 'un', 100],
  ['Fita Isolante PVC', 'rolo', 30],
  ['Fita de Autofusão', 'rolo', 18],
  ['Eletroduto PVC Rígido 25 mm', 'm', 60],
  ['Caixa de Passagem IP65', 'un', 16],
  ['Disjuntor Unipolar 16 A', 'un', 18],
  ['Fusível Cartucho 10 A', 'un', 24]
].map(([name, unit, stock_quantity, category = 'iluminacao']) => ({ name, unit, stock_quantity, category }));

async function initialAccounts() {
  const password = process.env.SMOTI_BOOTSTRAP_PASSWORD;
  if (!password) throw new Error('Defina SMOTI_BOOTSTRAP_PASSWORD para inicializar um banco sem usuários');
  const hash = await bcrypt.hash(password, 10);
  const accounts = [{ name: 'Chefe de Iluminação', username: 'chefe', role: 'chefe' }];
  if (process.env.NODE_ENV !== 'production') accounts.push(
    { name: 'Secretário Adjunto SMOTI', username: 'adjunto', role: 'adjunto' },
    { name: 'Técnico Carlos', username: 'tecnico1', role: 'tecnico' },
    { name: 'Técnico João', username: 'tecnico2', role: 'tecnico' }
  );
  return accounts.map((account) => ({ ...account, password_hash: hash, active: true }));
}

function loadLocalDb() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(DB_FILE)) {
    const initial = {
      users: [],
      assets: [],
      tickets: [],
      materials: [],
      seq: { users: 1, assets: 1, tickets: 1, materials: 1 }
    };
    fs.writeFileSync(DB_FILE, JSON.stringify(initial, null, 2));
    return initial;
  }
  const db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  if (!db.materials) db.materials = [];
  if (!db.seq.materials) db.seq.materials = 1;
  return db;
}

function saveLocalDb(db) {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
}

function buildingKey(value) {
  return (value || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/\bav\b/g, 'avenida').replace(/\br\b/g, 'rua')
    .replace(/\bdr\b/g, 'doutor')
    .replace(/[^a-z0-9]+/g, ' ').trim();
}

function municipalBuildingUpdates(buildings, assets) {
  return buildings.map((building) => {
    const address = buildingKey(building.address);
    const existing = assets.find((asset) => asset.client_id === building.client_id ||
      (asset.type === 'predio_prefeitura' &&
        (buildingKey(asset.name) === buildingKey(building.name) ||
          (/\s\d+$/.test(address) && buildingKey(asset.address) === address))))
      || assets.find((asset) => building.legacy_client_id && asset.client_id === building.legacy_client_id
        && asset.type === 'predio_prefeitura' && asset.name === LEGACY_MUNICIPAL_BUILDINGS[asset.client_id]?.name);
    const legacy = LEGACY_MUNICIPAL_BUILDINGS[existing?.client_id];
    const sameAddress = !existing?.address || buildingKey(existing.address) === address;
    return {
      id: existing?.id,
      client_id: building.client_id,
      code: building.code,
      name: legacy?.name === existing?.name || !existing ? building.name : existing.name,
      address: existing?.address || building.address,
      neighborhood: existing?.neighborhood || building.neighborhood || '',
      lat: existing?.lat ?? (sameAddress ? building.lat : null) ?? null,
      lng: existing?.lng ?? (sameAddress ? building.lng : null) ?? null,
      notes: (legacy && existing.notes === legacy.notes ? '' : existing?.notes) || (sameAddress ? building.notes : ''),
      source_url: existing?.source_url || (sameAddress ? building.source_url : null)
    };
  });
}

async function importMunicipalBuildings() {
  const seedPath = path.join(__dirname, 'municipal-buildings.json');
  if (!fs.existsSync(seedPath)) return;
  const buildings = JSON.parse(fs.readFileSync(seedPath, 'utf8'));
  if (!USE_PG) {
    const db = loadLocalDb();
    if (db.municipalBuildingsInitialized) return;
    const now = new Date().toISOString();
    for (const { id, ...building } of municipalBuildingUpdates(buildings, db.assets)) {
      if (id) {
        const asset = db.assets.find((row) => row.id === id);
        const { client_id, code, ...details } = building;
        Object.assign(asset, details);
      } else {
        db.assets.push({ ...building, id: db.seq.assets++, type: 'predio_prefeitura', status: 'ativo',
          created_at: now, updated_at: now });
      }
    }
    db.municipalBuildingsInitialized = true;
    saveLocalDb(db);
    return;
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const migration = await client.query(
      'INSERT INTO app_data_migrations (name) VALUES ($1) ON CONFLICT DO NOTHING RETURNING name',
      [MUNICIPAL_BUILDINGS_MIGRATION]
    );
    if (migration.rowCount) {
      await client.query('LOCK TABLE assets IN SHARE ROW EXCLUSIVE MODE');
      const { rows } = await client.query("SELECT * FROM assets WHERE type = 'predio_prefeitura' ORDER BY id");
      for (const building of municipalBuildingUpdates(buildings, rows)) {
        const { id, client_id, code, name, address, neighborhood, lat, lng, notes, source_url } = building;
        const details = [name, address, neighborhood, lat, lng, notes, source_url];
        if (id) {
          await client.query(
            'UPDATE assets SET name=$1, address=$2, neighborhood=$3, lat=$4, lng=$5, notes=$6, source_url=$7 WHERE id=$8',
            [...details, id]
          );
        } else {
          await client.query(
            `INSERT INTO assets (name, address, neighborhood, lat, lng, notes, source_url, client_id, code, type)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'predio_prefeitura') ON CONFLICT (client_id) DO NOTHING`,
            [...details, client_id, code]
          );
        }
      }
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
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
        type TEXT NOT NULL CHECK (type IN ('poste', 'predio_prefeitura', 'casa_populacao', 'sinaleira')),
        code TEXT NOT NULL,
        name TEXT NOT NULL,
        address TEXT DEFAULT '',
        neighborhood TEXT DEFAULT '',
        lat DOUBLE PRECISION NOT NULL,
        lng DOUBLE PRECISION NOT NULL,
        status TEXT NOT NULL DEFAULT 'ativo' CHECK (status IN ('ativo', 'defeito', 'manutencao')),
        notes TEXT DEFAULT '',
        pole_count INTEGER CHECK (pole_count IS NULL OR pole_count >= 0),
        location_verified_at TIMESTAMPTZ,
        created_by INTEGER REFERENCES users(id),
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );

      ALTER TABLE assets ADD COLUMN IF NOT EXISTS pole_count INTEGER CHECK (pole_count IS NULL OR pole_count >= 0);
      ALTER TABLE assets ADD COLUMN IF NOT EXISTS location_verified_at TIMESTAMPTZ;
      ALTER TABLE assets ADD COLUMN IF NOT EXISTS source_url TEXT;
      ALTER TABLE assets ALTER COLUMN lat DROP NOT NULL, ALTER COLUMN lng DROP NOT NULL;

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
        reported_by_type TEXT NOT NULL DEFAULT 'populacao' CHECK (reported_by_type IN ('secretario', 'populacao')),
        reported_by_name TEXT DEFAULT '',
        lat DOUBLE PRECISION,
        lng DOUBLE PRECISION
      );

      ALTER TABLE tickets ADD COLUMN IF NOT EXISTS address TEXT DEFAULT '';
      ALTER TABLE tickets ADD COLUMN IF NOT EXISTS materials_used TEXT DEFAULT '';
      ALTER TABLE tickets ADD COLUMN IF NOT EXISTS reported_by_type TEXT NOT NULL DEFAULT 'populacao';
      ALTER TABLE tickets ADD COLUMN IF NOT EXISTS reported_by_name TEXT DEFAULT '';
      ALTER TABLE tickets ADD COLUMN IF NOT EXISTS resolved_by INTEGER REFERENCES users(id) ON DELETE SET NULL;
      ALTER TABLE tickets ADD COLUMN IF NOT EXISTS resolved_name TEXT;

      CREATE TABLE IF NOT EXISTS materials (
        id SERIAL PRIMARY KEY,
        name TEXT UNIQUE NOT NULL,
        unit TEXT DEFAULT '',
        active BOOLEAN DEFAULT TRUE,
        stock_quantity NUMERIC,
        created_at TIMESTAMPTZ DEFAULT NOW()
      );
      ALTER TABLE materials ADD COLUMN IF NOT EXISTS stock_quantity NUMERIC;
      ALTER TABLE materials ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT 'iluminacao';
      CREATE TABLE IF NOT EXISTS expansion (
        id SERIAL PRIMARY KEY,
        street TEXT NOT NULL,
        neighborhood TEXT NOT NULL DEFAULT '',
        planned INTEGER NOT NULL DEFAULT 0 CHECK (planned >= 0),
        converted INTEGER NOT NULL DEFAULT 0 CHECK (converted >= 0 AND converted <= planned)
      );
      CREATE TABLE IF NOT EXISTS app_data_migrations (
        name TEXT PRIMARY KEY
      );

      ALTER TABLE tickets ADD COLUMN IF NOT EXISTS rejected_type TEXT DEFAULT '';
      ALTER TABLE tickets ADD COLUMN IF NOT EXISTS rejected_reason TEXT DEFAULT '';
      ALTER TABLE tickets ADD COLUMN IF NOT EXISTS rejected_by INTEGER REFERENCES users(id);
      ALTER TABLE tickets ADD COLUMN IF NOT EXISTS rejected_at TIMESTAMPTZ;
      ALTER TABLE tickets ADD COLUMN IF NOT EXISTS last_edited_by INTEGER REFERENCES users(id);
      ALTER TABLE tickets ADD COLUMN IF NOT EXISTS last_edited_name TEXT DEFAULT '';
      ALTER TABLE tickets ADD COLUMN IF NOT EXISTS last_edited_at TIMESTAMPTZ;
      ALTER TABLE tickets ADD COLUMN IF NOT EXISTS materials_detail TEXT DEFAULT '';
      ALTER TABLE tickets ADD COLUMN IF NOT EXISTS repair_verified_at TIMESTAMPTZ;
    `);

    const { rows } = await pool.query('SELECT COUNT(*)::int AS count FROM users');
    if (rows[0].count === 0) {
      for (const account of await initialAccounts()) {
        await pool.query('INSERT INTO users (name, username, password_hash, role) VALUES ($1, $2, $3, $4) ON CONFLICT (username) DO NOTHING',
          [account.name, account.username, account.password_hash, account.role]);
      }
    }

    await pool.query(`
      WITH migration AS (
        INSERT INTO app_data_migrations (name) VALUES ($1)
        ON CONFLICT DO NOTHING RETURNING name
      ), catalog AS (
        SELECT * FROM jsonb_to_recordset($2::jsonb)
          AS seed(name TEXT, unit TEXT, stock_quantity NUMERIC)
      ), existing AS (
        SELECT m.id, c.unit, COALESCE(c.stock_quantity, $3::numeric) AS stock_quantity
        FROM materials m LEFT JOIN catalog c ON lower(c.name) = lower(m.name)
      ), backfill AS (
        UPDATE materials m
        SET unit = COALESCE(NULLIF(m.unit, ''), e.unit, m.unit),
            stock_quantity = COALESCE(m.stock_quantity, e.stock_quantity)
        FROM existing e, migration
        WHERE m.id = e.id AND (m.stock_quantity IS NULL OR (COALESCE(m.unit, '') = '' AND e.unit IS NOT NULL))
      )
      INSERT INTO materials (name, unit, stock_quantity)
      SELECT c.name, c.unit, c.stock_quantity FROM catalog c CROSS JOIN migration
      WHERE NOT EXISTS (SELECT 1 FROM materials m WHERE lower(m.name) = lower(c.name))
      ON CONFLICT (name) DO NOTHING
    `, [MATERIAL_CATALOG_MIGRATION, JSON.stringify(DEFAULT_MATERIALS), INITIAL_STOCK_UNLISTED]);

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
      db.users = (await initialAccounts()).map((account, index) => ({ id: index + 1, ...account }));
      db.seq.users = db.users.length + 1;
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
    if (!db.materialCatalogInitialized) {
      const catalog = new Map(DEFAULT_MATERIALS.map((item) => [item.name.toLowerCase(), item]));
      const existingNames = new Set();
      for (const item of db.materials) {
        const name = item.name.toLowerCase();
        const seed = catalog.get(name);
        existingNames.add(name);
        if (!item.unit && seed) item.unit = seed.unit;
        item.stock_quantity ??= seed?.stock_quantity ?? INITIAL_STOCK_UNLISTED;
      }
      const now = new Date().toISOString();
      for (const item of DEFAULT_MATERIALS) {
        if (!existingNames.has(item.name.toLowerCase())) {
          db.materials.push({ id: db.seq.materials++, ...item, active: true, created_at: now });
        }
      }
      db.materialCatalogInitialized = true;
      saveLocalDb(db);
    }
  }
  await importMunicipalBuildings();
}

async function findUserByUsername(username) {
  if (USE_PG) {
    const { rows } = await pool.query('SELECT * FROM users WHERE username = $1 AND active = TRUE', [username]);
    return rows[0] || null;
  }
  const db = loadLocalDb();
  return db.users.find((u) => u.username === username && u.active) || null;
}

async function findActiveUserById(id) {
  if (USE_PG) {
    const { rows } = await pool.query('SELECT id, name, role FROM users WHERE id = $1 AND active = TRUE', [id]);
    return rows[0] || null;
  }
  return loadLocalDb().users.find((user) => user.id === id && user.active) || null;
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
  const coordinatesAbsent = data.lat == null && data.lng == null;
  const coordinatesProvided = data.lat !== undefined || data.lng !== undefined;
  if (!(coordinatesAbsent && data.type === 'predio_prefeitura') &&
    (data.lat == null || data.lng == null || data.lat === '' || data.lng === '' ||
      !(Math.abs(Number(data.lat)) <= 90 && Math.abs(Number(data.lng)) <= 180))) {
    throw new Error('Informe uma latitude e longitude válidas');
  }
  const lat = coordinatesAbsent ? null : Number(data.lat);
  const lng = coordinatesAbsent ? null : Number(data.lng);
  if (data.pole_count !== undefined && data.pole_count !== null && (!Number.isInteger(Number(data.pole_count)) || Number(data.pole_count) < 0)) {
    throw new Error('Quantidade de postes inválida');
  }
  const poleCount = data.pole_count === undefined || data.pole_count === null ? null : Number(data.pole_count);
  if (USE_PG) {
    if (data.client_id) {
      // INSERT atômico com ON CONFLICT: evita criar dois pontos de mapa duplicados se a
      // mesma requisição (com o mesmo client_id) chegar duas vezes (retry de sincronização
      // ou duplo toque no botão de salvar).
      const insertRes = await pool.query(
        `INSERT INTO assets (client_id, type, code, name, address, neighborhood, lat, lng, status, notes, pole_count, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
         ON CONFLICT (client_id) DO NOTHING
         RETURNING *`,
        [data.client_id, data.type, data.code, data.name, data.address || '', data.neighborhood || '', lat, lng, data.status || 'ativo', data.notes || '', poleCount, userId]
      );
      if (insertRes.rows[0]) return insertRes.rows[0];

      const { rows } = await pool.query(
        `UPDATE assets SET type=$1, code=$2, name=$3, address=$4, neighborhood=$5,
         lat=CASE WHEN $13 THEN $6 ELSE lat END, lng=CASE WHEN $13 THEN $7 ELSE lng END, status=$8, notes=$9,
         pole_count=CASE WHEN $12 THEN $10 ELSE pole_count END, updated_at=NOW()
         WHERE client_id=$11 RETURNING *`,
        [data.type, data.code, data.name, data.address || '', data.neighborhood || '', lat, lng, data.status || 'ativo',
          data.notes || '', poleCount, data.client_id, data.pole_count !== undefined, coordinatesProvided]
      );
      return rows[0];
    }
    const { rows } = await pool.query(
      `INSERT INTO assets (client_id, type, code, name, address, neighborhood, lat, lng, status, notes, pole_count, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *`,
      [data.client_id || null, data.type, data.code, data.name, data.address || '', data.neighborhood || '', lat, lng, data.status || 'ativo', data.notes || '', poleCount, userId]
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
      lat: coordinatesProvided ? lat : item.lat,
      lng: coordinatesProvided ? lng : item.lng,
      status: data.status ?? item.status,
      notes: data.notes ?? item.notes,
      pole_count: data.pole_count === undefined ? item.pole_count ?? null : poleCount,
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
      lat,
      lng,
      status: data.status || 'ativo',
      notes: data.notes || '',
      pole_count: poleCount,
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

// Aplica uma atualização a um chamado JÁ EXISTENTE (nunca cria linha nova).
// Usada tanto pelo caminho "update por id" quanto pelo caminho "update por client_id
// quando o INSERT por ON CONFLICT detecta que o chamado já existe".
// Desconta do estoque do depósito os materiais informados ao concluir um chamado.
// materialsDetailJson: string JSON tipo '[{"name":"Fio","qty":50},...]'.
// Material sem stock_quantity definido = não rastreado (não desconta, não avisa).
// Retorna lista de avisos (ex: estoque ficou negativo) para o front mostrar ao usuário.
async function decrementStockForDetail(materialsDetailJson, client = pool) {
  if (!materialsDetailJson) return [];
  let items;
  try {
    items = JSON.parse(materialsDetailJson);
  } catch {
    return [];
  }
  if (!Array.isArray(items) || !items.length) return [];
  const warnings = [];
  for (const it of items) {
    if (!it || !it.name) continue;
    const qty = Number(it.qty);
    if (!qty || qty <= 0) continue;
    if (USE_PG) {
      const res = await client.query(`UPDATE materials SET stock_quantity = stock_quantity - $2
        WHERE id = (SELECT id FROM materials WHERE lower(name) = lower($1) ORDER BY id LIMIT 1)
          AND stock_quantity IS NOT NULL RETURNING name, stock_quantity`, [it.name, qty]);
      const mat = res.rows[0];
      if (!mat || mat.stock_quantity === null) continue;
      const newQty = Number(mat.stock_quantity);
      if (newQty < 0) warnings.push(`${mat.name}: estoque ficou negativo (${newQty} ${''}) — ajuste o depósito`);
    } else {
      const localDb = loadLocalDb();
      const mat = localDb.materials.find((m) => m.name.toLowerCase() === it.name.toLowerCase());
      if (!mat || mat.stock_quantity === null || mat.stock_quantity === undefined) continue;
      const newQty = Number(mat.stock_quantity) - qty;
      mat.stock_quantity = newQty;
      saveLocalDb(localDb);
      if (newQty < 0) warnings.push(`${mat.name}: estoque ficou negativo (${newQty}) — ajuste o depósito`);
    }
  }
  return warnings;
}

function repairDistance(a, b) {
  if (!b || !Number.isFinite(b.lat) || !Number.isFinite(b.lng)) return Infinity;
  const longitudeScale = Math.cos((a.lat + b.lat) * Math.PI / 360);
  return Math.hypot(a.lat - b.lat, (a.lng - b.lng) * longitudeScale) * 111_320;
}

function validatedRepairPosition(existing, data, asset, user) {
  const position = data.repair_position;
  if (user.role !== 'tecnico' || Number(existing.assigned_to) !== Number(user.id)
    || existing.status !== 'em_andamento' || data.status !== 'concluido' || !position) return null;
  const { lat, lng, accuracy } = position;
  if (!Number.isFinite(lat) || Math.abs(lat) > 90 || !Number.isFinite(lng) || Math.abs(lng) > 180
    || !Number.isFinite(accuracy) || accuracy < 0 || accuracy > 25) return null;
  const hasReference = Boolean(asset || (Number.isFinite(existing.lat) && Number.isFinite(existing.lng)));
  if (hasReference && Math.min(repairDistance(position, existing), repairDistance(position, asset)) > 100) return null;
  return position;
}

function canAdjustStreet(position, asset) {
  return position && asset?.type === 'poste' && !asset.location_verified_at && repairDistance(position, asset) <= 100;
}

async function applyTicketUpdate(existing, data, assetId, now, user, client) {
  const status = ticketUpdateStatus(existing, data, user);
  if (data.status === 'concluido' && existing.status === 'concluido') return existing;
  const startedAt = status === 'em_andamento' && !existing.started_at ? now : existing.started_at;
  const completedAt = status === 'concluido' && !existing.completed_at ? now : existing.completed_at;
  const justCompleted = status === 'concluido' && existing.status !== 'concluido';
  let resolver = null;
  if (justCompleted) {
    const id = requestedResolver(data, user);
    resolver = id === user.id ? user : (await client.query(
      "SELECT id, name FROM users WHERE id = $1 AND role = 'tecnico' AND active FOR SHARE", [id]
    )).rows[0];
    if (!resolver) throw ticketConflict('Selecione um técnico ativo para registrar o conserto.');
  }
  const asset = assetId && data.repair_position
    ? (await client.query('SELECT id, type, lat, lng, location_verified_at FROM assets WHERE id = $1', [assetId])).rows[0] : null;
  const repair = validatedRepairPosition(existing, data, asset, user);
  const { rows } = await client.query(
    `UPDATE tickets SET
      title = COALESCE($1, title),
      address = COALESCE($2, address),
      description = COALESCE($3, description),
      priority = COALESCE($4, priority),
      status = $5,
      started_at = $6,
      completed_at = $7,
      resolution_notes = COALESCE($8, resolution_notes),
      materials_used = COALESCE($9, materials_used),
      photo_before = COALESCE($10, photo_before),
      photo_after = COALESCE($11, photo_after),
      reported_by_type = COALESCE($12, reported_by_type),
      reported_by_name = COALESCE($13, reported_by_name),
      materials_detail = COALESCE($14, materials_detail),
      lat = COALESCE($15, lat),
      lng = COALESCE($16, lng),
      repair_verified_at = COALESCE($18, repair_verified_at),
      resolved_by = COALESCE($19, resolved_by),
      resolved_name = COALESCE($20, resolved_name)
     WHERE id = $17 RETURNING *`,
    [
      data.title ?? null,
      data.address ?? null,
      data.description ?? null,
      data.priority ?? null,
      status,
      startedAt,
      completedAt,
      data.resolution_notes ?? null,
      data.materials_used ?? null,
      data.photo_before ?? null,
      data.photo_after ?? null,
      data.reported_by_type ?? null,
      data.reported_by_name ?? null,
      data.materials_detail ?? null,
      repair?.lat ?? data.lat ?? null,
      repair?.lng ?? data.lng ?? null,
      existing.id,
      repair ? now : null,
      resolver?.id ?? null,
      resolver?.name ?? null
    ]
  );
  if (assetId && status === 'concluido') {
    await client.query("UPDATE assets SET status = 'ativo', updated_at = NOW() WHERE id = $1", [assetId]);
    if (canAdjustStreet(repair, asset)) {
      await client.query(`UPDATE assets SET lat=$1, lng=$2, location_verified_at=$3
        WHERE id=$4 AND location_verified_at IS NULL AND type='poste' AND lat=$5 AND lng=$6`,
      [repair.lat, repair.lng, now, asset.id, asset.lat, asset.lng]);
    }
  } else if (assetId && status === 'em_andamento') {
    await client.query("UPDATE assets SET status = 'manutencao', updated_at = NOW() WHERE id = $1", [assetId]);
  }
  let stockWarnings = [];
  if (justCompleted) {
    stockWarnings = await decrementStockForDetail(data.materials_detail ?? existing.materials_detail, client);
  }
  return { ...rows[0], stock_warnings: stockWarnings };
}

async function updatePostgresTicket(data, assetId, now, user) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = data.id
      ? await client.query('SELECT * FROM tickets WHERE id = $1 FOR UPDATE', [data.id])
      : await client.query('SELECT * FROM tickets WHERE client_id = $1 FOR UPDATE', [data.client_id]);
    const existing = rows[0];
    if (!existing) throw ticketConflict('O chamado não está disponível para esta operação.');
    const updated = await applyTicketUpdate(existing, data, assetId || existing.asset_id, now, user, client);
    await client.query('COMMIT');
    return updated;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function acceptTicket({ id, client_id }, user) {
  if (!['tecnico', 'chefe'].includes(user.role)) return null;
  const now = new Date().toISOString();
  if (USE_PG) {
    const match = '(id = $1 OR ($1 IS NULL AND client_id = $2))';
    const { rows: [accepted] } = await pool.query(
      `UPDATE tickets SET status = 'em_andamento', assigned_to = $3, assigned_name = $4, started_at = $5
       WHERE ${match} AND status = 'aberto' RETURNING *`,
      [id ?? null, client_id ?? null, user.id, user.name, now]
    );
    if (accepted) {
      if (accepted.asset_id) await pool.query("UPDATE assets SET status = 'manutencao', updated_at = NOW() WHERE id = $1", [accepted.asset_id]);
      return accepted;
    }
    const { rows: [existing] } = await pool.query(`SELECT * FROM tickets WHERE ${match}`, [id ?? null, client_id ?? null]);
    return existing?.assigned_to === user.id && ['em_andamento', 'concluido'].includes(existing.status) ? existing : null;
  }

  const db = loadLocalDb();
  const ticket = db.tickets.find((item) => id ? item.id === Number(id) : client_id && item.client_id === client_id);
  if (!ticket) return null;
  if (ticket.status !== 'aberto') return ticket.assigned_to === user.id ? ticket : null;
  Object.assign(ticket, { status: 'em_andamento', assigned_to: user.id, assigned_name: user.name, started_at: now });
  const asset = db.assets.find((item) => item.id === ticket.asset_id);
  if (asset) Object.assign(asset, { status: 'manutencao', updated_at: now });
  saveLocalDb(db);
  return ticket;
}

async function hasActiveTicket(ticketId, technicianId) {
  if (USE_PG) {
    const { rowCount } = await pool.query("SELECT 1 FROM tickets WHERE id = $1 AND assigned_to = $2 AND status = 'em_andamento'", [ticketId, technicianId]);
    return rowCount > 0;
  }
  return loadLocalDb().tickets.some((ticket) => ticket.id === ticketId && ticket.assigned_to === technicianId && ticket.status === 'em_andamento');
}

function ticketConflict(message) {
  return Object.assign(new Error(message), { status: 409 });
}

function requestedResolver(data, user) {
  const id = user.role === 'chefe' ? data.resolved_by ?? user.id : user.id;
  if (!Number.isSafeInteger(id) || id < 1 || id > 2147483647) {
    throw ticketConflict('Selecione quem realizou o conserto.');
  }
  return id;
}

function ticketUpdateStatus(existing, data, user) {
  if (data.status === 'concluido') {
    if (!['tecnico', 'chefe'].includes(user.role) || Number(existing.assigned_to) !== Number(user.id)
      || !['em_andamento', 'concluido'].includes(existing.status)) {
      throw ticketConflict('Somente quem assumiu o chamado pode concluí-lo.');
    }
    return 'concluido';
  }
  if (data.status && data.status !== existing.status) throw ticketConflict('O chamado já mudou de situação.');
  return existing.status;
}

async function upsertTicket(data, user) {
  const now = new Date().toISOString();
  if (USE_PG) {
    let assetId = data.asset_id || null;
    if (!assetId && data.asset_client_id) {
      const aRes = await pool.query('SELECT id FROM assets WHERE client_id = $1', [data.asset_client_id]);
      if (aRes.rows[0]) assetId = aRes.rows[0].id;
    }

    // Caminho 1: atualização de uma linha já conhecida pelo id numérico (ex: técnico
    // concluindo o chamado). A linha já existe com certeza, não há criação envolvida
    // e portanto não há risco de duplicidade aqui.
    if (data.id || user.role === 'tecnico' || (data.status && data.status !== 'aberto')) {
      return updatePostgresTicket(data, assetId, now, user);
    }

    // Caminho 2: criação (ou reenvio) de um chamado identificado por client_id.
    // O INSERT com ON CONFLICT (client_id) DO NOTHING é ATÔMICO no Postgres: mesmo que
    // duas requisições cheguem ao mesmo tempo para o mesmo client_id (duplo toque no
    // botão, reenvio de sincronização após resposta perdida na rede), o banco garante
    // que só uma linha é criada. A outra cai no "DO NOTHING" e segue para o UPDATE.
    if (data.client_id) {
      const insertRes = await pool.query(
        `INSERT INTO tickets (client_id, asset_id, asset_client_id, title, address, description, priority, status, assigned_to, assigned_name, created_by, photo_before, reported_by_type, reported_by_name, lat, lng)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
         ON CONFLICT (client_id) DO NOTHING
         RETURNING *`,
        [
          data.client_id,
          assetId,
          data.asset_client_id || null,
          data.title,
          data.address || '',
          data.description || '',
          data.priority || 'media',
          'aberto',
          null,
          '',
          user.id,
          data.photo_before || '',
          data.reported_by_type || 'populacao',
          data.reported_by_name || '',
          data.lat || null,
          data.lng || null
        ]
      );
      if (insertRes.rows[0]) {
        if (assetId) {
          await pool.query("UPDATE assets SET status = 'defeito', updated_at = NOW() WHERE id = $1", [assetId]);
        }
        return insertRes.rows[0];
      }
      // Conflito: já existe um chamado com esse client_id (reenvio/retry). Trata como
      // atualização em vez de criar uma segunda linha.
      return updatePostgresTicket(data, assetId, now, user);
    }

    throw new Error('Chamado precisa de id ou client_id');
  }

  // LIMITAÇÃO CONHECIDA deste modo (sem Postgres, usado só sem DATABASE_URL configurada):
  // a checagem de duplicidade abaixo não é atômica como no Postgres (não há ON CONFLICT
  // em arquivo JSON). Em uso normal (um usuário de cada vez, sem concorrência real) isso
  // nunca vira problema; mas é por isso que o modo de produção recomendado é sempre com
  // Postgres (DATABASE_URL), que é a trava de verdade contra chamados duplicados.
  const db = loadLocalDb();
  let asset = data.asset_id ? db.assets.find((a) => a.id === Number(data.asset_id)) : null;
  if (!asset && data.asset_client_id) asset = db.assets.find((a) => a.client_id === data.asset_client_id);

  let item = data.id ? db.tickets.find((t) => t.id === Number(data.id)) : null;
  if (!item && data.client_id) item = db.tickets.find((t) => t.client_id === data.client_id);

  if (item) {
    if (!asset && item.asset_id) asset = db.assets.find((a) => a.id === item.asset_id);
    const nextStatus = ticketUpdateStatus(item, data, user);
    if (data.status === 'concluido' && item.status === 'concluido') return item;
    const justCompleted = nextStatus === 'concluido' && item.status !== 'concluido';
    if (justCompleted) {
      const id = requestedResolver(data, user);
      const resolver = id === user.id ? user : db.users.find((account) =>
        account.id === id && account.role === 'tecnico' && account.active !== false);
      if (!resolver) throw ticketConflict('Selecione um técnico ativo para registrar o conserto.');
      item.resolved_by = resolver.id;
      item.resolved_name = resolver.name;
    }
    const repair = validatedRepairPosition(item, data, asset, user);
    if (nextStatus === 'em_andamento' && !item.started_at) item.started_at = now;
    if (nextStatus === 'concluido' && !item.completed_at) item.completed_at = now;
    Object.assign(item, {
      title: data.title ?? item.title,
      address: data.address ?? item.address,
      description: data.description ?? item.description,
      priority: data.priority ?? item.priority,
      status: nextStatus,
      resolution_notes: data.resolution_notes ?? item.resolution_notes,
      materials_used: data.materials_used ?? item.materials_used,
      materials_detail: data.materials_detail ?? item.materials_detail,
      photo_before: data.photo_before ?? item.photo_before,
      photo_after: data.photo_after ?? item.photo_after,
      reported_by_type: data.reported_by_type ?? item.reported_by_type,
      reported_by_name: data.reported_by_name ?? item.reported_by_name,
      lat: repair?.lat ?? data.lat ?? item.lat,
      lng: repair?.lng ?? data.lng ?? item.lng,
      repair_verified_at: repair ? now : item.repair_verified_at
    });
    if (asset) {
      asset.status = nextStatus === 'concluido' ? 'ativo' : nextStatus === 'em_andamento' ? 'manutencao' : 'defeito';
      asset.updated_at = now;
      if (canAdjustStreet(repair, asset)) {
        asset.lat = repair.lat;
        asset.lng = repair.lng;
        asset.location_verified_at = now;
      }
    }
    saveLocalDb(db);
    const stockWarnings = justCompleted ? await decrementStockForDetail(data.materials_detail ?? item.materials_detail) : [];
    return { ...item, stock_warnings: stockWarnings };
  } else {
    if (data.id || user.role === 'tecnico' || (data.status && data.status !== 'aberto')) {
      throw ticketConflict('O chamado não está disponível para esta operação.');
    }
    item = {
      id: db.seq.tickets++,
      client_id: data.client_id || null,
      asset_id: asset ? asset.id : null,
      asset_client_id: data.asset_client_id || null,
      title: data.title,
      address: data.address || '',
      description: data.description || '',
      priority: data.priority || 'media',
      status: 'aberto',
      assigned_to: null,
      assigned_name: '',
      created_by: user.id,
      created_at: now,
      started_at: null,
      completed_at: null,
      resolution_notes: '',
      materials_used: '',
      photo_before: data.photo_before || '',
      photo_after: data.photo_after || '',
      reported_by_type: data.reported_by_type || 'populacao',
      reported_by_name: data.reported_by_name || '',
      materials_detail: '',
      rejected_type: '',
      rejected_reason: '',
      rejected_by: null,
      rejected_at: null,
      last_edited_by: null,
      last_edited_name: '',
      last_edited_at: null,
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

async function listTechniciansAdmin() {
  if (USE_PG) {
    const { rows } = await pool.query(
      "SELECT id, name, username, role, active FROM users WHERE role = 'tecnico' ORDER BY active DESC, name"
    );
    return rows;
  }
  const db = loadLocalDb();
  return db.users
    .filter((u) => u.role === 'tecnico')
    .map(({ id, name, username, role, active }) => ({ id, name, username, role, active }));
}

async function createTechnician({ name, username, password }) {
  const hash = await bcrypt.hash(password, 10);
  const uname = String(username).trim().toLowerCase();
  if (USE_PG) {
    const { rows } = await pool.query(
      `INSERT INTO users (name, username, password_hash, role, active) VALUES ($1,$2,$3,'tecnico', TRUE)
       RETURNING id, name, username, role, active`,
      [name, uname, hash]
    );
    return rows[0];
  }
  const db = loadLocalDb();
  if (db.users.some((u) => u.username === uname)) {
    throw new Error('Já existe um usuário com esse nome de usuário');
  }
  const item = { id: db.seq.users++, name, username: uname, password_hash: hash, role: 'tecnico', active: true };
  db.users.push(item);
  saveLocalDb(db);
  const { password_hash, ...safe } = item;
  return safe;
}

async function updateTechnician(id, data) {
  if (USE_PG) {
    const sets = [];
    const vals = [];
    let i = 1;
    if (data.name !== undefined) { sets.push(`name = $${i++}`); vals.push(data.name); }
    if (data.username !== undefined) { sets.push(`username = $${i++}`); vals.push(String(data.username).trim().toLowerCase()); }
    if (data.active !== undefined) { sets.push(`active = $${i++}`); vals.push(Boolean(data.active)); }
    if (data.password) {
      const hash = await bcrypt.hash(data.password, 10);
      sets.push(`password_hash = $${i++}`);
      vals.push(hash);
    }
    if (!sets.length) {
      const { rows } = await pool.query('SELECT id, name, username, role, active FROM users WHERE id = $1', [id]);
      return rows[0];
    }
    vals.push(id);
    const { rows } = await pool.query(
      `UPDATE users SET ${sets.join(', ')} WHERE id = $${i} AND role = 'tecnico' RETURNING id, name, username, role, active`,
      vals
    );
    return rows[0];
  }
  const db = loadLocalDb();
  const item = db.users.find((u) => u.id === Number(id) && u.role === 'tecnico');
  if (!item) throw new Error('Técnico não encontrado');
  if (data.name !== undefined) item.name = data.name;
  if (data.username !== undefined) item.username = String(data.username).trim().toLowerCase();
  if (data.active !== undefined) item.active = Boolean(data.active);
  if (data.password) item.password_hash = await bcrypt.hash(data.password, 10);
  saveLocalDb(db);
  const { password_hash, ...safe } = item;
  return safe;
}

async function listMaterials() {
  if (USE_PG) {
    const { rows } = await pool.query('SELECT * FROM materials ORDER BY active DESC, name');
    return rows;
  }
  const db = loadLocalDb();
  return [...db.materials].sort((a, b) => (a.active === b.active ? a.name.localeCompare(b.name) : a.active ? -1 : 1));
}

async function createMaterial({ name, unit, stock_quantity, category }) {
  const stock = stock_quantity === undefined || stock_quantity === null || stock_quantity === '' ? null : Number(stock_quantity);
  const cat = ['iluminacao', 'eletricista', 'sinaleira'].includes(category) ? category : 'iluminacao';
  if (USE_PG) {
    const { rows } = await pool.query(
      `INSERT INTO materials (name, unit, stock_quantity, category) VALUES ($1,$2,$3,$4)
       ON CONFLICT (name) DO UPDATE SET active = TRUE, category = EXCLUDED.category RETURNING *`,
      [name, unit || '', stock, cat]
    );
    return rows[0];
  }
  const db = loadLocalDb();
  let item = db.materials.find((m) => m.name.toLowerCase() === String(name).toLowerCase());
  if (item) {
    item.active = true;
    if (unit !== undefined) item.unit = unit;
    if (stock !== null) item.stock_quantity = stock;
    if (category !== undefined) item.category = cat;
  } else {
    item = { id: db.seq.materials++, name, unit: unit || '', active: true, stock_quantity: stock, category: cat, created_at: new Date().toISOString() };
    db.materials.push(item);
  }
  saveLocalDb(db);
  return item;
}

async function updateMaterial(id, data) {
  if (USE_PG) {
    const sets = [];
    const vals = [];
    let i = 1;
    if (data.name !== undefined) { sets.push(`name = $${i++}`); vals.push(data.name); }
    if (data.unit !== undefined) { sets.push(`unit = $${i++}`); vals.push(data.unit); }
    if (data.category !== undefined) { sets.push(`category = $${i++}`); vals.push(data.category); }
    if (data.active !== undefined) { sets.push(`active = $${i++}`); vals.push(Boolean(data.active)); }
    if (data.stock_quantity !== undefined) {
      sets.push(`stock_quantity = $${i++}`);
      vals.push(data.stock_quantity === null || data.stock_quantity === '' ? null : Number(data.stock_quantity));
    }
    if (!sets.length) {
      const { rows } = await pool.query('SELECT * FROM materials WHERE id = $1', [id]);
      return rows[0];
    }
    vals.push(id);
    const { rows } = await pool.query(`UPDATE materials SET ${sets.join(', ')} WHERE id = $${i} RETURNING *`, vals);
    return rows[0];
  }
  const db = loadLocalDb();
  const item = db.materials.find((m) => m.id === Number(id));
  if (!item) throw new Error('Material não encontrado');
  if (data.name !== undefined) item.name = data.name;
  if (data.unit !== undefined) item.unit = data.unit;
  if (data.active !== undefined) item.active = Boolean(data.active);
  if (data.stock_quantity !== undefined) {
    item.stock_quantity = data.stock_quantity === null || data.stock_quantity === '' ? null : Number(data.stock_quantity);
  }
  saveLocalDb(db);
  return item;
}

async function listExpansion() {
  if (USE_PG) {
    const { rows } = await pool.query('SELECT id, street, neighborhood, planned, converted FROM expansion ORDER BY street, neighborhood, id');
    return rows;
  }
  return loadLocalDb().expansion || [];
}

async function createExpansion(data) {
  const entry = validateExpansion(data);
  if (USE_PG) {
    const { rows } = await pool.query('INSERT INTO expansion (street, neighborhood, planned, converted) VALUES ($1,$2,$3,$4) RETURNING id, street, neighborhood, planned, converted', [entry.street, entry.neighborhood, entry.planned, entry.converted]);
    return rows[0];
  }
  const db = loadLocalDb();
  db.expansion ||= [];
  db.seq.expansion ||= 1;
  const saved = { id: db.seq.expansion++, ...entry };
  db.expansion.push(saved);
  saveLocalDb(db);
  return saved;
}

function validateExpansion(data) {
  const street = String(data.street || '').trim();
  const neighborhood = String(data.neighborhood || '').trim();
  const planned = Number(data.planned);
  const converted = Number(data.converted);
  if (!street || !Number.isInteger(planned) || planned < 0 || !Number.isInteger(converted) || converted < 0 || converted > planned) throw new Error('Dados de ampliação inválidos');
  return { street, neighborhood, planned, converted };
}

async function updateExpansion(id, data) {
  const current = (await listExpansion()).find((entry) => Number(entry.id) === Number(id));
  if (!current) return null;
  const entry = validateExpansion({ ...current, ...data });
  if (USE_PG) {
    const { rows } = await pool.query('UPDATE expansion SET street=$1, neighborhood=$2, planned=$3, converted=$4 WHERE id=$5 RETURNING id, street, neighborhood, planned, converted', [entry.street, entry.neighborhood, entry.planned, entry.converted, id]);
    return rows[0] || null;
  }
  const db = loadLocalDb();
  const index = db.expansion.findIndex((item) => Number(item.id) === Number(id));
  db.expansion[index] = { id: db.expansion[index].id, ...entry };
  saveLocalDb(db);
  return db.expansion[index];
}

// Recusa de chamado: volta pro status "aberto", desatribui o técnico, e registra
// motivo + quem recusou + quando. Guarda só a ÚLTIMA recusa (não um histórico completo
// de N recusas) — limitação deliberada para manter o escopo administrável; se precisar
// do histórico completo de todas as recusas, isso vira uma tabela própria depois.
async function rejectTicket(id, { reason_type, reason_text }, user) {
  const now = new Date().toISOString();
  const manager = user.role === 'chefe' || user.role === 'adjunto';
  if (USE_PG) {
    const { rows } = await pool.query(
      `UPDATE tickets SET
        status = 'aberto',
        assigned_to = NULL,
        assigned_name = '',
        started_at = NULL,
        rejected_type = $1,
        rejected_reason = $2,
        rejected_by = $3,
        rejected_at = $4
       WHERE id = $5 AND status <> 'concluido' AND ($6 OR status = 'aberto' OR assigned_to = $3) RETURNING *`,
      [reason_type || 'outro', reason_text || '', user.id, now, id, manager]
    );
    if (!rows[0]) throw ticketConflict('O chamado não está disponível para recusa.');
    return rows[0];
  }
  const db = loadLocalDb();
  const item = db.tickets.find((t) => t.id === Number(id));
  if (!item || item.status === 'concluido'
    || (!manager && item.status !== 'aberto' && Number(item.assigned_to) !== Number(user.id))) {
    throw ticketConflict('O chamado não está disponível para recusa.');
  }
  Object.assign(item, {
    status: 'aberto',
    assigned_to: null,
    assigned_name: '',
    started_at: null,
    rejected_type: reason_type || 'outro',
    rejected_reason: reason_text || '',
    rejected_by: user.id,
    rejected_at: now
  });
  saveLocalDb(db);
  return item;
}

// Edição administrativa de um chamado (usada na aba Relatório). Diferente do fluxo normal
// de abrir/aceitar/concluir: aqui é um gestor corrigindo dados já registrados, por isso
// GRAVAMOS quem editou e quando — é o rastro de auditoria pedido.
async function editTicketFields(id, data, user) {
  if (USE_PG) {
    const { rows } = await pool.query(
      `UPDATE tickets SET
        title = COALESCE($1, title),
        description = COALESCE($2, description),
        priority = COALESCE($3, priority),
        resolution_notes = COALESCE($4, resolution_notes),
        materials_used = COALESCE($5, materials_used),
        last_edited_by = $6,
        last_edited_name = $7,
        last_edited_at = $8
       WHERE id = $9 RETURNING *`,
      [
        data.title ?? null,
        data.description ?? null,
        data.priority ?? null,
        data.resolution_notes ?? null,
        data.materials_used ?? null,
        user.id,
        user.name,
        new Date().toISOString(),
        id
      ]
    );
    if (!rows[0]) throw new Error('Chamado não encontrado');
    return rows[0];
  }
  const db = loadLocalDb();
  const item = db.tickets.find((t) => t.id === Number(id));
  if (!item) throw new Error('Chamado não encontrado');
  Object.assign(item, {
    title: data.title ?? item.title,
    description: data.description ?? item.description,
    priority: data.priority ?? item.priority,
    resolution_notes: data.resolution_notes ?? item.resolution_notes,
    materials_used: data.materials_used ?? item.materials_used,
    last_edited_by: user.id,
    last_edited_name: user.name,
    last_edited_at: new Date().toISOString()
  });
  saveLocalDb(db);
  return item;
}

module.exports = {
  initDb,
  findUserByUsername,
  listTechnicians,
  findActiveUserById,
  acceptTicket,
  hasActiveTicket,
  listAssets,
  upsertAsset,
  listTickets,
  upsertTicket,
  listTechniciansAdmin,
  createTechnician,
  updateTechnician,
  listMaterials,
  createMaterial,
  updateMaterial,
  listExpansion,
  createExpansion,
  updateExpansion,
  rejectTicket,
  editTicketFields
};
