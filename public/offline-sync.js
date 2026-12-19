window.OfflineSync = (() => {
  const KEYS = {
    ASSETS: 'smoti_assets_cache',
    TICKETS: 'smoti_tickets_cache',
    TECHS: 'smoti_techs_cache',
    MATERIALS: 'smoti_materials_cache',
    EXPANSION: 'smoti_expansion_cache',
    QUEUE: 'smoti_pending_queue'
  };

  function readJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function writeJson(key, val) {
    localStorage.setItem(key, JSON.stringify(val));
  }

  function uuid() {
    if (crypto && crypto.randomUUID) return crypto.randomUUID();
    return 'cid-' + Date.now() + '-' + Math.random().toString(16).slice(2);
  }

  function getQueue() {
    return readJson(KEYS.QUEUE, []);
  }

  function enqueue(kind, payload) {
    const queue = getQueue();
    const user = readJson('smoti_user', null);
    queue.push({ id: uuid(), ownerId: user?.id, kind, payload, queuedAt: new Date().toISOString() });
    writeJson(KEYS.QUEUE, queue);
    return queue.length;
  }

  function saveCache(assets, tickets, techs) {
    if (assets) writeJson(KEYS.ASSETS, assets);
    if (tickets) writeJson(KEYS.TICKETS, tickets);
    if (techs) writeJson(KEYS.TECHS, techs);
  }

  function getCache() {
    return {
      assets: readJson(KEYS.ASSETS, []),
      tickets: readJson(KEYS.TICKETS, []),
      techs: readJson(KEYS.TECHS, [])
    };
  }

  async function sendQueue(token) {
    const ownerId = readJson('smoti_user', null)?.id;
    const all = getQueue().map((entry) => entry.id ? entry : { ...entry, id: uuid(), ownerId });
    const queue = all.filter((entry) => entry.ownerId == null || entry.ownerId === ownerId);
    if (!queue.length || !navigator.onLine || !token) return { synced: 0 };
    writeJson(KEYS.QUEUE, all);

    const assets = queue.filter((q) => q.kind === 'asset').map((q) => q.payload);
    const tickets = queue.filter((q) => q.kind === 'ticket').map((q) => q.payload);

    const res = await fetch('/api/sync', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({ assets, tickets })
    });

    if (!res.ok) throw new Error('Falha ao sincronizar');
    const data = await res.json();
    const sent = new Set(queue.map((entry) => entry.id));
    writeJson(KEYS.QUEUE, getQueue().filter((entry) => !sent.has(entry.id)));
    saveCache(data.assets, data.tickets, null);
    return { synced: queue.length, assets: data.assets, tickets: data.tickets, ticketConflicts: data.ticketConflicts };
  }

  let pendingFlush;
  function flush(token) {
    if (pendingFlush) return pendingFlush;
    pendingFlush = sendQueue(token).finally(() => { pendingFlush = null; });
    return pendingFlush;
  }

  function pendingEntries() {
    const ownerId = readJson('smoti_user', null)?.id;
    return getQueue().filter((entry) => entry.ownerId == null || entry.ownerId === ownerId);
  }

  function compressImage(file, maxSize = 1024, quality = 0.72) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (e) => {
        const img = new Image();
        img.onload = () => {
          let { width, height } = img;
          if (width > maxSize || height > maxSize) {
            if (width > height) {
              height = Math.round((height * maxSize) / width);
              width = maxSize;
            } else {
              width = Math.round((width * maxSize) / height);
              height = maxSize;
            }
          }
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, width, height);
          resolve(canvas.toDataURL('image/jpeg', quality));
        };
        img.onerror = reject;
        img.src = e.target.result;
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  function saveMaterials(materials) {
    writeJson(KEYS.MATERIALS, materials || []);
  }

  function getMaterials() {
    return readJson(KEYS.MATERIALS, []);
  }

  return {
    uuid,
    countPending: () => pendingEntries().length,
    pendingTicketKeys: () => new Set(pendingEntries().filter((entry) => entry.kind === 'ticket')
      .flatMap(({ payload }) => [payload.id, payload.client_id]).filter(Boolean).map(String)),
    enqueue,
    saveCache,
    getCache,
    flush,
    compressImage,
    saveMaterials,
    getMaterials,
    getExpansion: () => readJson(KEYS.EXPANSION, []),
    saveExpansion: (entries) => writeJson(KEYS.EXPANSION, entries)
  };
})();
