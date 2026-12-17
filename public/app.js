const QUARAI_COORDS = [-30.3872, -56.4514];

const state = {
  token: localStorage.getItem('smoti_token') || '',
  user: JSON.parse(localStorage.getItem('smoti_user') || 'null'),
  assets: [],
  tickets: [],
  techs: [],
  filter: 'todos',
  search: '',
  map: null,
  markersLayer: null,
  compressedPhoto: ''
};

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isManager() {
  return state.user && (state.user.role === 'chefe' || state.user.role === 'adjunto');
}

function roleLabel(role) {
  if (role === 'chefe') return 'Chefe de Setor';
  if (role === 'adjunto') return 'Secretário Adjunto';
  return 'Técnico';
}

function typeLabel(type) {
  if (type === 'poste') return 'Poste';
  if (type === 'predio_prefeitura') return 'Prédio Pref.';
  return 'Casa Pop.';
}

function statusLabel(status) {
  if (status === 'aberto') return 'Aberto';
  if (status === 'em_andamento') return 'Em Andamento';
  return 'Concluído';
}

function updateNetworkUI() {
  const pill = $('#net-status');
  const online = navigator.onLine;
  pill.textContent = online ? 'Online' : 'Offline';
  pill.className = `net-pill ${online ? 'online' : 'offline'}`;

  const queueLen = OfflineSync.getQueue().length;
  const btnSync = $('#btn-sync');
  $('#sync-count').textContent = queueLen;
  btnSync.classList.toggle('hidden', queueLen === 0);
}

