const QUARAI_COORDS = [-30.3872, -56.4514];

const state = {
  token: localStorage.getItem('smoti_token') || '',
  user: JSON.parse(localStorage.getItem('smoti_user') || 'null'),
  assets: [],
  tickets: [],
  techs: [],
  techsAdmin: [],
  materials: [],
  filter: 'todos',
  search: '',
  reportSearch: '',
  map: null,
  markersLayer: null,
  compressedPhoto: '',
  compressedPhotoBefore: ''
};

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

// Trava simples contra duplo clique/duplo toque em formulários e botões de ação única:
// evita disparar duas requisições (e, no caso de chamados, dois registros) a partir do
// mesmo clique duplicado. Cada formId só pode estar "em andamento" uma vez por vez.
const formSubmitting = new Set();
function guardSubmit(formId, submitBtnSelector, fn) {
  return async (e) => {
    e.preventDefault();
    if (formSubmitting.has(formId)) return;
    formSubmitting.add(formId);
    const btn = submitBtnSelector ? e.target.querySelector(submitBtnSelector) : null;
    if (btn) btn.disabled = true;
    try {
      await fn(e);
    } finally {
      formSubmitting.delete(formId);
      if (btn) btn.disabled = false;
    }
  };
}

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

window.openLightbox = (src) => {
  if (!src) return;
  $('#lightbox-img').src = src;
  $('#lightbox').classList.remove('hidden');
};
window.closeLightbox = () => {
  $('#lightbox').classList.add('hidden');
  $('#lightbox-img').src = '';
};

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