async function api(path, options = {}) {
  const res = await fetch(path, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${state.token}`,
      ...(options.headers || {})
    }
  });
  if (res.status === 401) {
    logout();
    throw new Error('Sessão expirada');
  }
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Erro na requisição');
  return data;
}

async function loadData() {
  const cached = OfflineSync.getCache();
  state.assets = cached.assets;
  state.tickets = cached.tickets;
  state.techs = cached.techs;

  if (navigator.onLine && state.token) {
    try {
      await OfflineSync.flush(state.token);
      const [assets, tickets, techs] = await Promise.all([
        api('/api/assets'),
        api('/api/tickets'),
        api('/api/technicians')
      ]);
      state.assets = assets;
      state.tickets = tickets;
      state.techs = techs;
      OfflineSync.saveCache(assets, tickets, techs);
    } catch {
      // Fallback to cache silently when offline/unreachable
    }
  }
  renderAll();
}

function renderKPIs() {
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const month = now.toISOString().slice(0, 7);

  $('#kpi-andamento').textContent = state.tickets.filter((t) => t.status === 'em_andamento').length;
  $('#kpi-abertos').textContent = state.tickets.filter((t) => t.status === 'aberto').length;
  $('#kpi-hoje').textContent = state.tickets.filter((t) => t.status === 'concluido' && (t.completed_at || '').startsWith(today)).length;
  $('#kpi-mes').textContent = state.tickets.filter((t) => t.status === 'concluido' && (t.completed_at || '').startsWith(month)).length;
}

function initMap() {
  if (state.map) return;
  state.map = L.map('map').setView(QUARAI_COORDS, 14);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '&copy; OpenStreetMap'
  }).addTo(state.map);
  state.markersLayer = L.layerGroup().addTo(state.map);

  state.map.on('click', (e) => {
    if (!isManager()) return;
    openAssetModal(e.latlng.lat, e.latlng.lng);
  });
}

function renderMap() {
  if (!state.map || !state.markersLayer) return;
  state.markersLayer.clearLayers();

  const colors = {
    poste: '#fbbf24',
    predio_prefeitura: '#38bdf8',
    casa_populacao: '#a78bfa'
  };

  state.assets.forEach((a) => {
    if (!a.lat || !a.lng) return;
    const marker = L.circleMarker([a.lat, a.lng], {
      radius: 8,
      fillColor: colors[a.type] || '#fbbf24',
      color: a.status === 'defeito' ? '#ef4444' : '#0f172a',
      weight: a.status === 'defeito' ? 3 : 2,
      fillOpacity: 0.92
    });
    marker.bindPopup(`
      <strong>${a.code} — ${a.name}</strong><br/>
      Tipo: ${typeLabel(a.type)}<br/>
      Status: ${a.status}<br/>
      ${a.address ? a.address + '<br/>' : ''}
      ${a.notes || ''}
    `);
    marker.addTo(state.markersLayer);
  });

  state.tickets
    .filter((t) => t.status === 'em_andamento' && t.lat && t.lng)
    .forEach((t) => {
      const techMarker = L.circleMarker([t.lat, t.lng], {
        radius: 11,
        fillColor: '#22c55e',
        color: '#ffffff',
        weight: 2,
        fillOpacity: 0.95
      });
      techMarker.bindPopup(`
        <strong>Técnico em Atendimento</strong><br/>
        ${t.assigned_name || 'Técnico'}<br/>
        Chamado: ${t.title}<br/>
        Local: ${t.asset_code || ''} ${t.asset_name || ''}
      `);
      techMarker.addTo(state.markersLayer);
    });
}

function renderTickets() {
  const container = $('#tickets-list');
  const filtered = state.tickets.filter((t) => state.filter === 'todos' || t.status === state.filter);

  if (!filtered.length) {
    container.innerHTML = '<p class="card-meta">Nenhum chamado encontrado.</p>';
    return;
  }

  container.innerHTML = filtered
    .map((t) => {
      const canStart = t.status === 'aberto';
      const canFinish = t.status === 'em_andamento';
      return `
        <article class="card">
          <div class="card-top">
            <div>
              <h4 class="card-title">${t.title}</h4>
              <p class="card-meta">${t.asset_code ? `[${t.asset_code}] ` : ''}${t.asset_name || 'Local não vinculado'}</p>
            </div>
            <span class="badge badge-${t.status}">${statusLabel(t.status)}</span>
          </div>
          ${(t.address || t.asset_address) ? `<p class="card-meta"><strong>Endereço:</strong> ${t.address || t.asset_address}</p>` : ''}
          ${t.description ? `<p class="card-meta">${t.description}</p>` : ''}
          <p class="card-meta">
            Prioridade: <strong>${t.priority}</strong> • Técnico: <strong>${t.assigned_name || 'Não atribuído'}</strong>
          </p>
          ${t.resolution_notes ? `<p class="card-meta"><strong>Resolução:</strong> ${t.resolution_notes}</p>` : ''}
          ${t.materials_used ? `<div class="materials-tag"><strong>Materiais:</strong> ${t.materials_used}</div>` : ''}
          ${t.photo_after ? `<img class="card-photo" src="${t.photo_after}" alt="Foto do conserto" />` : ''}
          <div class="card-actions">
            ${canStart ? `<button class="btn btn-primary btn-sm" onclick="startTicket(${t.id || 'null'}, '${t.client_id || ''}')">Iniciar Atendimento (GPS)</button>` : ''}
            ${canFinish ? `<button class="btn btn-primary btn-sm" onclick="openResolveModal(${t.id || 'null'}, '${t.client_id || ''}')">Concluir + Foto</button>` : ''}
          </div>
        </article>
      `;
    })
    .join('');
}

function renderAssets() {
  const container = $('#assets-list');
  const q = state.search.toLowerCase();
  const filtered = state.assets.filter(
    (a) =>
      !q ||
      (a.code || '').toLowerCase().includes(q) ||
      (a.name || '').toLowerCase().includes(q) ||
      (a.address || '').toLowerCase().includes(q) ||
      (a.neighborhood || '').toLowerCase().includes(q)
  );

  if (!filtered.length) {
    container.innerHTML = '<p class="card-meta">Nenhum ponto mapeado ainda.</p>';
    return;
  }

  container.innerHTML = filtered
    .map(
      (a) => `
      <article class="card">
        <div class="card-top">
          <div>
            <h4 class="card-title">${a.code} — ${a.name}</h4>
            <p class="card-meta">${a.address || 'Sem endereço'} ${a.neighborhood ? `• ${a.neighborhood}` : ''}</p>
          </div>
          <span class="badge badge-type">${typeLabel(a.type)}</span>
        </div>
        <p class="card-meta">Status: <strong>${a.status}</strong> • GPS: ${Number(a.lat).toFixed(5)}, ${Number(a.lng).toFixed(5)}</p>
        ${a.notes ? `<p class="card-meta">${a.notes}</p>` : ''}
      </article>
    `
    )
    .join('');
}

function renderStreetsDatalist() {
  const dl = $('#streets-datalist');
  if (!dl) return;
  const unique = Array.from(new Set(state.assets.map((a) => a.address || a.name).filter(Boolean))).sort();
  dl.innerHTML = unique.map((s) => `<option value="${esc(s)}"></option>`).join('');
}

function renderAll() {
  updateNetworkUI();
  renderKPIs();
  renderMap();
  renderTickets();
  renderAssets();
  renderStreetsDatalist();
}

function openAssetModal(lat = QUARAI_COORDS[0], lng = QUARAI_COORDS[1]) {
  $('#asset-lat').value = Number(lat).toFixed(6);
  $('#asset-lng').value = Number(lng).toFixed(6);
  $('#modal-asset').classList.remove('hidden');
}

function openTicketModal() {
  const assetSel = $('#ticket-asset');
  if (!state.assets.length) {
    assetSel.innerHTML = '<option value="">Cadastre um ponto no mapa primeiro</option>';
  } else {
    const groups = [
      { type: 'predio_prefeitura', label: 'Prédios da Prefeitura' },
      { type: 'poste', label: 'Postes / Ruas' },
      { type: 'casa_populacao', label: 'Casas da População' }
    ];
    assetSel.innerHTML = groups
      .map((g) => {
        const items = state.assets.filter((a) => a.type === g.type);
        if (!items.length) return '';
        const opts = items
          .map((a) => {
            const est = a.estimated_poles ? ` (~${a.estimated_poles} postes)` : '';
            return `<option value="${a.id || ''}" data-cid="${a.client_id || ''}">${esc(a.code)} — ${esc(a.name)}${est}</option>`;
          })
          .join('');
        return `<optgroup label="${g.label} (${items.length})">${opts}</optgroup>`;
      })
      .join('');
  }

  const techSel = $('#ticket-tech');
  techSel.innerHTML =
    '<option value="">Sem técnico definido</option>' +
    state.techs.map((t) => `<option value="${t.id}" data-name="${t.name}">${t.name}</option>`).join('');

  $('#modal-ticket').classList.remove('hidden');
}

window.openResolveModal = (id, cid) => {
  $('#resolve-ticket-id').value = id || '';
  $('#resolve-ticket-cid').value = cid || '';
  $('#resolve-notes').value = '';
  $('#resolve-materials-extra').value = '';
  $$('#materials-grid input[type="checkbox"]').forEach((cb) => (cb.checked = false));
  $('#resolve-photo').value = '';
  $('#resolve-preview').classList.add('hidden');
  state.compressedPhoto = '';
  $('#modal-resolve').classList.remove('hidden');
};

function getGPS() {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 6000 }
    );
  });
}

window.startTicket = async (id, cid) => {
  const gps = await getGPS();
  const payload = {
    id: id || undefined,
    client_id: cid || undefined,
    status: 'em_andamento',
    lat: gps ? gps.lat : undefined,
    lng: gps ? gps.lng : undefined
  };

  if (navigator.onLine && id) {
    try {
      await api(`/api/tickets/${id}`, { method: 'PATCH', body: JSON.stringify(payload) });
      await loadData();
      return;
    } catch {}
  }

  OfflineSync.enqueue('ticket', payload);
  const target = state.tickets.find((t) => (id && t.id === id) || (cid && t.client_id === cid));
  if (target) Object.assign(target, payload);
  OfflineSync.saveCache(state.assets, state.tickets, state.techs);
  renderAll();
};

function logout() {
  localStorage.removeItem('smoti_token');
  localStorage.removeItem('smoti_user');
  state.token = '';
  state.user = null;
  $('#app-shell').classList.add('hidden');
  $('#login-screen').classList.remove('hidden');
}

function enterApp() {
  $('#login-screen').classList.add('hidden');
  $('#app-shell').classList.remove('hidden');
  $('#user-badge').textContent = `${state.user.name} (${roleLabel(state.user.role)})`;
  $$('.manager-only').forEach((el) => el.classList.toggle('hidden', !isManager()));
  initMap();
  setTimeout(() => state.map && state.map.invalidateSize(), 150);
  loadData();
}

// EVENT LISTENERS
$('#login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('#login-error').classList.add('hidden');
  try {
    const res = await fetch('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: $('#login-user').value,
        password: $('#login-pass').value
      })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Falha no login');
    state.token = data.token;
    state.user = data.user;
    localStorage.setItem('smoti_token', data.token);
    localStorage.setItem('smoti_user', JSON.stringify(data.user));
    enterApp();
  } catch (err) {
    $('#login-error').textContent = err.message;
    $('#login-error').classList.remove('hidden');
  }
});

$('#btn-logout').addEventListener('click', logout);

$$('.tab').forEach((btn) => {
  btn.addEventListener('click', () => {
    $$('.tab').forEach((b) => b.classList.remove('active'));
    $$('.tab-panel').forEach((p) => p.classList.remove('active'));
    btn.classList.add('active');
    $(`#tab-${btn.dataset.tab}`).classList.add('active');
    if (btn.dataset.tab === 'mapa' && state.map) {
      setTimeout(() => state.map.invalidateSize(), 100);
    }
  });
});

$$('.pill').forEach((pill) => {
  pill.addEventListener('click', () => {
    $$('.pill').forEach((p) => p.classList.remove('active'));
    pill.classList.add('active');
    state.filter = pill.dataset.filter;
    renderTickets();
  });
});

$('#asset-search').addEventListener('input', (e) => {
  state.search = e.target.value;
  renderAssets();
});

$$('[data-close]').forEach((btn) => {
  btn.addEventListener('click', () => $(`#${btn.dataset.close}`).classList.add('hidden'));
});

$('#btn-new-asset').addEventListener('click', () => openAssetModal());
$('#btn-add-pin-gps').addEventListener('click', async () => {
  const gps = await getGPS();
  openAssetModal(gps ? gps.lat : QUARAI_COORDS[0], gps ? gps.lng : QUARAI_COORDS[1]);
});
$('#btn-asset-gps').addEventListener('click', async () => {
  const gps = await getGPS();
  if (gps) {
    $('#asset-lat').value = gps.lat.toFixed(6);
    $('#asset-lng').value = gps.lng.toFixed(6);
  }
});

$('#form-asset').addEventListener('submit', async (e) => {
  e.preventDefault();
  const payload = {
    client_id: OfflineSync.uuid(),
    type: $('#asset-type').value,
    code: $('#asset-code').value.trim(),
    name: $('#asset-name').value.trim(),
    address: $('#asset-address').value.trim(),
    neighborhood: $('#asset-neighborhood').value.trim(),
    lat: Number($('#asset-lat').value),
    lng: Number($('#asset-lng').value),
    status: $('#asset-status').value,
    notes: $('#asset-notes').value.trim()
  };

  $('#modal-asset').classList.add('hidden');
  e.target.reset();

  if (navigator.onLine) {
    try {
      await api('/api/assets', { method: 'POST', body: JSON.stringify(payload) });
      await loadData();
      return;
    } catch {}
  }

  OfflineSync.enqueue('asset', payload);
  state.assets.unshift(payload);
  OfflineSync.saveCache(state.assets, state.tickets, state.techs);
  renderAll();
});