// Número do chamado para correlacionar com materiais/fotos/relatórios: é o id
// sequencial do banco. Chamados criados offline ainda não têm esse id até
// sincronizar — nesse meio-tempo mostramos um aviso em vez de inventar um número.
function ticketNumberLabel(t) {
  if (t.id) return `#${t.id}`;
  return 'offline — aguardando sincronização';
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
  state.materials = OfflineSync.getMaterials();

  if (navigator.onLine && state.token) {
    try {
      await OfflineSync.flush(state.token);
      const [assets, tickets, techs, materials] = await Promise.all([
        api('/api/assets'),
        api('/api/tickets'),
        api('/api/technicians'),
        api('/api/materials')
      ]);
      state.assets = assets;
      state.tickets = tickets;
      state.techs = techs;
      state.materials = materials;
      OfflineSync.saveCache(assets, tickets, techs);
      OfflineSync.saveMaterials(materials);

      if (isManager()) {
        try {
          state.techsAdmin = await api('/api/technicians/all');
        } catch {
          state.techsAdmin = [];
        }
      }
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
    poste: '#f5a623',
    predio_prefeitura: '#45c7c0',
    casa_populacao: '#a78bfa'
  };

  state.assets.forEach((a) => {
    if (!a.lat || !a.lng) return;
    const marker = L.circleMarker([a.lat, a.lng], {
      radius: 8,
      fillColor: colors[a.type] || '#f5a623',
      color: a.status === 'defeito' ? '#f2555f' : '#0a0f1c',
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
        fillColor: '#35c57e',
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
        <article class="card" data-status="${t.status}">
          <div class="card-top">
            <div>
              <h4 class="card-title">${t.title} <span class="ticket-number">${ticketNumberLabel(t)}</span></h4>
              <p class="card-meta">${t.asset_code ? `[${t.asset_code}] ` : ''}${t.asset_name || 'Local não vinculado'}</p>
            </div>
            <span class="badge badge-${t.status}">${statusLabel(t.status)}</span>
          </div>
          ${(t.address || t.asset_address) ? `<p class="card-meta"><strong>Endereço:</strong> ${t.address || t.asset_address}</p>` : ''}
          ${t.description ? `<p class="card-meta">${t.description}</p>` : ''}
          <p class="card-meta">
            Prioridade: <strong>${t.priority}</strong> • Técnico: <strong>${t.assigned_name || 'Não atribuído'}</strong>
          </p>
          <p class="card-meta">
            Solicitado por: <strong>${t.reported_by_type === 'secretario' ? 'Secretário/Prefeitura' : 'População'}${t.reported_by_name ? ` — ${esc(t.reported_by_name)}` : ''}</strong>
          </p>
          ${t.resolution_notes ? `<p class="card-meta"><strong>Resolução:</strong> ${t.resolution_notes}</p>` : ''}
          ${t.materials_used ? `<div class="materials-tag"><strong>Materiais:</strong> ${t.materials_used}</div>` : ''}
          ${t.photo_before ? `<img class="card-photo" src="${t.photo_before}" alt="Foto enviada na abertura do chamado" onclick="openLightbox('${t.photo_before}')" />` : ''}
          ${t.photo_after ? `<img class="card-photo" src="${t.photo_after}" alt="Foto do conserto" onclick="openLightbox('${t.photo_after}')" />` : ''}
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

function renderTecnicos() {
  const container = $('#tecnicos-list');
  if (!container) return;
  if (!state.techsAdmin.length) {
    container.innerHTML = '<p class="card-meta">Nenhum técnico cadastrado ainda.</p>';
    return;
  }
  container.innerHTML = state.techsAdmin
    .map(
      (t) => `
      <article class="card">
        <div class="card-top">
          <div>
            <h4 class="card-title">${esc(t.name)}</h4>
            <p class="card-meta">Usuário: ${esc(t.username)}</p>
          </div>
          <span class="status-pill ${t.active ? 'status-active' : 'status-inactive'}">${t.active ? 'Ativo' : 'Inativo'}</span>
        </div>
        <div class="card-actions">
          <button class="btn btn-ghost btn-sm" onclick="openTecnicoModal(${t.id})">Editar</button>
          <button class="btn btn-ghost btn-sm" onclick="toggleTecnicoActive(${t.id}, ${!t.active})">${t.active ? 'Desativar' : 'Reativar'}</button>
        </div>
      </article>
    `
    )
    .join('');
}

function renderMateriais() {
  const container = $('#materiais-list');
  if (!container) return;
  if (!state.materials.length) {
    container.innerHTML = '<p class="card-meta">Nenhum material cadastrado ainda.</p>';
    return;
  }
  container.innerHTML = state.materials
    .map(
      (m) => `
      <article class="card">
        <div class="card-top">
          <div>
            <h4 class="card-title">${esc(m.name)}</h4>
            ${m.unit ? `<p class="card-meta">Unidade: ${esc(m.unit)}</p>` : ''}
          </div>
          <span class="status-pill ${m.active !== false ? 'status-active' : 'status-inactive'}">${m.active !== false ? 'Ativo' : 'Inativo'}</span>
        </div>
        <div class="card-actions">
          <button class="btn btn-ghost btn-sm" onclick="openMaterialModal(${m.id})">Editar</button>
          <button class="btn btn-ghost btn-sm" onclick="toggleMaterialActive(${m.id}, ${!(m.active !== false)})">${m.active !== false ? 'Desativar' : 'Reativar'}</button>
        </div>
      </article>
    `
    )
    .join('');
}

function renderReport() {
  const tbody = $('#report-tbody');
  if (!tbody) return;
  const q = state.reportSearch.toLowerCase();
  const rows = state.tickets.filter(
    (t) =>
      !q ||
      String(t.id || '').includes(q.replace('#', '')) ||
      (t.title || '').toLowerCase().includes(q) ||
      (t.assigned_name || '').toLowerCase().includes(q) ||
      (t.asset_name || '').toLowerCase().includes(q) ||
      (t.asset_code || '').toLowerCase().includes(q)
  );

  if (!rows.length) {
    tbody.innerHTML = '<tr><td colspan="10" class="card-meta">Nenhum chamado encontrado.</td></tr>';
    return;
  }

  const fmt = (iso) => (iso ? new Date(iso).toLocaleString('pt-BR') : '—');

  tbody.innerHTML = rows
    .map((t) => {
      const reportedLabel = t.reported_by_type === 'secretario'
        ? `<span class="report-badge-sec">Secretário</span>`
        : `<span class="report-badge-pop">População</span>`;
      return `
      <tr>
        <td><span class="ticket-number">${ticketNumberLabel(t)}</span></td>
        <td><strong>${esc(t.title)}</strong><br/><span class="card-meta">${statusLabel(t.status)}</span></td>
        <td>${esc(t.asset_code ? `[${t.asset_code}] ` : '')}${esc(t.asset_name || t.address || '—')}</td>
        <td>${reportedLabel}${t.reported_by_name ? `<br/>${esc(t.reported_by_name)}` : ''}</td>
        <td>${esc(t.assigned_name || '—')}</td>
        <td>${esc(t.materials_used || '—')}</td>
        <td>${fmt(t.created_at)}</td>
        <td>${fmt(t.completed_at)}</td>
        <td>${t.photo_before ? `<img class="report-thumb" src="${t.photo_before}" alt="Foto do chamado" onclick="openLightbox('${t.photo_before}')" />` : '—'}</td>
        <td>${t.photo_after ? `<img class="report-thumb" src="${t.photo_after}" alt="Foto da resolução" onclick="openLightbox('${t.photo_after}')" />` : '—'}</td>
      </tr>
    `;
    })
    .join('');
}

function renderAll() {
  updateNetworkUI();
  renderKPIs();
  renderMap();
  renderTickets();
  renderAssets();
  renderStreetsDatalist();
  if (isManager()) {
    renderTecnicos();
    renderMateriais();
    renderReport();
  }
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

  $('#ticket-reported-type').value = 'populacao';
  $('#ticket-reported-name').value = '';
  $('#ticket-photo').value = '';
  $('#ticket-photo-preview').classList.add('hidden');
  state.compressedPhotoBefore = '';

  $('#modal-ticket').classList.remove('hidden');
}

function renderMaterialsGrid() {
  const grid = $('#materials-grid');
  if (!grid) return;
  const active = state.materials.filter((m) => m.active !== false);
  if (!active.length) {
    grid.innerHTML = '<p class="card-meta">Nenhum material cadastrado. Peça a um gestor para cadastrar na aba Materiais.</p>';
    return;
  }
  grid.innerHTML = active
    .map((m) => `<label class="mat-item"><input type="checkbox" value="${esc(m.name)}" /> ${esc(m.name)}${m.unit ? ` (${esc(m.unit)})` : ''}</label>`)
    .join('');
}

window.openResolveModal = (id, cid) => {
  $('#resolve-ticket-id').value = id || '';
  $('#resolve-ticket-cid').value = cid || '';
  const ticket = state.tickets.find((t) => (id && t.id === id) || (cid && t.client_id === cid));
  $('#resolve-ticket-number').textContent = ticket ? ticketNumberLabel(ticket) : '';
  $('#resolve-notes').value = '';
  $('#resolve-materials-extra').value = '';
  renderMaterialsGrid();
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
  const guardKey = `start-${id || cid}`;
  if (formSubmitting.has(guardKey)) return;
  formSubmitting.add(guardKey);
  try {
    await startTicketInner(id, cid);
  } finally {
    formSubmitting.delete(guardKey);
  }
};

async function startTicketInner(id, cid) {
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
}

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

$('#form-asset').addEventListener('submit', guardSubmit('form-asset', 'button[type="submit"]', async (e) => {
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
}));

$('#btn-new-ticket').addEventListener('click', openTicketModal);

$('#ticket-photo').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  state.compressedPhotoBefore = await OfflineSync.compressImage(file);
  $('#ticket-photo-preview').src = state.compressedPhotoBefore;
  $('#ticket-photo-preview').classList.remove('hidden');
});

$('#form-ticket').addEventListener('submit', guardSubmit('form-ticket', 'button[type="submit"]', async (e) => {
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
    assigned_name: techOpt && techOpt.value ? techOpt.dataset.name : '',
    reported_by_type: $('#ticket-reported-type').value,
    reported_by_name: $('#ticket-reported-name').value.trim(),
    photo_before: state.compressedPhotoBefore || ''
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
}));

$('#resolve-photo').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  state.compressedPhoto = await OfflineSync.compressImage(file);
  $('#resolve-preview').src = state.compressedPhoto;
  $('#resolve-preview').classList.remove('hidden');
});

$('#form-resolve').addEventListener('submit', guardSubmit('form-resolve', 'button[type="submit"]', async (e) => {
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
}));

// EQUIPE (TECNICOS)
window.openTecnicoModal = (id) => {
  const tech = id ? state.techsAdmin.find((t) => t.id === id) : null;
  $('#tecnico-error').classList.add('hidden');
  $('#tecnico-id').value = tech ? tech.id : '';
  $('#tecnico-name').value = tech ? tech.name : '';
  $('#tecnico-username').value = tech ? tech.username : '';
  $('#tecnico-password').value = '';
  $('#tecnico-password-label').textContent = tech ? 'Nova senha (deixe em branco para manter)' : 'Senha';
  $('#tecnico-password').placeholder = tech ? 'Deixe em branco para não alterar' : 'Ex: smoti2026';
  $('#tecnico-active').checked = tech ? Boolean(tech.active) : true;
  $('#tecnico-active-wrap').classList.toggle('hidden', !tech);
  $('#modal-tecnico-title').textContent = tech ? 'Editar Técnico' : 'Novo Técnico';
  $('#modal-tecnico').classList.remove('hidden');
};

window.toggleTecnicoActive = async (id, nextActive) => {
  try {
    await api(`/api/technicians/${id}`, { method: 'PATCH', body: JSON.stringify({ active: nextActive }) });
    await loadData();
  } catch (err) {
    alert(err.message);
  }
};

$('#btn-new-tecnico').addEventListener('click', () => openTecnicoModal());

$('#form-tecnico').addEventListener('submit', guardSubmit('form-tecnico', 'button[type="submit"]', async (e) => {
  const id = $('#tecnico-id').value;
  const name = $('#tecnico-name').value.trim();
  const username = $('#tecnico-username').value.trim();
  const password = $('#tecnico-password').value;
  $('#tecnico-error').classList.add('hidden');

  try {
    if (id) {
      const payload = { name, username, active: $('#tecnico-active').checked };
      if (password) payload.password = password;
      await api(`/api/technicians/${id}`, { method: 'PATCH', body: JSON.stringify(payload) });
    } else {
      if (!password) throw new Error('Defina uma senha para o novo técnico');
      await api('/api/technicians', { method: 'POST', body: JSON.stringify({ name, username, password }) });
    }
    $('#modal-tecnico').classList.add('hidden');
    await loadData();
  } catch (err) {
    $('#tecnico-error').textContent = err.message;
    $('#tecnico-error').classList.remove('hidden');
  }
}));

// MATERIAIS
window.openMaterialModal = (id) => {
  const mat = id ? state.materials.find((m) => m.id === id) : null;
  $('#material-error').classList.add('hidden');
  $('#material-id').value = mat ? mat.id : '';
  $('#material-name').value = mat ? mat.name : '';
  $('#material-unit').value = mat ? mat.unit || '' : '';
  $('#material-active').checked = mat ? mat.active !== false : true;
  $('#material-active-wrap').classList.toggle('hidden', !mat);
  $('#modal-material-title').textContent = mat ? 'Editar Material' : 'Novo Material';
  $('#modal-material').classList.remove('hidden');
};

window.toggleMaterialActive = async (id, nextActive) => {
  try {
    await api(`/api/materials/${id}`, { method: 'PATCH', body: JSON.stringify({ active: nextActive }) });
    await loadData();
  } catch (err) {
    alert(err.message);
  }
};

$('#btn-new-material').addEventListener('click', () => openMaterialModal());

$('#form-material').addEventListener('submit', guardSubmit('form-material', 'button[type="submit"]', async (e) => {
  const id = $('#material-id').value;
  const name = $('#material-name').value.trim();
  const unit = $('#material-unit').value.trim();
  $('#material-error').classList.add('hidden');

  try {
    if (id) {
      await api(`/api/materials/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ name, unit, active: $('#material-active').checked })
      });
    } else {
      await api('/api/materials', { method: 'POST', body: JSON.stringify({ name, unit }) });
    }
    $('#modal-material').classList.add('hidden');
    await loadData();
  } catch (err) {
    $('#material-error').textContent = err.message;
    $('#material-error').classList.remove('hidden');
  }
}));

$('#report-search').addEventListener('input', (e) => {
  state.reportSearch = e.target.value;
  renderReport();
});

$('#btn-sync').addEventListener('click', async () => {
  if (formSubmitting.has('sync')) return;
  formSubmitting.add('sync');
  $('#btn-sync').disabled = true;
  try {
    await loadData();
  } finally {
    formSubmitting.delete('sync');
    $('#btn-sync').disabled = false;
  }
});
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