$('#btn-new-ticket').addEventListener('click', openTicketModal);

$('#form-ticket').addEventListener('submit', async (e) => {
  e.preventDefault();
  const assetOpt = $('#ticket-asset').selectedOptions[0];
  const techOpt = $('#ticket-tech').selectedOptions[0];
  const neighborhood = $('#ticket-neighborhood').value.trim();
  const street = $('#ticket-street').value.trim();
  const addrDetail = $('#ticket-address').value.trim();
  const fullAddress = [street, addrDetail, neighborhood ? `Bairro ${neighborhood}` : ''].filter(Boolean).join(' — ');

  const payload = {
    client_id: OfflineSync.uuid(),
    asset_id: assetOpt && assetOpt.value ? Number(assetOpt.value) : null,
    asset_client_id: assetOpt ? assetOpt.dataset.cid : null,
    title: $('#ticket-title').value.trim(),
    address: fullAddress,
    description: $('#ticket-desc').value.trim(),
    priority: $('#ticket-priority').value,
    assigned_to: techOpt && techOpt.value ? Number(techOpt.value) : null,
    assigned_name: techOpt && techOpt.value ? techOpt.dataset.name : ''
  };

  $('#modal-ticket').classList.add('hidden');
  e.target.reset();

  if (navigator.onLine) {
    try {
      await api('/api/tickets', { method: 'POST', body: JSON.stringify(payload) });
      await loadData();
      return;
    } catch {}
  }

  OfflineSync.enqueue('ticket', payload);
  state.tickets.unshift({ ...payload, status: 'aberto', created_at: new Date().toISOString() });
  OfflineSync.saveCache(state.assets, state.tickets, state.techs);
  renderAll();
});

$('#resolve-photo').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  state.compressedPhoto = await OfflineSync.compressImage(file);
  $('#resolve-preview').src = state.compressedPhoto;
  $('#resolve-preview').classList.remove('hidden');
});

$('#form-resolve').addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = $('#resolve-ticket-id').value;
  const cid = $('#resolve-ticket-cid').value;
  const checkedMats = $$('#materials-grid input[type="checkbox"]:checked').map((cb) => cb.value);
  const extraMat = $('#resolve-materials-extra').value.trim();
  if (extraMat) checkedMats.push(extraMat);

  const payload = {
    id: id ? Number(id) : undefined,
    client_id: cid || undefined,
    status: 'concluido',
    resolution_notes: $('#resolve-notes').value.trim(),
    materials_used: checkedMats.join(', '),
    photo_after: state.compressedPhoto || undefined
  };

  $('#modal-resolve').classList.add('hidden');

  if (navigator.onLine && id) {
    try {
      await api(`/api/tickets/${id}`, { method: 'PATCH', body: JSON.stringify(payload) });
      await loadData();
      return;
    } catch {}
  }

  OfflineSync.enqueue('ticket', payload);
  const target = state.tickets.find((t) => (id && t.id === Number(id)) || (cid && t.client_id === cid));
  if (target) {
    Object.assign(target, payload, { completed_at: new Date().toISOString() });
  }
  OfflineSync.saveCache(state.assets, state.tickets, state.techs);
  renderAll();
});

$('#btn-sync').addEventListener('click', () => loadData());
window.addEventListener('online', () => {
  updateNetworkUI();
  loadData();
});
window.addEventListener('offline', updateNetworkUI);

function norm(str) {
  return String(str ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function attachAutocomplete(inputId, listId, getOptions) {
  const input = $(inputId);
  const list = $(listId);
  if (!input || !list) return;

  const renderMatches = () => {
    const q = norm(input.value.trim());
    const unique = Array.from(new Set(getOptions().filter(Boolean))).sort();
    const matches = (q ? unique.filter((s) => norm(s).includes(q)) : unique).slice(0, 100);
    if (!matches.length) {
      list.classList.add('hidden');
      return;
    }
    list.innerHTML = matches.map((m) => `<div class="autocomplete-item">${esc(m)}</div>`).join('');
    list.classList.remove('hidden');
    list.querySelectorAll('.autocomplete-item').forEach((item) => {
      item.addEventListener('mousedown', (e) => {
        e.preventDefault();
        input.value = item.textContent;
        list.classList.add('hidden');
        input.dispatchEvent(new Event('change', { bubbles: true }));
      });
    });
  };

  input.addEventListener('input', renderMatches);
  input.addEventListener('focus', renderMatches);
  input.addEventListener('blur', () => setTimeout(() => list.classList.add('hidden'), 150));
}

const QUARAI_BAIRROS = [
  'Bairro Beira Rio', 'Bairro Centro', 'Bairro José de Abreu', 'Bairro Povo Novo', 'Bairro Saladeiro',
  'Comerciários', 'Jorge Japur', 'Loteamento Chácara Branca', 'Loteamento Colina Santa Tereza',
  'Loteamento José Carlos Soriano', 'Loteamento Nova Aurora', 'Loteamento Novo Horizonte',
  'Loteamento Nunes', 'Loteamento Orlando Osório', 'Loteamento Peralts', 'Loteamento Plano Alto',
  'Loteamento Plano Alto II', 'Loteamento Salamanca', 'Loteamento Santa Carmem',
  'Loteamento Santa Helenara', 'Loteamento São Cipriano', 'Loteamento São Fernando',
  'Parque Residencial Jardim do Trevo', 'Quarta Brigada', 'Vasco Alves', 'Vila Barbosa',
  'Vila Celina Martins', 'Vila Centenário', 'Vila do Hospital', 'Vila do Joquey',
  'Vila dos Sargentos', 'Vila Doutor Cadocha', 'Vila Floresta', 'Vila Gaudêncio Conceição',
  'Vila Jesus Carreiro', 'Vila Jorge Japur', 'Vila Kennedy', 'Vila Lauro Macedo',
  'Vila Morelle', 'Vila Olimpo I e II', 'Vila Popular', 'Vila Profilurb',
  'Vila Promorar I', 'Vila Promorar II', 'Vila São Francisco', 'Vila Soares Andréa',
  'Vila Tosman', 'Vila Valia'
];

attachAutocomplete('#ticket-neighborhood', '#ticket-neighborhood-list', () => [
  ...QUARAI_BAIRROS,
  ...state.assets.map((a) => a.neighborhood)
]);

attachAutocomplete('#ticket-street', '#ticket-street-list', () => {
  const b = $('#ticket-neighborhood').value.trim().toLowerCase();
  return state.assets
    .filter((a) => !b || (a.neighborhood || '').toLowerCase().includes(b) || (a.neighborhood || '').toLowerCase() === 'quaraí')
    .map((a) => a.name || a.address);
});

attachAutocomplete('#ticket-address', '#ticket-address-list', () => {
  const b = norm($('#ticket-neighborhood').value.trim());
  const s = norm($('#ticket-street').value.trim());
  return state.assets
    .filter((a) => (!b || norm(a.neighborhood || '').includes(b)) && (!s || norm(a.name || a.address || '').includes(s)))
    .map((a) => a.address || a.name);
});

$('#ticket-neighborhood').addEventListener('change', () => {
  const b = norm($('#ticket-neighborhood').value.trim());
  $('#ticket-street').value = '';
  $('#ticket-address').value = '';

  const assetSel = $('#ticket-asset');
  const filtered = b ? state.assets.filter((a) => norm(a.neighborhood || '').includes(b)) : state.assets;
  const groups = [
    { type: 'predio_prefeitura', label: 'Prédios da Prefeitura' },
    { type: 'poste', label: 'Postes / Ruas' },
    { type: 'casa_populacao', label: 'Casas da População' }
  ];
  assetSel.innerHTML = groups
    .map((g) => {
      const items = filtered.filter((a) => a.type === g.type);
      if (!items.length) return '';
      const opts = items
        .map((a) => `<option value="${a.id || ''}" data-cid="${a.client_id || ''}">${esc(a.code)} — ${esc(a.name)}</option>`)
        .join('');
      return `<optgroup label="${g.label} (${items.length})">${opts}</optgroup>`;
    })
    .join('') || '<option value="">Nenhum ponto neste bairro</option>';
});

$('#ticket-street').addEventListener('change', () => {
  const s = norm($('#ticket-street').value.trim());
  if (!s) return;
  const match = state.assets.find((a) => norm(a.name) === s || norm(a.address) === s)
    || state.assets.find((a) => norm(a.name).includes(s) || norm(a.address).includes(s));
  if (!match) return;

  if (match.neighborhood && !$('#ticket-neighborhood').value.trim()) {
    $('#ticket-neighborhood').value = match.neighborhood;
  }
  const assetSel = $('#ticket-asset');
  if (match.id && Array.from(assetSel.options).some((o) => Number(o.value) === match.id)) {
    assetSel.value = String(match.id);
  }
});

if (state.token && state.user) {
  enterApp();
}
