
const state = {
  token: localStorage.getItem('smoti_token') || '',
  user: JSON.parse(localStorage.getItem('smoti_user') || 'null'),
  assets: [],
  tickets: [],
  techs: [],
  techsAdmin: [],
  onlineTechs: [],
  livePositions: [],
  liveConnected: false,
  liveError: false,
  materials: [],
  filter: 'todos',
  compressedPhoto: '',
  compressedPhotoBefore: ''
};

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));
const editIcon = '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m15 5 4 4M4 20l4.5-1 11-11a2.8 2.8 0 0 0-4-4l-11 11L4 20Z"/></svg>';
const materialQuantityFormat = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 20 });
const activateIcon = '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="m8 12 2.5 2.5L16 9"/></svg>';
const deactivateIcon = '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M8 12h8"/></svg>';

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
    const waitingLabel = btn?.dataset.waitingLabel;
    const originalLabel = waitingLabel ? btn.textContent : '';
    const closeButtons = e.target.closest('.origin-dialog')?.querySelectorAll('[data-close]') || [];
    if (btn) btn.disabled = true;
    if (waitingLabel) {
      btn.textContent = waitingLabel;
      btn.setAttribute('aria-busy', 'true');
    }
    closeButtons.forEach((close) => { close.disabled = true; });
    try {
      await fn(e);
    } finally {
      formSubmitting.delete(formId);
      if (btn) btn.disabled = false;
      if (waitingLabel) {
        btn.textContent = originalLabel;
        btn.removeAttribute('aria-busy');
      }
      closeButtons.forEach((close) => { close.disabled = false; });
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

// Toast estilizado — substitui o alert() nativo do navegador (feio e bloqueante).
window.showToast = (message, type = 'info', timeoutMs = 5000) => {
  const container = $('#toast-container');
  if (!container) return;
  const icons = {
    success: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 6L9 17l-5-5"/></svg>',
    error: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M15 9l-6 6M9 9l6 6"/></svg>',
    warning: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 9v4M12 17h.01"/><path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/></svg>',
    info: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/></svg>'
  };
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  el.innerHTML = `<span class="toast-icon" aria-hidden="true">${icons[type] || icons.info}</span><span class="toast-message">${esc(message)}</span><button type="button" class="toast-close" aria-label="Fechar aviso">&times;</button>`;
  el.querySelector('.toast-close').addEventListener('click', () => el.remove());
  container.appendChild(el);
  if (timeoutMs) setTimeout(() => el.remove(), timeoutMs);
};

let lightboxTrigger;
window.openLightbox = (src) => {
  if (!src) return;
  lightboxTrigger = document.activeElement;
  $('#lightbox-img').src = src;
  $('#lightbox').classList.remove('hidden');
  $('#app-shell').inert = true;
  $('#lightbox .btn-close').focus({ preventScroll: true });
};
window.closeLightbox = (restoreFocus = true) => {
  if ($('#lightbox').classList.contains('hidden')) return;
  $('#lightbox').classList.add('hidden');
  $('#lightbox-img').src = '';
  $('#app-shell').inert = Boolean(originDialog);
  if (restoreFocus) lightboxTrigger?.focus({ preventScroll: true });
  lightboxTrigger = undefined;
};

function isManager() {
  return state.user && (state.user.role === 'chefe' || state.user.role === 'adjunto');
}

function canHandleTickets() {
  return ['tecnico', 'chefe'].includes(state.user?.role);
}

function canCompleteTicket(ticket) {
  return canHandleTickets() && ticket?.status === 'em_andamento'
    && Number(ticket.assigned_to) === Number(state.user.id);
}

function ticketWorker(ticket) {
  return (ticket.status === 'concluido' && ticket.resolved_name) || ticket.assigned_name || 'Não atribuído';
}

function roleLabel(role) {
  if (role === 'chefe') return 'Chefe de Setor';
  if (role === 'adjunto') return 'Secretário Adjunto';
  return 'Técnico';
}

function typeLabel(type) {
  if (type === 'poste') return 'Poste';
  if (type === 'predio_prefeitura') return 'Prédio Pref.';
  if (type === 'sinaleira') return 'Sinaleira';
  return 'Casa Pop.';
}

function statusLabel(status) {
  if (status === 'aberto') return 'Aberto';
  if (status === 'em_andamento') return 'Em Andamento';
  return 'Concluído';
}

const REJECT_REASONS = {
  sem_material: 'Sem material disponível',
  endereco_incorreto: 'Endereço incorreto / não localizado',
  fora_da_area: 'Fora da área de atuação',
  duplicado: 'Chamado duplicado',
  outro: 'Outro motivo'
};
function rejectReasonLabel(type) {
  return REJECT_REASONS[type] || 'Outro motivo';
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
  pill.textContent = online ? 'Online' : 'Sem conexão';
  pill.className = `net-pill ${online ? 'online' : 'offline'}`;

  const queueLen = OfflineSync.countPending();
  const btnSync = $('#btn-sync');
  $('#sync-count').textContent = queueLen;
  btnSync.classList.toggle('hidden', queueLen === 0);
}

async function api(path, options = {}) {
  const token = state.token;
  const res = await fetch(path, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...(options.headers || {})
    }
  });
  if (res.status === 401) {
    if (state.token === token) logout();
    throw new Error('Sessão expirada');
  }
  const data = await res.json();
  if (!res.ok) {
    const error = new Error(data.error || 'Erro na requisição');
    error.status = res.status;
    throw error;
  }
  return data;
}

let dataRefresh;
function loadData() {
  const token = state.token;
  if (!token) return Promise.resolve();
  if (dataRefresh?.token === token) {
    dataRefresh.repeat = true;
    return dataRefresh.promise;
  }
  const refresh = { token, repeat: false };
  dataRefresh = refresh;
  refresh.promise = (async () => {
    do {
      refresh.repeat = false;
      await refreshData(token);
    } while (refresh.repeat && state.token === token);
  })().finally(() => { if (dataRefresh === refresh) dataRefresh = undefined; });
  return refresh.promise;
}

async function refreshData(token) {
  const cached = OfflineSync.getCache();
  state.assets = cached.assets;
  state.tickets = cached.tickets;
  state.techs = cached.techs;
  state.materials = OfflineSync.getMaterials();

  if (navigator.onLine && state.token) {
    try {
      const sync = await OfflineSync.flush(token);
      if (state.token !== token) return;
      if (sync.ticketConflicts?.length) showToast('Houve conflito em chamados da fila. Confira a lista atualizada.', 'warning');
      const [assets, tickets, techs, materials] = await Promise.all([
        api('/api/assets'),
        api('/api/tickets'),
        api('/api/technicians'),
        api('/api/materials')
      ]);
      if (state.token !== token) return;
      state.assets = assets;
      state.tickets = tickets;
      state.techs = techs;
      state.materials = materials;
      OfflineSync.saveCache(assets, tickets, techs);
      OfflineSync.saveMaterials(materials);

      if (isManager()) {
        try {
          const technicians = await api('/api/technicians/all');
          if (state.token !== token) return;
          state.techsAdmin = technicians;
        } catch {
          state.techsAdmin = [];
        }
      }
    } catch {
      // Fallback to cache silently when offline/unreachable
    }
  }
  if (state.token !== token) return;
  renderAll();
  updateTracking();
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

function renderLiveMap() {
  if (!$('#tab-mapa').classList.contains('active') || document.hidden) return;
  const connection = state.liveConnected ? 'live' : !navigator.onLine ? 'offline' : state.liveError ? 'retrying' : 'connecting';
  const showTechnicians = mapShowsStatus('em_andamento');
  $('#map-gps-legend').classList.toggle('hidden', !showTechnicians);
  LiveMap.renderTeam({
    connection, online: state.onlineTechs, positions: showTechnicians ? state.livePositions : [], tickets: state.tickets
  });
}

let mapTicketKey;
let mapTicketGroup = [];
let ticketPoint;
let reworkByTicket = new Map();
let mapRoadQuery = '';
const mapRoadViews = new Set(['roads', 'counted', 'survey']);
const mapAssetViews = new Set(['overview', 'assets', 'buildings', ...mapRoadViews]);

function normalizeRoadQuery(value) {
  return foldSearchText(value || '').replace(/\b([a-z]{2})[\s-]*(\d{2,3})\b/g, '$1$2')
    .replace(/[^a-z0-9]+/g, ' ').trim();
}

function assetMatchesQuery(asset, terms) {
  const text = [asset.code, asset.name, asset.address, asset.neighborhood,
    asset.type === 'predio_prefeitura' ? asset.notes : ''].join(' ');
  const searchable = normalizeRoadQuery(text);
  return terms.every((term) => searchable.includes(term));
}

function renderMapAssets() {
  const view = $('#map-view').value;
  const showAssets = mapAssetViews.has(view);
  const roadsOnly = mapRoadViews.has(view);
  const buildingsOnly = view === 'buildings';
  const query = normalizeRoadQuery(mapRoadQuery);
  const terms = query.split(' ');
  const assets = showAssets ? LiveMap.groupAssets(state.assets) : [];
  const rows = assets.filter(({ asset }) => {
    if (buildingsOnly) return asset.type === 'predio_prefeitura' && assetMatchesQuery(asset, terms);
    if (!roadsOnly) return true;
    if (asset.type !== 'poste') return false;
    const reference = LiveMap.isStreetReference(asset);
    if ((view === 'counted' && reference) || (view === 'survey' && !reference)) return false;
    return assetMatchesQuery(asset, terms);
  });
  const mapped = rows.filter(({ asset }) => LiveMap.validPoint(asset.lat, asset.lng));
  $('#map-query-label').textContent = buildingsOnly ? 'Prédio, endereço ou bairro' : 'Rua, estrada ou localidade';
  $('#map-road-query').placeholder = buildingsOnly ? 'Ex.: Secretaria de Educação' : 'Ex.: BR-377';
  $('#map-road-results').classList.toggle('hidden', !roadsOnly && !buildingsOnly);
  const google = $('#map-road-google');
  google.href = LiveMap.googleSearch(mapRoadQuery ? `${mapRoadQuery}, Quaraí, RS` : 'Quaraí, RS');
  google.classList.toggle('hidden', !mapRoadQuery || (buildingsOnly && mapped.length > 0));
  $('#map-road-add').classList.toggle('hidden', !isManager() || !query || rows.length > 0 || view !== 'roads');
  if (roadsOnly || buildingsOnly) {
    const subject = buildingsOnly ? ['prédio', 'prédios'] : ['via', 'vias'];
    const total = `${mapped.length} ${subject[mapped.length === 1 ? 0 : 1]} no mapa`;
    const missing = rows.length - mapped.length;
    const status = $('#map-road-status');
    const message = rows.length
      ? [total, missing ? `${missing} sem coordenadas${buildingsOnly ? '. Consulte em Mapeamento.' : ''}` : ''].filter(Boolean).join(' · ')
      : buildingsOnly ? 'Nenhum prédio encontrado com este filtro.' : 'Nenhuma via encontrada com este filtro.';
    if (status.textContent !== message) status.textContent = message;
  }
  $$('[data-map-asset-legend]').forEach((label) => {
    const category = label.dataset.mapAssetLegend;
    const visible = showAssets && (view !== 'buildings' || category === 'other') &&
      (!roadsOnly || (category !== 'other' && (view === 'roads' || category === view)));
    label.classList.toggle('hidden', !visible);
  });
  LiveMap.renderAssets(state.assets, mapped);
  return mapped;
}

function reworkAddress(ticket) {
  const value = foldSearchText(ticket.address || '');
  if (!/(?:[,–—-]\s*|n[º°o.]?\s*)\d+\b/i.test(value)) return '';
  return value.replace(/\b(?:bairro|n[º°o.]?)\s+/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
}

function indexRework(tickets) {
  const completed = tickets.filter((ticket) => ticket.id && ticket.status === 'concluido' && ticket.completed_at);
  const byAddress = new Map();
  const byCell = new Map();
  const nearbyMeters = 20;
  const longitudeScale = Math.cos(LiveMap.center[0] * Math.PI / 180) * 111_320;
  const offset = (ticket) => LiveMap.validPoint(ticket.lat, ticket.lng)
    ? [ticket.lng * longitudeScale, ticket.lat * 111_320] : null;
  const cell = (point) => point.map((value) => Math.floor(value / nearbyMeters));
  for (const ticket of completed) {
    const address = reworkAddress(ticket);
    const point = offset(ticket);
    if (address) byAddress.set(address, [...(byAddress.get(address) || []), ticket]);
    if (point && ticket.repair_verified_at) {
      const key = cell(point).join(',');
      byCell.set(key, [...(byCell.get(key) || []), ticket]);
    }
  }
  const matches = new Map();
  for (const ticket of tickets) {
    const key = String(ticket.id || ticket.client_id);
    const cutoff = Date.parse(ticket.completed_at || ticket.started_at || ticket.created_at);
    const point = offset(ticket);
    const candidates = new Set(byAddress.get(reworkAddress(ticket)) || []);
    if (point) {
      const [x, y] = cell(point);
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          for (const prior of byCell.get(`${x + dx},${y + dy}`) || []) {
            const previous = offset(prior);
            if (Math.hypot(point[0] - previous[0], point[1] - previous[1]) <= nearbyMeters) candidates.add(prior);
          }
        }
      }
    }
    const history = [...candidates].filter((prior) => prior.id !== ticket.id && Date.parse(prior.completed_at) < cutoff)
      .sort((a, b) => Date.parse(b.completed_at) - Date.parse(a.completed_at));
    if (history.length) matches.set(key, history);
  }
  return matches;
}

function reworkLabel(ticket) {
  const history = reworkByTicket.get(String(ticket.id || ticket.client_id));
  if (!history) return '';
  return `Retrabalho · ${history.length === 1 ? '1 atendimento anterior' : `${history.length} atendimentos anteriores`} · ${history.slice(0, 3).map((row) => `#${row.id}`).join(', ')}`;
}

function ticketMatchesFilter(ticket, filter) {
  return !filter || filter === 'todos' || (filter === 'rework' ? Boolean(reworkLabel(ticket)) : filter === ticket.status);
}

function mapShowsStatus(status, view = $('#map-view').value) {
  return view === 'all' || view === status
    || ((view === 'active' || view === 'overview') && (status === 'aberto' || status === 'em_andamento'));
}

function renderMapTickets() {
  const view = $('#map-view').value;
  const reworkOnly = view === 'rework';
  $('#map').classList.toggle('map-assets-only', mapRoadViews.has(view) || view === 'assets');
  const visible = state.tickets.filter((item) => reworkOnly ? ticketMatchesFilter(item, 'rework') : mapShowsStatus(item.status, view));
  const ticket = visible.find((item) => String(item.id || item.client_id) === mapTicketKey);
  if (!ticket) mapTicketKey = undefined;
  $('#map-ticket').classList.toggle('hidden', !ticket);
  const related = visible.filter((item) => mapTicketGroup.includes(String(item.id || item.client_id)));
  const group = $('#map-ticket-group');
  group.classList.toggle('hidden', related.length < 2 || !ticket);
  group.innerHTML = related.length > 1 ? related.map((item) => {
    const key = String(item.id || item.client_id);
    return `<button type="button" class="btn btn-ghost btn-sm" data-map-ticket-key="${esc(key)}" aria-pressed="${key === mapTicketKey}">${esc(item.title)} · ${statusLabel(item.status)}</button>`;
  }).join('') : '';
  $$('[data-ticket-legend]').forEach((label) => {
    label.classList.toggle('hidden', reworkOnly ? !visible.some((item) => item.status === label.dataset.ticketLegend) : !mapShowsStatus(label.dataset.ticketLegend, view));
  });
  if (ticket) {
    const asset = state.assets.find((item) => (ticket.asset_id && String(item.id) === String(ticket.asset_id))
      || (ticket.asset_client_id && item.client_id === ticket.asset_client_id));
    $('#map-ticket-title').textContent = ticket.title;
    $('#map-ticket-address').textContent = ticket.address || ticket.asset_address || asset?.address || 'Endereço não informado';
    $('#map-ticket-status').className = `badge badge-${ticket.status}`;
    $('#map-ticket-status').textContent = statusLabel(ticket.status);
    $('#map-ticket-rework').textContent = reworkLabel(ticket);
    $('#map-ticket-rework').classList.toggle('hidden', !reworkLabel(ticket));
  }
  LiveMap.renderTickets(visible, state.assets, (keys) => {
    mapTicketGroup = keys;
    if (!keys.includes(mapTicketKey)) mapTicketKey = keys[0];
    renderMapTickets();
    $('#map-ticket-title').focus({ preventScroll: true });
    $('#map-ticket').scrollIntoView({ block: 'nearest' });
  }, mapTicketKey);
}

function ticketMaterialRows(ticket) {
  let remaining = String(ticket.materials_used || '').trim();
  let detail = ticket.materials_detail;
  try {
    if (typeof detail === 'string') detail = JSON.parse(detail);
  } catch {
    detail = null;
  }
  const rows = Array.isArray(detail) ? detail.filter((material) => material?.name).map(({ name, qty }) => {
    const prefix = `${name} (`;
    const end = remaining.startsWith(prefix) ? remaining.indexOf(')', prefix.length) : -1;
    const saved = end < 0 ? '' : remaining.slice(prefix.length, end);
    if (end >= 0) remaining = remaining.slice(end + 1).replace(/^,\s*/, '').trim();
    const unit = saved.match(/^\d+(?:[.,]\d+)?\s+(.+)$/)?.[1] || '';
    const validQuantity = qty != null && qty !== '' && Number.isFinite(Number(qty));
    const amount = validQuantity ? `${materialQuantityFormat.format(Number(qty))}${unit ? ` ${unit}` : ''}` : saved;
    return { name, amount };
  }) : [];
  if (!remaining) return rows;

  const structuredNames = new Set(rows.map(({ name }) => name));
  const legacy = remaining.split(/(?:,\s+|;\s*|\r?\n)(?![^()]*\))/).map((label) => label.trim()).filter(Boolean).map((label) => {
    const match = label.match(/^(.+?)\s*\((\d+(?:[.,]\d+)?)(?:\s+([^()]+))?\)$/);
    if (!match) return { name: label };
    const [, name, quantity, unit] = match;
    return { name, amount: `${materialQuantityFormat.format(Number(quantity.replace(',', '.')))}${unit ? ` ${unit}` : ''}` };
  });
  return rows.concat(legacy.filter(({ name }) => !structuredNames.has(name)));
}

function isBuildingTicket(ticket) {
  if (!ticket) return false;
  if (ticket.asset_type === 'predio_prefeitura') return true;
  if (!ticket.asset_id) return false;
  return state.assets.some((asset) => String(asset.id) === String(ticket.asset_id) && asset.type === 'predio_prefeitura');
}

function isSignalTicket(ticket) {
  if (!ticket) return false;
  if (ticket.asset_type === 'sinaleira') return true;
  if (!ticket.asset_id) return false;
  return state.assets.some((asset) => String(asset.id) === String(ticket.asset_id) && asset.type === 'sinaleira');
}

function renderSignalTickets() {
  const filter = state.signalFilter || 'todos';
  const filtered = state.tickets.filter((t) => isSignalTicket(t) && ticketMatchesFilter(t, filter));
  renderTicketList($('#signal-tickets-list'), filtered, 'Nenhum chamado de sinaleira encontrado.');

  const signalsContainer = $('#signals-assets-list');
  if (!signalsContainer) return;
  const signals = state.assets.filter((a) => a.type === 'sinaleira');
  if (!signals.length) {
    signalsContainer.innerHTML = '<p class="card-meta">Nenhuma sinaleira mapeada ainda. Cadastre em Mapeamento.</p>';
    return;
  }
  signalsContainer.innerHTML = signals.map((a) => {
    const coordinates = LiveMap.validPoint(a.lat, a.lng);
    return `
      <article class="card">
        <div class="card-top">
          <div>
            <h3 class="card-title">${esc(a.name || a.code || 'Sinaleira')}</h3>
            ${a.address || a.neighborhood ? `<p class="card-meta">${esc([a.address, a.neighborhood].filter(Boolean).join(' · '))}</p>` : ''}
          </div>
          <span class="badge badge-${esc(a.status || 'ativo')}">${statusLabel(a.status || 'ativo')}</span>
        </div>
        ${coordinates ? `<p class="card-meta">GPS ${Number(a.lat).toFixed(5)}, ${Number(a.lng).toFixed(5)}</p>` : '<p class="card-meta">Coordenadas a confirmar.</p>'}
      </article>
    `;
  }).join('');
}

function renderTickets() {
  const filtered = state.tickets.filter((t) => ticketMatchesFilter(t, state.filter));
  renderTicketList($('#tickets-list'), filtered, 'Nenhum chamado encontrado.');
}

function renderBuildingTickets() {
  const filter = state.buildingFilter || 'todos';
  const filtered = state.tickets.filter((t) => isBuildingTicket(t) && ticketMatchesFilter(t, filter));
  renderTicketList($('#building-tickets-list'), filtered, 'Nenhum chamado em prédio da prefeitura encontrado.');
}

function renderTicketList(container, filtered, emptyMessage) {
  if (!container) return;
  const pending = OfflineSync.pendingTicketKeys();
  const activeSummary = container.contains(document.activeElement) ? document.activeElement.closest('summary') : null;
  const focusedDisclosure = activeSummary?.parentElement.dataset.ticketDisclosure;
  const expanded = new Set(Array.from(container.querySelectorAll('details[open]'), (detail) => detail.dataset.ticketDisclosure));

  if (!filtered.length) {
    container.innerHTML = `<p class="card-meta">${emptyMessage}</p>`;
    return;
  }

  container.innerHTML = filtered
    .map((t) => {
      const canStart = canHandleTickets() && t.status === 'aberto';
      const canFinish = canCompleteTicket(t);
      const canReject = t.id && t.status !== 'concluido' && (isManager() || canStart || canFinish);
      const key = t.id || t.client_id;
      const awaitingSync = pending.has(String(t.id)) || pending.has(String(t.client_id));
      const detailsKey = `details-${key}`;
      const materialsKey = `materials-${key}`;
      const materials = ticketMaterialRows(t);
      const address = t.address || t.asset_address;
      const location = t.asset_name || t.asset_code || 'Local não vinculado';
      const reporter = t.reported_by_type === 'secretario' ? 'Secretário/Prefeitura' : 'População';
      const priority = { alta: 'Alta', media: 'Média', baixa: 'Baixa', normal: 'Normal', urgente: 'Urgente' }[t.priority] || t.priority;
      return `
        <article id="ticket-${esc(key)}" class="card ticket-card" data-status="${esc(t.status)}">
          <h3 class="card-title" tabindex="-1">${esc(t.title)}</h3>
          <p class="ticket-location">${esc(address || location)}</p>
          <div class="ticket-card-top">
            ${t.id ? `<span class="ticket-number">${esc(ticketNumberLabel(t))}</span>` : ''}
            <span class="badge badge-${esc(t.status)}">${statusLabel(t.status)}</span>
          </div>
          ${awaitingSync ? '<p class="ticket-sync-state"><strong>Salvo neste aparelho</strong> · Aguardando envio</p>' : ''}
          ${reworkLabel(t) ? `<p class="ticket-rework-note">${esc(reworkLabel(t))}</p>` : ''}
          ${priority ? `<p class="ticket-priority" data-priority="${esc(t.priority)}">Prioridade <strong>${esc(priority)}</strong></p>` : ''}
          <div class="ticket-links">
            <details data-ticket-disclosure="${esc(detailsKey)}"${expanded.has(detailsKey) ? ' open' : ''}>
              <summary>Detalhes do chamado</summary>
              <div class="ticket-disclosure-body">
                ${address && location !== address ? `<p><strong>Local</strong> ${esc(location)}${t.asset_name && t.asset_code ? ` · ${esc(t.asset_code)}` : ''}</p>` : ''}
                ${t.description ? `<p>${esc(t.description)}</p>` : ''}
                <p><strong>${t.status === 'concluido' ? 'Conserto por' : 'Responsável'}</strong> ${esc(ticketWorker(t))}</p>
                <p><strong>Solicitante</strong> ${reporter}${t.reported_by_name ? ` · ${esc(t.reported_by_name)}` : ''}</p>
                ${t.resolution_notes ? `<p><strong>Resolução</strong> ${esc(t.resolution_notes)}</p>` : ''}
                ${t.rejected_reason || t.rejected_type ? `<p class="ticket-rejection"><strong>Recusado antes</strong> ${esc(rejectReasonLabel(t.rejected_type))}${t.rejected_reason ? ` · ${esc(t.rejected_reason)}` : ''}</p>` : ''}
                ${[
                  [t.photo_before, 'Foto da abertura'], [t.photo_after, 'Foto do conserto']
                ].filter(([src]) => src).map(([src, label]) => `<button type="button" class="btn btn-ghost ticket-photo" aria-label="Ampliar ${label.toLowerCase()}" onclick="openLightbox(this.querySelector('img').src)"><img src="${esc(src)}" alt="" loading="lazy" /><span>${label}</span></button>`).join('')}
              </div>
            </details>
            ${materials.length ? `<details data-ticket-disclosure="${esc(materialsKey)}"${expanded.has(materialsKey) ? ' open' : ''}>
              <summary>Materiais usados <span class="ticket-material-count">${materials.length}</span></summary>
              <ul class="ticket-disclosure-body ticket-material-list">
                ${materials.map(({ name, amount }) => `<li><span>${esc(name)}</span>${amount ? `<strong>${esc(amount)}</strong>` : ''}</li>`).join('')}
              </ul>
            </details>` : ''}
          </div>
          ${canStart || canFinish || canReject ? `<div class="card-actions ticket-actions">
            ${canStart ? `<button type="button" class="btn btn-primary btn-sm" data-ticket-cid="${esc(t.client_id)}" onclick="startTicket(${t.id || 'null'}, this.dataset.ticketCid)">Iniciar atendimento</button>` : ''}
            ${canFinish ? `<button type="button" class="btn btn-positive btn-sm" data-dialog-origin="concluir-${esc(key)}" data-ticket-cid="${esc(t.client_id)}" onclick="openResolveModal(${t.id || 'null'}, this.dataset.ticketCid, this)">Concluir + Foto</button>` : ''}
            ${canReject ? `<button type="button" class="btn btn-danger btn-sm" data-dialog-origin="recusar-${t.id}" onclick="openRejectModal(${t.id}, this)">Recusar</button>` : ''}
          </div>` : ''}
        </article>
      `;
    })
    .join('');
  if (focusedDisclosure) {
    container.querySelector(`[data-ticket-disclosure="${CSS.escape(focusedDisclosure)}"] summary`)?.focus({ preventScroll: true });
  }
}

function matchesText(query, ...values) {
  return !query || values.some((value) => foldSearchText(String(value ?? '')).includes(query));
}

function renderAssets() {
  const query = normalizeRoadQuery($('#asset-search').value);
  const terms = query.split(' ');
  const type = $('#asset-type-filter').value;
  const status = $('#asset-status-filter').value;
  const labels = { ativo: 'Ativo', defeito: 'Com defeito', manutencao: 'Em manutenção' };
  const grouped = LiveMap.groupAssets(state.assets).map(({ asset }) => asset);
  const rows = grouped.filter((a) => {
    if (type && type !== (LiveMap.isStreetReference(a) ? 'street-reference' : a.type)) return false;
    if (status && a.status !== status) return false;
    return !query || assetMatchesQuery(a, terms);
  });
  $('#asset-count').textContent = `${rows.length} de ${grouped.length} registros`;
  $('#asset-filters-reset').classList.toggle('hidden', !(query || type || status));
  $('#assets-list').innerHTML = rows.map((a) => {
    const reference = LiveMap.isStreetReference(a);
    const typeText = reference ? 'Rua de referência' : a.type === 'poste' ? 'Rua de iluminação' : typeLabel(a.type);
    const coordinates = LiveMap.validPoint(a.lat, a.lng);
    const building = a.type === 'predio_prefeitura';
    const source = typeof a.source_url === 'string' && a.source_url.startsWith('https://') ? a.source_url : '';
    const addressSearch = building && a.address ? LiveMap.googleSearch(`${a.name}, ${a.address}, Quaraí, RS`) : '';
    return `<article class="card workspace-card">
      <div class="workspace-card-status"><span class="badge badge-type">${typeText}</span><span class="status-pill ${reference || a.status === 'defeito' ? 'workspace-alert' : a.status === 'manutencao' ? 'badge-em_andamento' : 'status-active'}">${reference ? 'A conferir' : esc(labels[a.status] || a.status || 'Sem situação')}</span></div>
      <h3 class="card-title">${esc(a.name || a.code || 'Ponto sem nome')}</h3>
      ${a.type === 'poste' && !reference ? `<p class="workspace-meta">${esc(a.pole_count)} postes na rua</p>` : ''}
      <p class="workspace-meta">${esc([a.code, a.address !== a.name && a.address, a.neighborhood].filter(Boolean).join(' · ') || 'Sem endereço')}</p>
      ${coordinates || a.notes || source || building ? `<details class="workspace-details"><summary>Dados do ponto</summary>
        ${coordinates ? `<p>GPS ${Number(a.lat).toFixed(5)}, ${Number(a.lng).toFixed(5)}</p>` : building ? '<p>Coordenadas a confirmar.</p>' : ''}
        ${a.notes ? `<p>${esc(a.notes)}</p>` : ''}
        ${source ? `<p><a class="btn btn-ghost btn-sm" href="${esc(source)}" target="_blank" rel="noopener noreferrer">Fonte do cadastro</a></p>` : ''}</details>` : ''}
      ${a.id ? `<div class="card-actions">
        ${coordinates ? `<button type="button" class="btn btn-ghost btn-sm" onclick="locateMappedAsset(${a.id})">Ver no mapa</button>` : ''}
        ${!coordinates && addressSearch ? `<a class="btn btn-ghost btn-sm" href="${esc(addressSearch)}" target="_blank" rel="noopener noreferrer">Buscar no Google Maps</a>` : ''}
        ${isManager() ? `<button type="button" class="btn btn-sm btn-edit" data-dialog-origin="asset-${a.id}" onclick="openAssetEdit(${a.id}, this)">${editIcon} Editar</button>` : ''}
      </div>` : ''}
    </article>`;
  }).join('') || `<p class="catalog-empty">${state.assets.length ? 'Nenhum ponto corresponde aos filtros.' : 'Nenhum ponto mapeado.'}</p>`;
}

function renderStreetsDatalist() {
  const dl = $('#streets-datalist');
  if (!dl) return;
  const unique = Array.from(new Set(state.assets.map((a) => a.address || a.name).filter(Boolean))).sort();
  dl.innerHTML = unique.map((s) => `<option value="${esc(s)}"></option>`).join('');
}

function renderTecnicos() {
  const query = foldSearchText($('#team-search').value.trim());
  const filter = $('#team-status-filter').value;
  const online = new Set(state.onlineTechs.map((t) => Number(t.id)));
  const tickets = state.tickets.filter((t) => t.status === 'em_andamento');
  const rows = state.techsAdmin.filter((t) => {
    const presence = t.active === false ? 'inactive' : !state.liveConnected ? '' : online.has(Number(t.id)) ? 'online' : 'offline';
    return (!filter || filter === presence) && matchesText(query, t.name, t.username);
  });
  $('#team-count').textContent = `${rows.length} de ${state.techsAdmin.length} técnicos${state.liveConnected ? ` · ${online.size} online` : ' · presença indisponível'}`;
  $('#team-filters-reset').classList.toggle('hidden', !(query || filter));
  $('#tecnicos-list').innerHTML = rows.map((t) => {
    const active = t.active !== false;
    const connected = active && online.has(Number(t.id));
    const assigned = tickets.filter((ticket) => Number(ticket.assigned_to) === Number(t.id)).length;
    const presence = !active ? 'Conta inativa' : !state.liveConnected ? 'Presença indisponível' : connected ? 'Online' : 'Offline';
    return `<article class="card workspace-card">
        <div class="card-top">
          <div>
            <h3 class="card-title">${esc(t.name)}</h3>
            <p class="workspace-meta">${esc(t.username)}</p>
          </div>
          <span class="status-pill ${connected ? 'status-active' : 'status-inactive'}">${presence}</span>
        </div>
        <p class="workspace-meta">${assigned === 1 ? '1 atendimento em andamento' : `${assigned} atendimentos em andamento`}</p>
        <div class="card-actions">
          <button type="button" class="btn btn-sm btn-edit" data-dialog-origin="tecnico-${t.id}" onclick="openTecnicoModal(${t.id}, this)">${editIcon} Editar</button>
          ${statusButton('technicians', t)}
        </div>
      </article>`;
  }).join('') || `<p class="catalog-empty">${state.techsAdmin.length ? 'Nenhum técnico corresponde aos filtros.' : 'Nenhum técnico cadastrado.'}</p>`;
}

function foldSearchText(text) {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('pt-BR');
}

function catalogStockState(quantity) {
  if (quantity === null || quantity === undefined) return 'untracked';
  return Number(quantity) <= 0 ? 'out' : 'available';
}

function renderMateriais() {
  const query = foldSearchText($('#catalog-search').value.trim());
  const categoryFilter = $('#catalog-category')?.value || '';
  const status = $('#catalog-status').value;
  const stock = $('#catalog-stock').value;
  const materials = state.materials.map((item) => ({
    item,
    category: item.category || 'iluminacao',
    active: item.active !== false,
    availability: catalogStockState(item.stock_quantity)
  }));
  const filtered = materials.filter(({ item, category, active, availability }) => (
    (!categoryFilter || category === categoryFilter) &&
    (!status || active === (status === 'active')) &&
    (!stock || stock === availability) &&
    (!query || foldSearchText(`${item.name} ${item.unit || ''}`).includes(query))
  ));

  $('#catalog-total').textContent = materials.length;
  $('#catalog-active').textContent = materials.filter(({ active }) => active).length;
  $('#catalog-out').textContent = materials.filter(({ availability }) => availability === 'out').length;
  const count = filtered.length;
  $('#catalog-count').textContent = `${count} ${count === 1 ? 'material exibido' : 'materiais exibidos'}`;
  $('#catalog-reset').classList.toggle('hidden', !(query || categoryFilter || status || stock));
  const empty = $('#catalog-empty');
  empty.classList.toggle('hidden', count > 0);
  empty.textContent = materials.length
    ? 'Nenhum material corresponde à busca e aos filtros.'
    : 'Nenhum material cadastrado. Use “Novo material” para adicionar o primeiro item.';

  const categories = [
    { key: 'iluminacao', label: 'Iluminação Pública' },
    { key: 'eletricista', label: 'Serviços de Eletricista (Prédios)' },
    { key: 'sinaleira', label: 'Sinaleiras' }
  ];

  const renderCard = ({ item: m, active, availability }) => {
    const quantity = Number(m.stock_quantity);
    const stockLabel = quantity < 0 ? 'Estoque negativo' : 'Sem estoque';
    const stockDisplay = availability === 'untracked'
      ? '<span class="catalog-stock-label">Estoque sem controle</span>'
      : `<span class="catalog-stock-label">${availability === 'out' ? stockLabel : 'Estoque disponível'}</span>
         <strong>${materialQuantityFormat.format(quantity)}${m.unit ? ` <small>${esc(m.unit)}</small>` : ''}</strong>`;
    return `
      <article class="card catalog-card">
        <div class="card-top">
          <div>
            <h3 class="card-title">${esc(m.name)}</h3>
            ${availability === 'untracked' && m.unit ? `<p class="card-meta">Unidade: ${esc(m.unit)}</p>` : ''}
          </div>
          <span class="status-pill ${active ? 'status-active' : 'status-inactive'}">${active ? 'Ativo' : 'Inativo'}</span>
        </div>
        <div class="catalog-stock" data-availability="${availability}">${stockDisplay}</div>
        <div class="card-actions">
          <button type="button" class="btn btn-sm btn-edit" data-dialog-origin="material-${m.id}" aria-label="Editar ${esc(m.name)}" onclick="openMaterialModal(${m.id}, this)">${editIcon} Editar</button>
          ${statusButton('materials', m)}
        </div>
      </article>`;
  };

  $('#materiais-list').innerHTML = categories
    .map(({ key, label }) => {
      const items = filtered.filter((entry) => entry.category === key);
      if (!items.length) return '';
      return `<div class="catalog-group" style="grid-column: 1 / -1;"><h3 class="card-title" style="margin: 12px 0 8px;">${label}</h3><div class="cards-grid">${items.map(renderCard).join('')}</div></div>`;
    })
    .join('');
}

function statusButton(resource, item) {
  const active = item.active !== false;
  const label = active ? 'Desativar' : 'Reativar';
  return `<button type="button" class="btn btn-sm ${active ? 'btn-danger' : 'btn-positive'}"
    data-dialog-origin="status-${resource}-${item.id}" aria-label="${label} ${esc(item.name)}"
    onclick="openStatusDialog('${resource}', ${item.id}, this)">
    ${active ? deactivateIcon : activateIcon} ${label}
  </button>`;
}

function renderReport() {
  const list = $('#report-list');
  const expanded = new Set(Array.from(list.querySelectorAll('details[open]'), (details) => details.dataset.reportRecord));
  const query = foldSearchText($('#report-search').value.trim()).replace(/^#(?=\d)/, '');
  const status = $('#report-status-filter').value;
  const days = Number($('#report-period-filter').value);
  const cutoff = Date.now() - days * 86_400_000;
  const formatDate = (value) => value && Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—';
  const rows = state.tickets.filter((t) => ticketMatchesFilter(t, status) && (!days || Date.parse(t.created_at) >= cutoff) &&
    matchesText(query, t.id, t.title, t.assigned_name, t.resolved_name, t.asset_name, t.asset_code, t.address, t.asset_address, t.materials_used, t.reported_by_name));
  const completed = rows.filter((t) => t.status === 'concluido').length;
  $('#report-count').textContent = `${rows.length} de ${state.tickets.length} chamados · ${completed} ${completed === 1 ? 'concluído' : 'concluídos'}`;
  $('#report-filters-reset').classList.toggle('hidden', !(query || status || days));
  list.innerHTML = rows.map((t) => {
    const materials = ticketMaterialRows(t);
    const key = String(t.id || t.client_id);
    const reporter = t.reported_by_type === 'secretario' ? 'Secretário / Prefeitura' : 'População';
    return `<article class="card report-record" data-status="${esc(t.status)}">
      <div class="report-identity">
        <div class="workspace-card-status"><span class="ticket-number">${esc(ticketNumberLabel(t))}</span><span class="badge badge-${esc(t.status)}">${statusLabel(t.status)}</span></div>
        <h3 class="card-title">${esc(t.title)}</h3>
        <p class="workspace-meta">${esc(t.address || t.asset_address || t.asset_name || 'Sem endereço')}</p>
        ${reworkLabel(t) ? `<p class="ticket-rework-note">${esc(reworkLabel(t))}</p>` : ''}
      </div>
      ${t.id ? `<div class="report-actions"><button type="button" class="btn btn-sm btn-edit" data-dialog-origin="chamado-${t.id}" aria-label="Editar chamado #${t.id}" onclick="openReportEditModal(${t.id}, this)">${editIcon} Editar</button></div>` : ''}
      <details class="workspace-details report-details" data-report-record="${esc(key)}"${expanded.has(key) ? ' open' : ''}>
        <summary>Dados e materiais${materials.length ? ` <span class="ticket-material-count">${materials.length}</span>` : ''}</summary>
        <dl class="report-overview"><div><dt>${t.status === 'concluido' ? 'Conserto por' : 'Responsável'}</dt><dd>${esc(ticketWorker(t))}</dd></div><div><dt>Criado em</dt><dd>${formatDate(t.created_at)}</dd></div><div><dt>Resolvido em</dt><dd>${formatDate(t.completed_at)}</dd></div></dl>
        <p><strong>Solicitado por</strong> ${reporter}${t.reported_by_name ? ` · ${esc(t.reported_by_name)}` : ''}</p>
        ${t.asset_name || t.asset_code ? `<p><strong>Ponto mapeado</strong> ${esc([t.asset_code, t.asset_name].filter(Boolean).join(' · '))}</p>` : ''}
        ${t.last_edited_name ? `<p><strong>Última edição</strong> ${esc(t.last_edited_name)} · ${formatDate(t.last_edited_at)}</p>` : ''}
        ${materials.length ? `<ul class="ticket-disclosure-body ticket-material-list">${materials.map(({ name, amount }) => `<li><span>${esc(name)}</span>${amount ? `<strong>${esc(amount)}</strong>` : ''}</li>`).join('')}</ul>` : '<p>Sem materiais registrados.</p>'}
        ${[[t.photo_before, 'Foto da abertura'], [t.photo_after, 'Foto da resolução']].filter(([src]) => src).map(([src, label]) =>
          `<button type="button" class="btn btn-ghost ticket-photo" aria-label="Ampliar ${label.toLowerCase()}" onclick="openLightbox(this.querySelector('img').src)"><img src="${esc(src)}" alt="" loading="lazy" /><span>${label}</span></button>`).join('')}
      </details>
    </article>`;
  }).join('') || '<p class="catalog-empty">Nenhum chamado corresponde aos filtros.</p>';
}

function renderAll() {
  const focusedOrigin = document.activeElement?.dataset.dialogOrigin;
  updateNetworkUI();
  reworkByTicket = indexRework(state.tickets);
  renderKPIs();
  if ($('#tab-mapa').classList.contains('active')) {
    renderMapAssets();
    renderMapTickets();
  }
  renderLiveMap();
  renderStreetsDatalist();
  renderActivePanel();
  if (focusedOrigin) (findDialogOrigin(focusedOrigin) || $('.tab.active'))?.focus({ preventScroll: true });
}

const panelRenderers = { chamados: renderTickets, predios: renderBuildingTickets, sinaleiras: renderSignalTickets, ativos: renderAssets, expansao: renderExpansion, relatorio: renderReport, equipe: renderTecnicos, materiais: renderMateriais };
function renderActivePanel() {
  panelRenderers[$('.tab.active').dataset.tab]?.();
}

const expansionBaseline = 800;
const streetsToSurvey = ['Rua Francisco Suertegaray', 'Rua Sião'];
let expansion = OfflineSync.getExpansion();
let expansionLoading = false;
let expansionMessage = '';

function expansionStage(entry) {
  if (!entry.planned) return 'survey';
  return entry.converted === entry.planned ? 'done' : 'work';
}

function streetMapUrl(street, neighborhood) {
  const address = [street, neighborhood, 'Quaraí, RS'].filter(Boolean).join(', ');
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;
}

function renderExpansion() {
  const converted = expansion.reduce((total, entry) => total + entry.converted, 0);
  $('#expansion-done').textContent = converted.toLocaleString('pt-BR');
  $('#expansion-remaining').textContent = Math.max(0, expansionBaseline - converted).toLocaleString('pt-BR');
  const query = foldSearchText($('#expansion-search').value.trim());
  const stage = $('#expansion-filter').value;
  const rows = expansion.filter((entry) => (!stage || expansionStage(entry) === stage) && matchesText(query, entry.street, entry.neighborhood));
  $('#expansion-status').textContent = expansionMessage || (expansionLoading ? 'Carregando ruas…' : '');
  const stages = { survey: 'A vistoriar', work: 'A converter', done: 'Concluída' };
  $('#expansion-list').innerHTML = rows.map((entry) => `
    <article class="card workspace-card">
      <div class="workspace-card-status"><span class="status-pill ${expansionStage(entry) === 'done' ? 'status-active' : 'badge-em_andamento'}">${stages[expansionStage(entry)]}</span></div>
      <h3 class="card-title">${esc(entry.street)}</h3>
      ${entry.neighborhood ? `<p class="workspace-meta">${esc(entry.neighborhood)}</p>` : ''}
      ${entry.planned ? `<p class="workspace-meta"><strong>${entry.converted}</strong> de <strong>${entry.planned}</strong> pontos convertidos</p>` : ''}
      <div class="card-actions">
        <a class="btn btn-ghost btn-sm" href="${esc(streetMapUrl(entry.street, entry.neighborhood))}" target="_blank" rel="noopener noreferrer">Google Maps</a>
        ${isManager() ? `<button type="button" class="btn btn-sm btn-edit" data-dialog-origin="expansion-${entry.id}" data-expansion-id="${entry.id}">${editIcon} Editar</button>` : ''}
      </div>
    </article>`).join('') || (expansionLoading ? '' : '<p class="catalog-empty">Nenhuma rua registrada para esta consulta.</p>');
  const suggested = streetsToSurvey.filter((street) => {
    const name = foldSearchText(street);
    return !expansion.some((entry) => foldSearchText(entry.street) === name)
      && !state.assets.some((asset) => foldSearchText(asset.name || '') === name || foldSearchText(asset.address || '') === name);
  });
  $('#expansion-suggestions').innerHTML = suggested.length ? `
    <h3>Ruas para conferir</h3>
    <ul>${suggested.map((street) => `<li><span>${esc(street)} · Nova Aurora</span>
      <div class="card-actions"><a class="btn btn-ghost btn-sm" href="${esc(streetMapUrl(street, 'Nova Aurora'))}" target="_blank" rel="noopener noreferrer">Google Maps</a>
      ${isManager() ? `<button type="button" class="btn btn-sm btn-edit" data-dialog-origin="survey-${streetsToSurvey.indexOf(street)}" data-survey-index="${streetsToSurvey.indexOf(street)}">Incluir na vistoria</button>` : ''}</div>
    </li>`).join('')}</ul>` : '';
}

async function refreshExpansion() {
  const token = state.token;
  if (!token || expansionLoading) return;
  expansionMessage = '';
  if (!navigator.onLine) {
    expansionMessage = 'Sem conexão. Consulte os dados salvos neste aparelho.';
    renderExpansion();
    return;
  }
  expansionLoading = true;
  renderExpansion();
  try {
    const entries = await api('/api/expansion');
    if (state.token !== token) return;
    expansion = entries;
    OfflineSync.saveExpansion(entries);
  } catch {
    expansionMessage = 'Não foi possível atualizar as ruas. Confira a conexão.';
  } finally {
    expansionLoading = false;
    if (state.token === token) renderExpansion();
  }
}

function openExpansion(trigger, entry, suggestion) {
  $('#modal-expansion-title').textContent = entry ? 'Editar rua' : 'Registrar rua';
  $('#expansion-id').value = entry?.id || '';
  $('#expansion-street').value = entry?.street || suggestion || '';
  $('#expansion-neighborhood').value = entry?.neighborhood || (suggestion ? 'Nova Aurora' : '');
  $('#expansion-planned').value = entry?.planned ?? 0;
  $('#expansion-converted').value = entry?.converted ?? 0;
  $('#expansion-error').classList.add('hidden');
  showOriginDialog('modal-expansion', trigger);
}

$('#expansion-search').addEventListener('input', renderExpansion);
$('#expansion-filter').addEventListener('change', renderExpansion);
$('#expansion-new').addEventListener('click', (event) => openExpansion(event.currentTarget));
$('#expansion-list').addEventListener('click', (event) => {
  const button = event.target.closest('[data-expansion-id]');
  if (button && isManager()) openExpansion(button, expansion.find((entry) => String(entry.id) === button.dataset.expansionId));
});
$('#expansion-suggestions').addEventListener('click', (event) => {
  const button = event.target.closest('[data-survey-index]');
  if (button && isManager()) openExpansion(button, null, streetsToSurvey[button.dataset.surveyIndex]);
});
$('#form-expansion').addEventListener('submit', guardSubmit('form-expansion', 'button[type="submit"]', async () => {
  const dialog = originDialog;
  const id = $('#expansion-id').value;
  const payload = {
    street: $('#expansion-street').value.trim(),
    neighborhood: $('#expansion-neighborhood').value.trim(),
    planned: $('#expansion-planned').valueAsNumber,
    converted: $('#expansion-converted').valueAsNumber
  };
  const error = $('#expansion-error');
  error.classList.add('hidden');
  try {
    if (!navigator.onLine) throw new Error('Conecte-se à internet para registrar a vistoria.');
    if (payload.converted > payload.planned) throw new Error('Os pontos convertidos não podem superar os planejados.');
    const saved = await api(id ? `/api/expansion/${id}` : '/api/expansion', {
      method: id ? 'PATCH' : 'POST', body: JSON.stringify(payload)
    });
    expansion = [...expansion.filter((entry) => entry.id !== saved.id), saved]
      .sort((a, b) => a.street.localeCompare(b.street, 'pt-BR'));
    OfflineSync.saveExpansion(expansion);
    await returnOriginDialog(dialog, `${saved.street} salva.`);
    renderExpansion();
  } catch (failure) {
    error.textContent = failure.message;
    error.classList.remove('hidden');
  }
}));

let originDialog;

function findDialogOrigin(key) {
  return key ? $(`[data-dialog-origin="${CSS.escape(key)}"]`) : null;
}

function dialogOriginFrame(card, origin) {
  const end = card.getBoundingClientRect();
  const x = origin.left + origin.width / 2 - (end.left + end.width / 2);
  const y = origin.top + origin.height / 2 - (end.top + end.height / 2);
  const scale = Math.min(origin.width / end.width, origin.height / end.height, 1);
  return { transform: `translate3d(${x}px, ${y}px, 0) scale(${scale})`, opacity: 0.14 };
}

function showOriginDialog(id, trigger) {
  if (originDialog) return;
  const modal = document.getElementById(id);
  const card = modal.querySelector('.modal-card');
  const origin = trigger?.getBoundingClientRect();
  const dialog = { modal, card, origin, key: trigger?.dataset.dialogOrigin, form: card.querySelector('form') };
  originDialog = dialog;
  modal.setAttribute('aria-modal', 'true');
  modal.classList.add('origin-dialog');
  modal.classList.remove('hidden');
  $('#app-shell').inert = true;
  card.tabIndex = -1;
  card.focus({ preventScroll: true });

  if (motionPreference.matches || !card.animate) return;
  const start = origin?.width ? dialogOriginFrame(card, origin) : { opacity: 0, transform: 'scale(0.98)' };
  dialog.flight = card.animate([start, { transform: 'none', opacity: 1 }], {
    duration: 380, easing: logoFlightEasing
  });
  dialog.scrim = modal.animate([{ backgroundColor: 'transparent' }, { backgroundColor: 'var(--modal-scrim)' }], {
    duration: 240, easing: 'ease-out'
  });
}

function hideOriginDialog(dialog, restoreFocus = true) {
  if (dialog.modal.id === 'modal-ticket') closeTicketPicker();
  dialog.modal.classList.add('hidden');
  dialog.modal.classList.remove('origin-dialog');
  dialog.modal.removeAttribute('aria-modal');
  dialog.card.inert = false;
  dialog.flight?.cancel();
  dialog.scrim?.cancel();
  $('#app-shell').inert = false;
  originDialog = undefined;
  if (restoreFocus) {
    const trigger = findDialogOrigin(dialog.key);
    (trigger || $('.tab.active'))?.focus({ preventScroll: true });
  }
}

async function returnOriginDialog(dialog, message, type = 'success') {
  if (!dialog || originDialog !== dialog || dialog.closing) return;
  dialog.closing = true;
  const current = getComputedStyle(dialog.card);
  const start = { transform: current.transform, opacity: current.opacity };
  const backgroundColor = getComputedStyle(dialog.modal).backgroundColor;
  dialog.flight?.cancel();
  dialog.scrim?.cancel();
  dialog.card.inert = true;
  const anchor = findDialogOrigin(dialog.key)?.getBoundingClientRect();
  const origin = anchor?.width ? anchor : dialog.origin;

  if (!motionPreference.matches && dialog.card.animate) {
    const end = origin?.width ? dialogOriginFrame(dialog.card, origin) : { opacity: 0, transform: 'scale(0.98)' };
    dialog.flight = dialog.card.animate([start, end], {
      duration: 350, easing: logoFlightEasing, fill: 'forwards'
    });
    dialog.scrim = dialog.modal.animate([{ backgroundColor }, { backgroundColor: 'transparent' }], {
      duration: 350, easing: 'ease-in', fill: 'forwards'
    });
    try {
      await dialog.flight.finished;
    } catch {
      return;
    }
  }

  if (originDialog !== dialog) return;
  hideOriginDialog(dialog);
  if (message) showToast(message, type);
}

function updateAssetPoleCount() {
  const street = $('#asset-type').value === 'poste';
  const building = $('#asset-type').value === 'predio_prefeitura';
  $('#asset-name-label').textContent = street ? 'Nome da rua ou estrada' : 'Nome ou referência';
  $('#asset-name').placeholder = street ? 'Ex.: Rua General Canabarro' : 'Ex.: Escola municipal';
  $('#asset-pole-count').disabled = !street;
  $('#asset-pole-count-field').classList.toggle('hidden', !street);
  $('#asset-lat').required = !building;
  $('#asset-lng').required = !building;
  $('#asset-coordinate-help').classList.toggle('hidden', !building);
}

function openAssetModal(lat, lng, asset = null, trigger) {
  $('#asset-error').classList.add('hidden');
  $('#asset-edit-cid').value = asset ? asset.client_id || '' : '';
  $('#asset-edit-id').value = asset ? asset.id || '' : '';
  $('#modal-asset-title').textContent = asset ? `Editar Ponto — ${asset.code}` : 'Cadastrar Ponto no Mapa';
  $('#btn-save-asset').textContent = asset ? 'Salvar Alterações' : 'Salvar Ponto';
  $('#asset-type').value = asset ? asset.type : 'poste';
  $('#asset-code').value = asset ? asset.code : '';
  $('#asset-name').value = asset ? asset.name : '';
  $('#asset-pole-count').value = asset?.pole_count ?? '';
  updateAssetPoleCount();
  $('#asset-address').value = asset ? asset.address || '' : '';
  $('#asset-neighborhood').value = asset ? asset.neighborhood || '' : '';
  $('#asset-status').value = asset ? asset.status : 'ativo';
  $('#asset-notes').value = asset ? asset.notes || '' : '';
  const coordinates = LiveMap.validPoint(lat, lng);
  $('#asset-lat').value = coordinates ? Number(lat).toFixed(6) : '';
  $('#asset-lng').value = coordinates ? Number(lng).toFixed(6) : '';
  $('#coordinate-announcement').textContent = '';
  showOriginDialog('modal-asset', trigger);
}

window.openAssetEdit = (id, trigger) => {
  const asset = state.assets.find((a) => a.id === id);
  if (!asset) return;
  openAssetModal(asset.lat, asset.lng, asset, trigger);
};

function openTicketModal(trigger) {
  const assetSel = $('#ticket-asset');
  const unlinked = '<option value="">Sem ponto cadastrado</option>';
  assetSel.innerHTML = unlinked;
  if (state.assets.length) {
    const groups = [
      { type: 'predio_prefeitura', label: 'Prédios da Prefeitura' },
      { type: 'poste', label: 'Ruas de iluminação' },
      { type: 'casa_populacao', label: 'Casas da População' }
    ];
    const mapped = LiveMap.groupAssets(state.assets).map(({ asset }) => asset);
    assetSel.innerHTML = unlinked + groups
      .map((g) => {
        const items = mapped.filter((a) => a.type === g.type);
        if (!items.length) return '';
        const opts = items
          .map((a) => {
            const count = a.type === 'poste' && a.pole_count != null ? ` (${a.pole_count} postes)` : '';
            return `<option value="${esc(a.id)}" data-cid="${esc(a.client_id)}">${esc(a.code)} — ${esc(a.name)}${count}</option>`;
          })
          .join('');
        return `<optgroup label="${g.label} (${items.length})">${opts}</optgroup>`;
      })
      .join('');
  }
  ticketPoint = null;
  showTicketPosition();

  $('#ticket-reported-type').value = 'populacao';
  $('#ticket-reported-name').value = '';
  $('#ticket-photo').value = '';
  $('#ticket-photo-preview').classList.add('hidden');
  $('#ticket-photo-label').textContent = 'Toque para tirar ou escolher uma foto';
  $('#ticket-photo').closest('.photo-drop').classList.remove('has-file');
  $('#ticket-error').classList.add('hidden');
  state.compressedPhotoBefore = '';

  showOriginDialog('modal-ticket', trigger);
}

const ticketWritingPhrases = [
  'Lâmpada queimada', 'Lâmpada piscando', 'Lâmpada', 'Lâmpada acesa durante o dia',
  'Luminária apagada', 'Luminária danificada', 'Poste sem iluminação', 'Poste danificado',
  'Iluminação intermitente', 'Iluminação da praça', 'Relé com defeito', 'Fotocélula com defeito',
  'Curto no quadro', 'Quadro elétrico danificado', 'Disjuntor desarmado', 'Fiação exposta',
  'Cabo rompido', 'Falta de energia', 'Troca de luminária', 'Troca de lâmpada'
].map((phrase) => ({ phrase, search: foldSearchText(phrase) }));

function ticketWritingSuggestions(field) {
  const end = field.selectionStart;
  if (end !== field.selectionEnd || /^[\p{L}\p{M}]/u.test(field.value.slice(end))) return [];
  const before = field.value.slice(0, end);
  const fragment = before.match(/[\p{L}\p{M}\d \t-]+$/u)?.[0] || '';
  const words = Array.from(fragment.matchAll(/[\p{L}\p{M}\d-]+/gu)).slice(-5);
  for (const word of words) {
    const start = before.length - fragment.length + word.index;
    const typed = before.slice(start);
    const query = foldSearchText(typed).replace(/[ \t]+/g, ' ');
    if (query.trim().length < 2) continue;
    const prefix = before.slice(0, start).trimEnd();
    const capitalize = !prefix || /[.!?:]$/.test(prefix) || /^\p{Lu}/u.test(typed);
    const options = ticketWritingPhrases
      .filter(({ search }) => search.startsWith(query))
      .map(({ phrase }) => capitalize ? phrase : phrase.toLocaleLowerCase('pt-BR'))
      .filter((phrase) => phrase !== typed)
      .slice(0, 3);
    if (options.length) return options.map((phrase) => ({ phrase, start, end }));
  }
  return [];
}

$$('.writing-field').forEach((wrapper) => {
  const field = wrapper.querySelector('input, textarea');
  const suggestions = wrapper.querySelector('.writing-suggestions');
  const announcement = wrapper.querySelector('[role="status"]');
  let options = [];

  function showOptions(next) {
    options = next;
    suggestions.classList.toggle('hidden', !options.length);
    suggestions.replaceChildren(...options.map(({ phrase }, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'btn btn-edit btn-sm';
      button.dataset.suggestionIndex = index;
      button.textContent = phrase;
      return button;
    }));
    const message = options.length === 1 ? 'Uma sugestão disponível.' : `${options.length} sugestões disponíveis.`;
    if (announcement.textContent !== message) announcement.textContent = options.length ? message : '';
  }

  field.addEventListener('input', (event) => {
    if (!event.isComposing) showOptions(ticketWritingSuggestions(field));
  });
  field.addEventListener('focus', () => showOptions(ticketWritingSuggestions(field)));
  field.addEventListener('click', () => showOptions(ticketWritingSuggestions(field)));
  field.addEventListener('keyup', (event) => {
    if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) showOptions(ticketWritingSuggestions(field));
  });
  field.addEventListener('compositionend', () => showOptions(ticketWritingSuggestions(field)));
  wrapper.addEventListener('focusout', (event) => {
    if (!wrapper.contains(event.relatedTarget)) showOptions([]);
  });
  wrapper.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !options.length || event.isComposing) return;
    event.preventDefault();
    event.stopPropagation();
    field.focus();
    showOptions([]);
  });
  suggestions.addEventListener('mousedown', (event) => event.preventDefault());
  suggestions.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    const { phrase, start, end } = options[Number(button.dataset.suggestionIndex)];
    field.setRangeText(phrase, start, end, 'end');
    field.focus();
    showOptions([]);
  });
});

function renderMaterialsGrid() {
  const grid = $('#materials-grid');
  const active = state.materials.filter((m) => m.active !== false);
  grid.innerHTML = active
    .map((m) => {
      const availability = catalogStockState(m.stock_quantity);
      const quantity = Number(m.stock_quantity);
      const stock = availability === 'untracked' ? 'Estoque sem controle' : quantity === 0 ? 'Sem estoque' : `Estoque: ${materialQuantityFormat.format(quantity)}${m.unit ? ` ${esc(m.unit)}` : ''}`;
      return `
      <div class="mat-item" data-name="${esc(m.name)}" data-unit="${esc(m.unit || '')}">
        <label class="mat-choice">
          <input type="checkbox" value="${esc(m.name)}" />
          <span><strong>${esc(m.name)}</strong><small${availability === 'out' ? ' class="mat-stock-out"' : ''}>${stock}</small></span>
        </label>
        <div class="mat-quantity hidden">
          <label for="resolve-qty-${esc(m.id)}">Quantidade${m.unit ? ` (${esc(m.unit)})` : ''}</label>
          <div class="mat-qty-control">
            <button type="button" class="btn mat-qty-step" data-quantity-step="down" aria-label="Diminuir quantidade de ${esc(m.name)}" aria-controls="resolve-qty-${esc(m.id)}">−</button>
            <input type="number" class="mat-qty" id="resolve-qty-${esc(m.id)}" aria-label="Quantidade${m.unit ? ` (${esc(m.unit)})` : ''} de ${esc(m.name)}" min="0.01" step="0.01" value="1" disabled />
            <button type="button" class="btn mat-qty-step" data-quantity-step="up" aria-label="Aumentar quantidade de ${esc(m.name)}" aria-controls="resolve-qty-${esc(m.id)}">+</button>
          </div>
        </div>
      </div>
    `;
    })
    .join('');
  filterResolveMaterials();
  updateResolveMaterialsCount();
}

function filterResolveMaterials() {
  const query = foldSearchText($('#resolve-materials-search').value.trim());
  const rows = $$('#materials-grid .mat-item');
  let matches = 0;
  for (const row of rows) {
    const match = row.querySelector('input[type="checkbox"]').checked || foldSearchText(row.dataset.name).includes(query);
    row.classList.toggle('hidden', !match);
    if (match) matches++;
  }
  const empty = $('#resolve-materials-empty');
  empty.classList.toggle('hidden', matches > 0);
  empty.textContent = rows.length ? 'Nenhum material encontrado. Tente outro nome.' : 'Nenhum material ativo no catálogo.';
}

function updateResolveMaterialsCount() {
  const count = $$('#materials-grid input[type="checkbox"]:checked').length;
  $('#resolve-materials-count').textContent = count === 1 ? '1 material selecionado' : `${count} materiais selecionados`;
}

$('#resolve-materials-search').addEventListener('input', filterResolveMaterials);
$('#materials-grid').addEventListener('input', ({ target }) => {
  if (!target.matches('.mat-qty')) return;
  target.previousElementSibling.setAttribute('aria-disabled', String(target.valueAsNumber <= Number(target.min)));
});
$('#materials-grid').addEventListener('click', ({ target }) => {
  const button = target.closest('[data-quantity-step]');
  if (!button || button.getAttribute('aria-disabled') === 'true') return;
  const input = document.getElementById(button.getAttribute('aria-controls'));
  if (input.disabled) return;
  if (button.dataset.quantityStep === 'up') input.stepUp();
  else input.stepDown();
  input.dispatchEvent(new Event('input', { bubbles: true }));
  const row = button.closest('.mat-item');
  const quantity = materialQuantityFormat.format(input.valueAsNumber);
  $('#resolve-quantity-announcement').textContent = `${row.dataset.name}: ${quantity}${row.dataset.unit ? ` ${row.dataset.unit}` : ''}`;
});
$('#materials-grid').addEventListener('change', (event) => {
  const checkbox = event.target;
  if (checkbox.type !== 'checkbox') return;
  const row = checkbox.closest('.mat-item');
  row.querySelector('.mat-quantity').classList.toggle('hidden', !checkbox.checked);
  row.querySelector('.mat-qty').disabled = !checkbox.checked;
  filterResolveMaterials();
  updateResolveMaterialsCount();
});

// Lê os chips marcados no modal de resolução e monta:
// - materials_used: texto legível pra exibir no card/relatório
// - materials_detail: JSON [{name, qty}] pro servidor descontar do estoque
function collectResolveMaterials() {
  const detail = [];
  const labels = [];
  $$('#materials-grid .mat-item').forEach((item) => {
    const cb = item.querySelector('input[type="checkbox"]');
    if (!cb || !cb.checked) return;
    const qty = Number(item.querySelector('.mat-qty').value) || 1;
    const unit = item.dataset.unit;
    detail.push({ name: item.dataset.name, qty });
    labels.push(`${item.dataset.name} (${qty}${unit ? ' ' + unit : ''})`);
  });
  const extra = $('#resolve-materials-extra').value.trim();
  if (extra) labels.push(extra);
  return { materials_used: labels.join(', '), materials_detail: JSON.stringify(detail) };
}

window.openResolveModal = (id, cid, trigger) => {
  const ticket = state.tickets.find((t) => (id && t.id === id) || (cid && t.client_id === cid));
  if (!canCompleteTicket(ticket)) return;
  $('#resolve-ticket-id').value = id || '';
  $('#resolve-ticket-cid').value = cid || '';
  $('#resolve-ticket-number').textContent = ticketNumberLabel(ticket);
  const chooser = $('#resolve-executor');
  const chief = state.user.role === 'chefe';
  $('#resolve-executor-field').classList.toggle('hidden', !chief);
  chooser.disabled = !chief;
  chooser.replaceChildren();
  if (chief) {
    chooser.add(new Option(`Eu (${state.user.name})`, String(state.user.id)));
    for (const technician of state.techs) chooser.add(new Option(technician.name, String(technician.id)));
  }
  $('#resolve-notes').value = '';
  $('#resolve-quantity-announcement').textContent = '';
  $('#resolve-materials-extra').value = '';
  $('#resolve-materials-search').value = '';
  renderMaterialsGrid();
  $('#resolve-photo').value = '';
  $('#resolve-preview').classList.add('hidden');
  $('#resolve-photo-label').textContent = 'Toque para tirar ou escolher uma foto';
  $('#resolve-photo').closest('.photo-drop').classList.remove('has-file');
  state.compressedPhoto = '';
  $('#resolve-error').classList.add('hidden');
  $('#resolve-location-note').classList.toggle('hidden', state.user?.role !== 'tecnico');
  showOriginDialog('modal-resolve', trigger);
};

window.openReportEditModal = (id, trigger) => {
  const t = state.tickets.find((tk) => tk.id === id);
  if (!t) return;
  $('#report-edit-id').value = t.id;
  $('#report-edit-number').textContent = ticketNumberLabel(t);
  $('#report-edit-title').value = t.title || '';
  $('#report-edit-desc').value = t.description || '';
  $('#report-edit-priority').value = t.priority || 'media';
  $('#report-edit-resolution').value = t.resolution_notes || '';
  $('#report-edit-materials').value = t.materials_used || '';
  $('#report-edit-error').classList.add('hidden');
  showOriginDialog('modal-report-edit', trigger);
};

$('#form-report-edit').addEventListener('submit', guardSubmit('form-report-edit', 'button[type="submit"]', async (e) => {
  const dialog = originDialog;
  const id = $('#report-edit-id').value;
  const payload = {
    title: $('#report-edit-title').value.trim(),
    description: $('#report-edit-desc').value.trim(),
    priority: $('#report-edit-priority').value,
    resolution_notes: $('#report-edit-resolution').value.trim(),
    materials_used: $('#report-edit-materials').value.trim()
  };
  $('#report-edit-error').classList.add('hidden');
  try {
    await api(`/api/tickets/${id}/edit`, { method: 'PATCH', body: JSON.stringify(payload) });
    await returnOriginDialog(dialog, `Chamado #${id} atualizado (${payload.title}).`);
    await loadData();
  } catch (err) {
    $('#report-edit-error').textContent = err.message;
    $('#report-edit-error').classList.remove('hidden');
  }
}));

window.openRejectModal = (id, trigger) => {
  $('#reject-ticket-id').value = id;
  $('#reject-type').value = '';
  $('#reject-text').value = '';
  $('#reject-error').classList.add('hidden');
  showOriginDialog('modal-reject', trigger);
};

$('#form-reject').addEventListener('submit', guardSubmit('form-reject', 'button[type="submit"]', async (e) => {
  const dialog = originDialog;
  const id = $('#reject-ticket-id').value;
  const reason_type = $('#reject-type').value;
  const reason_text = $('#reject-text').value.trim();
  $('#reject-error').classList.add('hidden');

  if (!reason_type) {
    $('#reject-error').textContent = 'Selecione o motivo da recusa.';
    $('#reject-error').classList.remove('hidden');
    return;
  }
  if (reason_type === 'outro' && !reason_text) {
    $('#reject-error').textContent = 'Descreva o motivo quando selecionar "Outro motivo".';
    $('#reject-error').classList.remove('hidden');
    return;
  }

  try {
    await api(`/api/tickets/${id}/reject`, { method: 'PATCH', body: JSON.stringify({ reason_type, reason_text }) });
    await returnOriginDialog(dialog, `Chamado #${id} recusado e devolvido para a fila.`, 'warning');
    await loadData();
  } catch (err) {
    $('#reject-error').textContent = err.message;
    $('#reject-error').classList.remove('hidden');
  }
}));

function getGPS({ precise = true } = {}) {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy }),
      () => resolve(null),
      { enableHighAccuracy: precise, timeout: 6000, maximumAge: precise ? 0 : 10_000 }
    );
  });
}

const fieldGpsAccuracy = 25;
let mapPositionRequested = false;
let mapPositionVersion = 0;

async function locateMap({ manual = false } = {}) {
  if (!state.token || (!manual && mapPositionRequested)) return;
  mapPositionRequested = true;
  const request = ++mapPositionVersion;
  const button = $('#map-device-location');
  const status = $('#map-device-status');
  button.disabled = true;
  if (manual) {
    status.textContent = 'Buscando a localização…';
    status.classList.remove('hidden');
  }
  const position = await getGPS();
  if (request !== mapPositionVersion) return;
  button.disabled = false;
  if (position && LiveMap.validPoint(position.lat, position.lng)) {
    LiveMap.setDevicePosition(position);
    status.textContent = `Localização do aparelho · margem de ${Math.round(position.accuracy)} m.`;
    status.classList.remove('hidden');
    if (manual) await showMap({ requested: true });
  } else if (manual) {
    status.textContent = 'Localização indisponível. Confira a permissão de GPS do navegador.';
  }
}

function canUseFieldPosition(point) {
  return Boolean(point && LiveMap.validPoint(point.lat, point.lng)
    && Number.isFinite(point.accuracy) && point.accuracy >= 0 && point.accuracy <= fieldGpsAccuracy);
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
  const token = state.token;
  const target = state.tickets.find((t) => (id && t.id === id) || (cid && t.client_id === cid));
  if (!target || !canHandleTickets() || target.status !== 'aberto') return;
  const payload = { id: id || undefined, client_id: cid || undefined, status: 'em_andamento' };

  if (navigator.onLine && id) {
    try {
      const ticket = await api(`/api/tickets/${id}`, { method: 'PATCH', body: JSON.stringify(payload) });
      if (state.token !== token) return;
      Object.assign(target, ticket);
      OfflineSync.saveCache(state.assets, state.tickets, state.techs);
      renderAll();
      updateTracking();
      await loadData();
      showToast(ticket.status === 'concluido' ? `Chamado #${id} já concluído.` : `Atendimento iniciado no chamado #${id}.`, 'success');
      return;
    } catch (err) {
      if (state.token !== token) return;
      if (err.status) {
        await loadData();
        showToast(err.message, 'error');
        return;
      }
    }
  }

  OfflineSync.enqueue('ticket', payload);
  Object.assign(target, payload, { started_at: target.started_at || new Date().toISOString() });
  Object.assign(target, { assigned_to: state.user.id, assigned_name: state.user.name });
  OfflineSync.saveCache(state.assets, state.tickets, state.techs);
  renderAll();
  showToast('Atendimento iniciado neste aparelho. Aguarda sincronização.', 'warning');
}

// TEMPO REAL: conexão SSE (Server-Sent Events) com o servidor. Quando qualquer pessoa
// cria/atualiza/recusa um chamado, edita um ativo, material ou técnico, o servidor avisa
// todo mundo conectado e cada tela recarrega os dados sozinha — sem precisar de F5.
// Debounce de 400ms: se vários eventos chegarem quase juntos (ex: sincronização em lote),
// só faz um loadData() no final, em vez de um por evento.
let sseSource = null;
let sseReloadTimer = null;
let trackingTimer;
let trackedTicketId;
let gpsPending = false;
let lastLiveConnection = false;

function trackingMessage(text) {
  const status = $('#map-gps-status');
  if (status.textContent !== text) status.textContent = text;
  status.classList.toggle('hidden', !text);
}

async function sendTechnicianPosition(ticketId) {
  if (gpsPending || trackedTicketId !== ticketId || document.hidden) return;
  const token = state.token;
  gpsPending = true;
  try {
    let gps = await getGPS({ precise: false });
    if (gps?.accuracy > 200 && state.token === token && trackedTicketId === ticketId && !document.hidden) {
      gps = await getGPS();
    }
    if (state.token !== token || trackedTicketId !== ticketId || document.hidden) return;
    if (!gps || !Number.isFinite(gps.accuracy) || gps.accuracy > 200) {
      trackingMessage('GPS indisponível ou impreciso. Permita a localização para aparecer no mapa.');
      return;
    }
    await api('/api/technicians/me/location', { method: 'PUT', body: JSON.stringify({ ticketId, ...gps }) });
    if (state.token === token && trackedTicketId === ticketId) trackingMessage('GPS compartilhado com a gestão durante este atendimento.');
  } catch {
    if (state.token === token && trackedTicketId === ticketId) trackingMessage('Aguardando conexão para atualizar o GPS.');
  } finally {
    gpsPending = false;
  }
}

function updateTracking() {
  const active = state.user?.role === 'tecnico' && state.liveConnected && !document.hidden
    ? state.tickets.filter((t) => t.id && t.status === 'em_andamento' && Number(t.assigned_to) === Number(state.user.id))
      .reduce((latest, t) => !latest || Date.parse(t.started_at || t.created_at) > Date.parse(latest.started_at || latest.created_at) ? t : latest, null)
    : null;
  const ticketId = active ? Number(active.id) : undefined;
  if (trackedTicketId === ticketId) return;
  clearInterval(trackingTimer);
  trackedTicketId = ticketId;
  if (!ticketId) {
    trackingMessage('');
    return;
  }
  trackingMessage('Obtendo a localização deste atendimento…');
  sendTechnicianPosition(ticketId);
  trackingTimer = setInterval(() => sendTechnicianPosition(ticketId), 30_000);
}

function updateLiveTeam(online = [], positions = []) {
  const presenceChanged = lastLiveConnection !== state.liveConnected || JSON.stringify(state.onlineTechs) !== JSON.stringify(online);
  lastLiveConnection = state.liveConnected;
  state.onlineTechs = online;
  state.livePositions = positions;
  renderLiveMap();
  if (presenceChanged && isManager() && $('#aba-equipe').classList.contains('active')) {
    const key = document.activeElement.dataset.dialogOrigin;
    renderTecnicos();
    if (key) findDialogOrigin(key)?.focus({ preventScroll: true });
  }
  updateTracking();
}

function scheduleRealtimeReload() {
  clearTimeout(sseReloadTimer);
  sseReloadTimer = setTimeout(() => loadData(), 400);
}
function connectRealtime() {
  if (!state.token || document.hidden || !navigator.onLine) return;
  if (sseSource) sseSource.close();
  state.liveError = false;
  renderLiveMap();
  const source = new EventSource(`/api/events?token=${encodeURIComponent(state.token)}`);
  sseSource = source;
  ['tickets', 'assets', 'materials', 'team'].forEach((evt) => {
    sseSource.addEventListener(evt, scheduleRealtimeReload);
  });
  source.addEventListener('expansion', () => {
    if (sseSource === source && $('#tab-expansao').classList.contains('active')) refreshExpansion();
  });
  source.addEventListener('live-team', (event) => {
    if (sseSource !== source) return;
    const team = JSON.parse(event.data);
    state.liveConnected = true;
    state.liveError = false;
    updateLiveTeam(team.online, team.positions);
  });
  source.onopen = () => {
    if (sseSource === source) scheduleRealtimeReload();
  };
  source.onerror = () => {
    if (sseSource !== source) return;
    state.liveConnected = false;
    state.liveError = true;
    updateLiveTeam();
  };
}
function disconnectRealtime() {
  if (sseSource) {
    sseSource.close();
    sseSource = null;
  }
  clearTimeout(sseReloadTimer);
  state.liveConnected = false;
  updateLiveTeam();
}

const motionPreference = matchMedia('(prefers-reduced-motion: reduce)');
const installedMode = matchMedia('(display-mode: standalone)');
const installButtons = $$('[data-install-help]');
let installPrompt;
let installedFromPage = false;

function updateInstallButtons() {
  const installed = installedFromPage || installedMode.matches || navigator.standalone;
  for (const button of installButtons) {
    button.classList.toggle('hidden', Boolean(installed));
    if (installed) {
      document.getElementById(button.dataset.installHelp).classList.add('hidden');
      button.setAttribute('aria-expanded', 'false');
    }
  }
}

function showInstallHelp(button) {
  const help = document.getElementById(button.dataset.installHelp);
  if (/iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) {
    help.textContent = 'No iPhone ou iPad, abra no Safari e toque em Compartilhar → Adicionar à Tela de Início.';
  } else if (/Android/i.test(navigator.userAgent)) {
    help.textContent = 'No Chrome, toque em ⋮ → Instalar e criar atalho → Instalar.';
  } else {
    help.textContent = 'No Chrome, abra ⋮ → Transmitir, salvar e compartilhar → Instalar página como app.';
  }
  help.classList.toggle('hidden');
  button.setAttribute('aria-expanded', String(!help.classList.contains('hidden')));
}

window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  installPrompt = event;
});
window.addEventListener('appinstalled', () => {
  installedFromPage = true;
  installPrompt = undefined;
  updateInstallButtons();
});
installedMode.addEventListener('change', updateInstallButtons);
for (const button of installButtons) {
  button.addEventListener('click', async () => {
    if (!installPrompt) {
      showInstallHelp(button);
      return;
    }
    const prompt = installPrompt;
    installPrompt = undefined;
    installButtons.forEach((control) => { control.disabled = true; });
    try {
      await prompt.prompt();
      const choice = await prompt.userChoice;
      if (choice.outcome === 'accepted') installedFromPage = true;
    } catch {
      showInstallHelp(button);
    } finally {
      installButtons.forEach((control) => { control.disabled = false; });
      updateInstallButtons();
    }
  });
}
updateInstallButtons();
const logoEasing = 'cubic-bezier(0.22, 1, 0.36, 1)';
const logoFlightEasing = 'cubic-bezier(0.4, 0, 0.2, 1)';
let finishLogoFlight;
let logoImpact;
let panelFade;

function flyLogo(target, origin, { duration = 700, coverPage = false, revealForm = false } = {}) {
  finishLogoFlight?.();
  logoImpact?.cancel();
  if (motionPreference.matches || !target.animate || document.hidden) return;

  const end = target.getBoundingClientRect();
  if (!end.width) return;
  const start = origin || {
    left: (document.documentElement.clientWidth - 80) / 2,
    top: (window.innerHeight - 80) / 2,
    width: 80,
    height: 80
  };
  const x = start.left + start.width / 2 - end.left - end.width / 2;
  const y = start.top + start.height / 2 - end.top - end.height / 2;
  const mark = target.cloneNode();
  mark.removeAttribute('id');
  mark.className = 'logo-flight-mark';
  Object.assign(mark.style, {
    left: `${end.left}px`,
    top: `${end.top}px`,
    width: `${end.width}px`,
    height: `${end.height}px`,
    borderRadius: getComputedStyle(target).borderRadius
  });

  const card = $('.login-card');
  const form = $('#login-form');
  let cover;
  if (coverPage) {
    cover = document.createElement('div');
    cover.className = 'logo-flight-cover';
    cover.setAttribute('aria-hidden', 'true');
    document.body.append(cover);
  }
  if (revealForm) {
    card.classList.remove('login-wave-in');
    card.classList.add('login-wave-pending');
    form.addEventListener('focusin', skip);
    form.addEventListener('pointerdown', skip);
  }
  target.classList.add('logo-flight-target');
  document.body.append(mark);

  const delay = coverPage ? 140 : 0;
  const flight = mark.animate([
    { transform: `translate3d(${x}px, ${y}px, 0) scale(${start.width / end.width})` },
    { transform: 'none' }
  ], { delay, duration, easing: logoFlightEasing, fill: 'both' });
  const fade = cover?.animate([{ opacity: 1 }, { opacity: 0 }], {
    duration: 500, delay, easing: logoFlightEasing, fill: 'both'
  });

  function finish(landed) {
    finishLogoFlight = undefined;
    flight.onfinish = null;
    flight.cancel();
    fade?.cancel();
    mark.remove();
    cover?.remove();
    target.classList.remove('logo-flight-target');
    card.classList.remove('login-wave-pending');
    form.removeEventListener('focusin', skip);
    form.removeEventListener('pointerdown', skip);
    if (landed) {
      logoImpact = target.animate([
        { transform: 'scale(1)' },
        { transform: 'scale(1.14)', boxShadow: '0 0 20px var(--primary-soft)', offset: 0.4 },
        { transform: 'scale(1)' }
      ], { duration: 240, easing: logoEasing });
      if (revealForm) card.classList.add('login-wave-in');
    }
  }

  function skip() { finish(false); }
  finishLogoFlight = skip;
  flight.onfinish = () => finish(true);
}

window.addEventListener('resize', () => finishLogoFlight?.());
window.addEventListener('scroll', () => finishLogoFlight?.(), { passive: true });
motionPreference.addEventListener('change', () => {
  finishLogoFlight?.();
  logoImpact?.cancel();
  if (motionPreference.matches && panelFade?.playState === 'running') panelFade.finish();
  if (motionPreference.matches) {
    originDialog?.flight?.finish();
    originDialog?.scrim?.finish();
  }
});

function logout() {
  finishLogoFlight?.();
  logoImpact?.cancel();
  panelFade?.cancel();
  if (originDialog) hideOriginDialog(originDialog, false);
  closeLightbox(false);
  $('.login-card').classList.remove('login-wave-in');
  localStorage.removeItem('smoti_token');
  localStorage.removeItem('smoti_user');
  state.token = '';
  state.user = null;
  mapTicketKey = undefined;
  mapPositionRequested = false;
  mapPositionVersion++;
  LiveMap.setDevicePosition(null);
  $('#map-device-location').disabled = false;
  $('#map-device-status').classList.add('hidden');
  $('#map-ticket').classList.add('hidden');
  disconnectRealtime();
  $('#app-shell').classList.add('hidden');
  $('#login-screen').classList.remove('hidden');
}

async function showMap({ requested = false } = {}) {
  const connection = navigator.connection;
  const limitedData = connection?.saveData || ['slow-2g', '2g'].includes(connection?.effectiveType);
  if (await LiveMap.init(({ lat, lng }) => { if (isManager()) openAssetModal(lat, lng); }, requested || !limitedData)) {
    if (!$('#tab-mapa').classList.contains('active')) return;
    LiveMap.resize();
    renderMapAssets();
    renderMapTickets();
    renderLiveMap();
  }
}

$('#map-load').addEventListener('click', () => showMap({ requested: true }));
$('#map-device-location').addEventListener('click', () => locateMap({ manual: true }));
let previousMapView = $('#map-view').value;
$('#map-view').addEventListener('change', () => {
  const view = $('#map-view').value;
  if (!mapRoadViews.has(view) || !mapRoadViews.has(previousMapView)) {
    mapRoadQuery = '';
    $('#map-road-query').value = '';
  }
  previousMapView = view;
  const assets = renderMapAssets();
  renderMapTickets();
  renderLiveMap();
  if (mapRoadQuery) LiveMap.fitAssets(assets);
});
$('#map-road-query').addEventListener('input', (event) => {
  if (mapRoadQuery && !event.currentTarget.value.trim()) {
    mapRoadQuery = '';
    renderMapAssets();
  }
});
$('#map-road-search').addEventListener('submit', async (event) => {
  event.preventDefault();
  const query = $('#map-road-query').value.trim();
  mapRoadQuery = query;
  if (!mapRoadViews.has($('#map-view').value) && $('#map-view').value !== 'buildings') $('#map-view').value = 'roads';
  const view = $('#map-view').value;
  previousMapView = view;
  renderMapTickets();
  renderLiveMap();
  const rows = renderMapAssets();
  if (query && rows.length) {
    await showMap({ requested: true });
    if ($('#tab-mapa').classList.contains('active') && mapRoadQuery === query && $('#map-view').value === view) {
      LiveMap.fitAssets(renderMapAssets());
    }
  }
});
$('#map-road-add').addEventListener('click', (event) => {
  if (!isManager()) return;
  openAssetModal(undefined, undefined, null, event.currentTarget);
  $('#asset-name').value = mapRoadQuery;
  $('#asset-address').value = mapRoadQuery;
});
$('#map-ticket-close').addEventListener('click', () => {
  const key = mapTicketKey;
  mapTicketKey = undefined;
  mapTicketGroup = [];
  renderMapTickets();
  LiveMap.focusTicket(key);
});
$('#map-ticket-group').addEventListener('click', (event) => {
  const control = event.target.closest('[data-map-ticket-key]');
  if (!control) return;
  mapTicketKey = control.dataset.mapTicketKey;
  renderMapTickets();
  $('#map-ticket-title').focus({ preventScroll: true });
});
$('#map-ticket-open').addEventListener('click', async () => {
  const key = mapTicketKey;
  if (!key) return;
  const ticket = state.tickets.find((item) => String(item.id || item.client_id) === key);
  if (ticket && !ticketMatchesFilter(ticket, state.filter)) $('.pill[data-filter="todos"]').click();
  await selectPanel($('#aba-chamados'));
  const card = document.getElementById(`ticket-${key}`);
  if (!card?.getClientRects().length) return;
  card.querySelector('.card-title').focus({ preventScroll: true });
  card.scrollIntoView({ block: 'nearest' });
});

function enterApp(origin) {
  finishLogoFlight?.();
  $('#login-screen').classList.add('hidden');
  $('#app-shell').classList.remove('hidden');
  $('#user-badge').textContent = `${state.user.name} (${roleLabel(state.user.role)})`;
  $$('.manager-only').forEach((el) => el.classList.toggle('hidden', !isManager()));
  if ($('.tab.active').classList.contains('hidden')) selectPanel($('#aba-mapa'), false);
  if (origin) flyLogo($('#header-logo'), origin);
  if ($('#tab-mapa').classList.contains('active')) showMap();
  locateMap();
  loadData();
  connectRealtime();
}

// EVENT LISTENERS
$('#login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const submit = e.submitter || e.currentTarget.querySelector('button[type="submit"]');
  if (submit.disabled) return;
  finishLogoFlight?.();
  logoImpact?.cancel();
  submit.disabled = true;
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
    enterApp($('#login-logo').getBoundingClientRect());
  } catch (err) {
    $('#login-error').textContent = err.message;
    $('#login-error').classList.remove('hidden');
  } finally {
    submit.disabled = false;
  }
});

$('#btn-logout').addEventListener('click', () => {
  const origin = $('#header-logo').getBoundingClientRect();
  logout();
  flyLogo($('#login-logo'), origin, { duration: 360, revealForm: true });
});

async function selectPanel(button, animate = true) {
  if (button.classList.contains('hidden')) return;
  const previousButton = $('.tab.active');
  const previous = $('.tab-panel.active');
  const next = document.getElementById(button.getAttribute('aria-controls'));
  const fade = animate && !motionPreference.matches && !document.hidden && previous.animate;
  const opacity = fade ? getComputedStyle(previous).opacity : 1;
  panelFade?.cancel();
  if (button === previousButton) return;

  if (fade) {
    const outgoing = previous.animate([{ opacity }, { opacity: 0 }], {
      duration: 90, easing: 'ease-in', fill: 'forwards'
    });
    panelFade = outgoing;
    try {
      await outgoing.finished;
    } catch {
      return;
    }
    if (panelFade !== outgoing) return;
  }

  if (previous.contains(document.activeElement)) button.focus();
  previousButton.classList.remove('active');
  previousButton.setAttribute('aria-selected', 'false');
  previousButton.tabIndex = -1;
  previous.classList.remove('active');
  button.classList.add('active');
  button.setAttribute('aria-selected', 'true');
  button.tabIndex = 0;
  next.classList.add('active');
  renderActivePanel();
  panelFade?.cancel();

  if (fade && !motionPreference.matches) {
    panelFade = next.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 190, easing: 'ease-out' });
  }
  if (button.dataset.tab === 'mapa') {
    renderLiveMap();
    await showMap();
  }
  if (button.dataset.tab === 'expansao') refreshExpansion();
}

window.locateMappedAsset = async (id) => {
  await selectPanel($('#aba-mapa'));
  if ($('#tab-mapa').classList.contains('active')) {
    if (!['overview', 'assets'].includes($('#map-view').value)) {
      $('#map-view').value = 'assets';
      $('#map-view').dispatchEvent(new Event('change'));
    }
    await showMap({ requested: true });
    if ($('#tab-mapa').classList.contains('active')) LiveMap.focusAsset(id);
  }
};

const tabs = $('.tabs');
$$('.tab').forEach((button) => button.addEventListener('click', () => selectPanel(button)));
tabs.addEventListener('keydown', (event) => {
  const visible = $$('.tab:not(.hidden)');
  const current = visible.indexOf(event.target);
  if (current === -1) return;
  let next;
  switch (event.key) {
    case 'ArrowRight': next = visible[(current + 1) % visible.length]; break;
    case 'ArrowLeft': next = visible[(current - 1 + visible.length) % visible.length]; break;
    case 'Home': next = visible[0]; break;
    case 'End': next = visible.at(-1); break;
    default: return;
  }
  event.preventDefault();
  next.focus();
  selectPanel(next);
});

$$('.filter-pills').forEach((group) => {
  const pills = Array.from(group.querySelectorAll('.pill'));
  const scope = group.dataset.ticketScope;
  pills.forEach((pill) => {
    pill.addEventListener('click', () => {
      pills.forEach((p) => {
        p.classList.toggle('active', p === pill);
        p.setAttribute('aria-pressed', String(p === pill));
      });
      if (scope === 'buildings') {
        state.buildingFilter = pill.dataset.filter;
        renderBuildingTickets();
      } else if (scope === 'signals') {
        state.signalFilter = pill.dataset.filter;
        renderSignalTickets();
      } else {
        state.filter = pill.dataset.filter;
        renderTickets();
      }
    });
  });
});

$('#btn-new-signal-ticket')?.addEventListener('click', () => {
  $('#btn-new-ticket')?.click();
  const firstSignal = state.assets.find((asset) => asset.type === 'sinaleira');
  if (firstSignal && $('#ticket-asset')) $('#ticket-asset').value = String(firstSignal.id);
});

$('#btn-new-building-ticket')?.addEventListener('click', () => {
  $('#btn-new-ticket')?.click();
  const firstBuilding = state.assets.find((asset) => asset.type === 'predio_prefeitura');
  if (firstBuilding && $('#ticket-asset')) $('#ticket-asset').value = String(firstBuilding.id);
});

function bindWorkspaceFilters(name, filters, render) {
  const search = $(`#${name}-search`);
  const selects = filters.map((id) => $(`#${name}-${id}-filter`));
  search.addEventListener('input', render);
  selects.forEach((select) => select.addEventListener('change', render));
  $(`#${name}-filters-reset`).addEventListener('click', () => {
    search.value = '';
    selects.forEach((select) => { select.value = ''; });
    render();
    search.focus();
  });
}

bindWorkspaceFilters('asset', ['type', 'status'], renderAssets);
bindWorkspaceFilters('team', ['status'], renderTecnicos);
bindWorkspaceFilters('report', ['status', 'period'], renderReport);
$('#map-live-retry').addEventListener('click', connectRealtime);

$$('[data-close]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const modal = document.getElementById(btn.dataset.close);
    if (originDialog?.modal === modal) returnOriginDialog(originDialog);
    else modal.classList.add('hidden');
  });
});

document.addEventListener('keydown', (event) => {
  if (!$('#lightbox').classList.contains('hidden')) {
    if (event.key === 'Escape') {
      event.preventDefault();
      closeLightbox();
    }
    if (event.key === 'Tab') event.preventDefault();
    return;
  }
  const dialog = originDialog;
  if (!dialog) return;
  if (event.key === 'Escape') {
    event.preventDefault();
    if (!formSubmitting.has(dialog.form.id)) returnOriginDialog(dialog);
  }
  if (event.key !== 'Tab') return;
  const controls = Array.from(dialog.card.querySelectorAll('button, input, select, textarea, a[href]'))
    .filter((el) => !el.disabled && el.getClientRects().length);
  const first = controls[0];
  const last = controls.at(-1);
  const focused = document.activeElement;
  if (dialog.closing || !first) {
    event.preventDefault();
  } else if (event.shiftKey && (focused === first || !controls.includes(focused))) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && (focused === last || !controls.includes(focused))) {
    event.preventDefault();
    first.focus();
  }
});

document.addEventListener('click', (event) => {
  const button = event.target.closest('button, .leaflet-control-zoom a');
  if (!button || button.matches(':disabled, .leaflet-disabled') || motionPreference.matches) return;
  button.animate?.([{ scale: 0.96 }, { scale: 1 }], { duration: 160, easing: 'ease-out' });
}, { capture: true });

$('#btn-new-asset').addEventListener('click', (event) => {
  openAssetModal(undefined, undefined, null, event.currentTarget);
});
$('#asset-type').addEventListener('change', updateAssetPoleCount);
$('#btn-add-pin-gps').addEventListener('click', async (event) => {
  const button = event.currentTarget;
  button.disabled = true;
  try {
    const gps = await getGPS();
    if (!button.getClientRects().length || !isManager() || originDialog) return;
    if (canUseFieldPosition(gps)) openAssetModal(gps.lat, gps.lng, null, button);
    else {
      openAssetModal(undefined, undefined, null, button);
      showToast('GPS sem precisão suficiente. Informe as coordenadas conferidas ou marque o local no mapa.', 'warning');
    }
  } finally {
    button.disabled = false;
  }
});
$('#btn-asset-gps').addEventListener('click', async (event) => {
  const button = event.currentTarget;
  const dialog = originDialog;
  button.disabled = true;
  try {
    const gps = await getGPS();
    if (originDialog !== dialog || dialog?.closing) return;
    if (!canUseFieldPosition(gps)) {
      showToast('GPS sem precisão suficiente. Confira o local antes de salvar.', 'warning');
      return;
    }
    $('#asset-lat').value = gps.lat.toFixed(6);
    $('#asset-lng').value = gps.lng.toFixed(6);
    showToast('Coordenadas atualizadas pelo GPS.', 'success');
  } finally {
    button.disabled = false;
  }
});

const coordinateIncrement = 0.0001;
function nudgeCoordinate(input, direction) {
  const limit = Number(input.dataset.limit);
  const current = input.valueAsNumber;
  if (!Number.isFinite(current)) return;
  const next = current + direction * coordinateIncrement;
  input.value = Math.max(-limit, Math.min(limit, next)).toFixed(6);
}

$$('.coordinate-step').forEach((button) => {
  const input = document.getElementById(button.getAttribute('aria-controls'));
  button.addEventListener('click', () => {
    nudgeCoordinate(input, Number(button.value));
    $('#coordinate-announcement').textContent = `${input.labels[0].textContent}: ${input.valueAsNumber.toLocaleString('pt-BR', { maximumFractionDigits: 6 })}`;
  });
});

$$('.coordinate-control input').forEach((input) => {
  input.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    event.preventDefault();
    nudgeCoordinate(input, event.key === 'ArrowUp' ? 1 : -1);
  });
});

$('#form-asset').addEventListener('submit', guardSubmit('form-asset', 'button[type="submit"]', async (e) => {
  const dialog = originDialog;
  const lat = $('#asset-lat').value ? $('#asset-lat').valueAsNumber : null;
  const lng = $('#asset-lng').value ? $('#asset-lng').valueAsNumber : null;
  if ((lat === null) !== (lng === null)) {
    $('#asset-error').textContent = 'Preencha a latitude e a longitude ou deixe os dois campos vazios.';
    $('#asset-error').classList.remove('hidden');
    $(lat === null ? '#asset-lat' : '#asset-lng').focus();
    return;
  }
  const editingCid = $('#asset-edit-cid').value;
  const editingId = $('#asset-edit-id').value;
  const editing = Boolean(editingId || editingCid);
  // Editar reusa o MESMO client_id — o upsert do servidor já sabe atualizar em vez de
  // criar um ponto novo quando o client_id já existe (é a mesma trava anti-duplicidade
  // usada pros chamados).
  const payload = {
    client_id: editingCid || OfflineSync.uuid(),
    id: editingId ? Number(editingId) : undefined,
    type: $('#asset-type').value,
    code: $('#asset-code').value.trim(),
    name: $('#asset-name').value.trim(),
    address: $('#asset-address').value.trim(),
    neighborhood: $('#asset-neighborhood').value.trim(),
    lat,
    lng,
    status: $('#asset-status').value,
    pole_count: $('#asset-type').value === 'poste' && $('#asset-pole-count').value !== ''
      ? $('#asset-pole-count').valueAsNumber : null,
    notes: $('#asset-notes').value.trim()
  };

  $('#asset-error').classList.add('hidden');

  if (navigator.onLine) {
    try {
      await api('/api/assets', { method: 'POST', body: JSON.stringify(payload) });
      await returnOriginDialog(dialog, `Ponto ${payload.code} ${editing ? 'atualizado' : 'cadastrado'} (${payload.name}).`);
      e.target.reset();
      await loadData();
      return;
    } catch (err) {
      if (dialog && originDialog !== dialog) return;
      if (dialog && err.status) {
        $('#asset-error').textContent = err.message;
        $('#asset-error').classList.remove('hidden');
        return;
      }
    }
  }

  OfflineSync.enqueue('asset', payload);
  if (editing) {
    const existing = state.assets.find((a) => String(a.id) === editingId || (editingCid && a.client_id === editingCid));
    if (existing) Object.assign(existing, payload);
  } else {
    state.assets.unshift(payload);
  }
  OfflineSync.saveCache(state.assets, state.tickets, state.techs);
  await returnOriginDialog(dialog, `Ponto ${payload.code} salvo neste aparelho. Aguarda sincronização.`, 'warning');
  e.target.reset();
  renderAll();
}));

$('#btn-new-ticket').addEventListener('click', (event) => openTicketModal(event.currentTarget));

function ticketAsset() {
  const option = $('#ticket-asset').selectedOptions[0];
  return state.assets.find((asset) => (option?.value && String(asset.id) === option.value)
    || (option?.dataset.cid && asset.client_id === option.dataset.cid));
}

function showTicketPosition(message) {
  const asset = ticketAsset();
  $('#ticket-position-status').textContent = message
    || (asset && LiveMap.validPoint(asset.lat, asset.lng)
      ? 'O chamado usará a referência cadastrada. Marque o local exato, se souber.'
      : 'Marque o local para exibir este chamado no mapa.');
}

function closeTicketPicker(restoreFocus = false) {
  LiveMap.closePicker();
  $('#ticket-picker').classList.add('hidden');
  $('#ticket-map-center').disabled = true;
  const trigger = $('#ticket-pick-point');
  trigger.setAttribute('aria-expanded', 'false');
  if (restoreFocus) trigger.focus({ preventScroll: true });
}

function chooseTicketPoint({ lat, lng }) {
  ticketPoint = { lat, lng };
  showTicketPosition('Local marcado para este chamado.');
  closeTicketPicker(true);
}

$('#ticket-asset').addEventListener('change', () => {
  ticketPoint = null;
  closeTicketPicker();
  showTicketPosition();
});
$('#ticket-pick-point').addEventListener('click', async (event) => {
  const button = event.currentTarget;
  if (button.getAttribute('aria-expanded') === 'true') {
    closeTicketPicker();
    return;
  }
  button.setAttribute('aria-expanded', 'true');
  $('#ticket-picker').classList.remove('hidden');
  const status = $('#ticket-picker-status');
  status.textContent = 'Carregando mapa…';
  const dialog = originDialog;
  try {
    const loaded = await LiveMap.openPicker($('#ticket-picker-map'), ticketPoint || ticketAsset(), chooseTicketPoint);
    if (!loaded || originDialog !== dialog) return;
    status.textContent = 'Toque no local ou mova o mapa e use o centro.';
    $('#ticket-map-center').disabled = false;
  } catch {
    if (originDialog === dialog) status.textContent = 'Mapa indisponível. Tente abrir novamente ou use o GPS.';
  }
});
$('#ticket-picker-close').addEventListener('click', () => closeTicketPicker(true));
$('#ticket-map-center').addEventListener('click', () => {
  const point = LiveMap.pickerCenter();
  if (point) chooseTicketPoint(point);
});
$('#ticket-use-gps').addEventListener('click', async (event) => {
  const button = event.currentTarget;
  const dialog = originDialog;
  button.disabled = true;
  showTicketPosition('Buscando a localização do aparelho…');
  try {
    const point = await getGPS();
    if (originDialog !== dialog) return;
    if (canUseFieldPosition(point)) {
      const pickerWasOpen = !$('#ticket-picker').classList.contains('hidden');
      ticketPoint = { lat: point.lat, lng: point.lng };
      showTicketPosition('Local marcado com o GPS do aparelho.');
      closeTicketPicker(pickerWasOpen);
    } else {
      showTicketPosition(ticketPoint
        ? 'GPS indisponível. O ponto marcado continua selecionado.'
        : 'GPS sem precisão suficiente. Escolha o local no mapa ou selecione um ponto cadastrado.');
    }
  } finally {
    button.disabled = false;
  }
});

$('#ticket-photo').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  state.compressedPhotoBefore = await OfflineSync.compressImage(file);
  $('#ticket-photo-preview').src = state.compressedPhotoBefore;
  $('#ticket-photo-preview').classList.remove('hidden');
  $('#ticket-photo-label').textContent = `Foto selecionada: ${file.name}`;
  $('#ticket-photo').closest('.photo-drop').classList.add('has-file');
});

$('#form-ticket').addEventListener('submit', guardSubmit('form-ticket', 'button[type="submit"]', async (e) => {
  const dialog = originDialog;
  const assetOpt = $('#ticket-asset').selectedOptions[0];
  const neighborhood = $('#ticket-neighborhood').value.trim();
  const street = $('#ticket-street').value.trim();
  const addrDetail = $('#ticket-address').value.trim();
  const fullAddress = [street, addrDetail, neighborhood ? `Bairro ${neighborhood}` : ''].filter(Boolean).join(' — ');

  const payload = {
    client_id: OfflineSync.uuid(),
    asset_id: assetOpt && assetOpt.value ? Number(assetOpt.value) : null,
    asset_client_id: assetOpt ? assetOpt.dataset.cid : null,
    lat: ticketPoint?.lat,
    lng: ticketPoint?.lng,
    title: $('#ticket-title').value.trim(),
    address: fullAddress,
    description: $('#ticket-desc').value.trim(),
    priority: $('#ticket-priority').value,
    reported_by_type: $('#ticket-reported-type').value,
    reported_by_name: $('#ticket-reported-name').value.trim(),
    photo_before: state.compressedPhotoBefore || ''
  };

  $('#ticket-error').classList.add('hidden');

  if (navigator.onLine) {
    try {
      const ticket = await api('/api/tickets', { method: 'POST', body: JSON.stringify(payload) });
      await returnOriginDialog(dialog, `Chamado ${ticketNumberLabel(ticket)} registrado (${payload.title}).`);
      e.target.reset();
      await loadData();
      return;
    } catch (err) {
      if (originDialog !== dialog) return;
      if (err.status) {
        $('#ticket-error').textContent = err.message;
        $('#ticket-error').classList.remove('hidden');
        return;
      }
    }
  }

  OfflineSync.enqueue('ticket', payload);
  state.tickets.unshift({ ...payload, status: 'aberto', created_at: new Date().toISOString() });
  OfflineSync.saveCache(state.assets, state.tickets, state.techs);
  await returnOriginDialog(dialog, `Chamado salvo neste aparelho (${payload.title}). Aguarda sincronização.`, 'warning');
  e.target.reset();
  renderAll();
}));

$('#resolve-photo').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  state.compressedPhoto = await OfflineSync.compressImage(file);
  $('#resolve-preview').src = state.compressedPhoto;
  $('#resolve-preview').classList.remove('hidden');
  $('#resolve-photo-label').textContent = `Foto selecionada: ${file.name}`;
  $('#resolve-photo').closest('.photo-drop').classList.add('has-file');
});

$('#form-resolve').addEventListener('submit', guardSubmit('form-resolve', 'button[type="submit"]', async (e) => {
  const dialog = originDialog;
  const id = $('#resolve-ticket-id').value;
  const cid = $('#resolve-ticket-cid').value;
  const ticket = state.tickets.find((t) => (id && t.id === Number(id)) || (cid && t.client_id === cid));
  if (!canCompleteTicket(ticket)) {
    $('#resolve-error').textContent = 'Este chamado não está mais em atendimento pela sua conta.';
    $('#resolve-error').classList.remove('hidden');
    return;
  }
  const chief = state.user.role === 'chefe';
  const executorId = chief ? Number($('#resolve-executor').value) : state.user.id;
  const executor = executorId === state.user.id ? state.user : state.techs.find((technician) => technician.id === executorId);
  if (!executor) {
    $('#resolve-error').textContent = 'Selecione quem realizou o conserto.';
    $('#resolve-error').classList.remove('hidden');
    return;
  }
  const { materials_used, materials_detail } = collectResolveMaterials();
  const gps = chief ? null : await getGPS();
  if (originDialog !== dialog) return;

  const payload = {
    id: id ? Number(id) : undefined,
    client_id: cid || undefined,
    status: 'concluido',
    resolved_by: chief ? executor.id : undefined,
    resolution_notes: $('#resolve-notes').value.trim(),
    materials_used,
    materials_detail,
    repair_position: canUseFieldPosition(gps) ? gps : undefined,
    photo_after: state.compressedPhoto || undefined
  };

  $('#resolve-error').classList.add('hidden');

  if (navigator.onLine && id) {
    try {
      const result = await api(`/api/tickets/${id}`, { method: 'PATCH', body: JSON.stringify(payload) });
      await returnOriginDialog(dialog, `Chamado #${id} concluído.`);
      if (result.stock_warnings && result.stock_warnings.length) {
        result.stock_warnings.forEach((w) => showToast(w, 'warning', 8000));
      }
      await loadData();
      return;
    } catch (err) {
      if (originDialog !== dialog) return;
      if (err.status) {
        $('#resolve-error').textContent = err.message;
        $('#resolve-error').classList.remove('hidden');
        return;
      }
    }
  }

  OfflineSync.enqueue('ticket', payload);
  const target = state.tickets.find((t) => (id && t.id === Number(id)) || (cid && t.client_id === cid));
  if (target) {
    Object.assign(target, payload, {
      resolved_by: executor.id,
      resolved_name: executor.name,
      completed_at: new Date().toISOString()
    });
  }
  OfflineSync.saveCache(state.assets, state.tickets, state.techs);
  await returnOriginDialog(dialog, 'Conclusão salva neste aparelho. Aguarda sincronização.', 'warning');
  renderAll();
}));

// EQUIPE (TECNICOS)
window.openTecnicoModal = (id, trigger) => {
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
  showOriginDialog('modal-tecnico', trigger);
};

$('#btn-new-tecnico').addEventListener('click', (event) => openTecnicoModal(null, event.currentTarget));

$('#form-tecnico').addEventListener('submit', guardSubmit('form-tecnico', 'button[type="submit"]', async (e) => {
  const dialog = originDialog;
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
      await returnOriginDialog(dialog, `Técnico ${name} atualizado.`);
    } else {
      if (!password) throw new Error('Defina uma senha para o novo técnico');
      await api('/api/technicians', { method: 'POST', body: JSON.stringify({ name, username, password }) });
      await returnOriginDialog(dialog, `Técnico ${name} cadastrado.`);
    }
    await loadData();
  } catch (err) {
    $('#tecnico-error').textContent = err.message;
    $('#tecnico-error').classList.remove('hidden');
  }
}));

// MATERIAIS
window.openMaterialModal = (id, trigger) => {
  const mat = id ? state.materials.find((m) => m.id === id) : null;
  $('#material-error').classList.add('hidden');
  $('#material-id').value = mat ? mat.id : '';
  $('#material-name').value = mat ? mat.name : '';
  $('#material-unit').value = mat ? mat.unit || '' : '';
  $('#material-stock').value = mat && mat.stock_quantity !== null && mat.stock_quantity !== undefined ? mat.stock_quantity : '';
  $('#material-active').checked = mat ? mat.active !== false : true;
  $('#material-active-wrap').classList.toggle('hidden', !mat);
  $('#modal-material-title').textContent = mat ? 'Editar Material' : 'Novo Material';
  showOriginDialog('modal-material', trigger);
};

window.openStatusDialog = (resource, id, trigger) => {
  if (originDialog) return;
  const tech = resource === 'technicians';
  const item = (tech ? state.techsAdmin : state.materials).find((row) => row.id === id);
  if (!item) return;
  const active = item.active === false;
  const label = active ? 'Reativar' : 'Desativar';
  const noun = tech ? 'técnico' : 'material';
  const context = tech ? 'na atribuição de chamados' : 'na lista de materiais usados';
  const button = $('#btn-confirm-status');
  $('#modal-status-title').textContent = `${label} ${noun}`;
  $('#status-item-name').textContent = item.name;
  $('#status-detail').textContent = active ? `Voltará a aparecer ${context}.` : `Deixará de aparecer ${context}.`;
  $('#status-error').classList.add('hidden');
  button.textContent = label;
  button.classList.toggle('btn-danger', !active);
  button.classList.toggle('btn-positive', active);
  showOriginDialog('modal-status', trigger);
  originDialog.statusChange = { resource: tech ? 'technicians' : 'materials', id, active, name: item.name };
};

$('#form-status').addEventListener('submit', guardSubmit('form-status', 'button[type="submit"]', async () => {
  const dialog = originDialog;
  if (!dialog?.statusChange) return;
  const { resource, id, active, name } = dialog.statusChange;
  $('#status-error').classList.add('hidden');
  if (!navigator.onLine) {
    $('#status-error').textContent = 'Conecte-se à internet e tente novamente.';
    $('#status-error').classList.remove('hidden');
    return;
  }
  try {
    await api(`/api/${resource}/${id}`, { method: 'PATCH', body: JSON.stringify({ active }) });
    await returnOriginDialog(dialog, `${name} ${active ? 'reativado' : 'desativado'}.`);
    await loadData();
  } catch (err) {
    $('#status-error').textContent = err.status ? err.message : 'Não foi possível conectar ao servidor. Tente novamente.';
    $('#status-error').classList.remove('hidden');
  }
}));

$('#btn-new-material').addEventListener('click', (event) => openMaterialModal(null, event.currentTarget));
$('#catalog-search').addEventListener('input', renderMateriais);
$('#catalog-category')?.addEventListener('change', renderMateriais);
$('#catalog-status').addEventListener('change', renderMateriais);
$('#catalog-stock').addEventListener('change', renderMateriais);
$('#catalog-reset').addEventListener('click', () => {
  $('#catalog-search').value = '';
  $('#catalog-status').value = '';
  $('#catalog-stock').value = '';
  renderMateriais();
  $('#catalog-search').focus();
});

$('#form-material').addEventListener('submit', guardSubmit('form-material', 'button[type="submit"]', async (e) => {
  const dialog = originDialog;
  const id = $('#material-id').value;
  const name = $('#material-name').value.trim();
  const unit = $('#material-unit').value.trim();
  const stockRaw = $('#material-stock').value;
  const stock_quantity = stockRaw === '' ? null : Number(stockRaw);
  $('#material-error').classList.add('hidden');

  try {
    if (id) {
      await api(`/api/materials/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ name, unit, stock_quantity, active: $('#material-active').checked })
      });
      await returnOriginDialog(dialog, `Material ${name} atualizado.`);
    } else {
      await api('/api/materials', { method: 'POST', body: JSON.stringify({ name, unit, stock_quantity }) });
      await returnOriginDialog(dialog, `Material ${name} cadastrado.`);
    }
    await loadData();
  } catch (err) {
    $('#material-error').textContent = err.message;
    $('#material-error').classList.remove('hidden');
  }
}));


$('#btn-sync').addEventListener('click', async () => {
  if (formSubmitting.has('sync')) return;
  formSubmitting.add('sync');
  $('#btn-sync').disabled = true;
  try {
    await loadData();
    if (OfflineSync.countPending()) showToast('Ainda há alterações aguardando sincronização.', 'warning');
    else showToast('Alterações sincronizadas.', 'success');
  } finally {
    formSubmitting.delete('sync');
    $('#btn-sync').disabled = false;
  }
});
window.addEventListener('online', () => {
  updateNetworkUI();
  if (!document.hidden) {
    loadData();
    if ($('#tab-expansao').classList.contains('active')) refreshExpansion();
    if (!sseSource) connectRealtime();
  }
});
window.addEventListener('offline', () => {
  updateNetworkUI();
  disconnectRealtime();
});
window.addEventListener('storage', (event) => {
  if (event.key === 'smoti_token' && !event.newValue && state.token) logout();
});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && !state.liveConnected) connectRealtime();
  updateTracking();
  renderLiveMap();
});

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
  const wrapper = input.closest('.autocomplete-wrap');

  const renderMatches = () => {
    const q = norm(input.value.trim());
    const unique = Array.from(new Set(getOptions().filter(Boolean))).sort();
    const matches = (q ? unique.filter((s) => norm(s).includes(q)) : unique).slice(0, 8);
    if (!matches.length) {
      list.classList.add('hidden');
      return;
    }
    list.innerHTML = matches.map((m) => `<button type="button" class="autocomplete-item">${esc(m)}</button>`).join('');
    list.classList.remove('hidden');
  };

  input.addEventListener('input', renderMatches);
  input.addEventListener('focus', renderMatches);
  wrapper.addEventListener('focusout', (event) => {
    if (!wrapper.contains(event.relatedTarget)) list.classList.add('hidden');
  });
  wrapper.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || list.classList.contains('hidden')) return;
    event.stopPropagation();
    event.preventDefault();
    input.focus();
    list.classList.add('hidden');
  });
  list.addEventListener('mousedown', (event) => event.preventDefault());
  list.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    input.value = button.textContent;
    input.focus();
    list.classList.add('hidden');
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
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
        .map((a) => `<option value="${esc(a.id)}" data-cid="${esc(a.client_id)}">${esc(a.code)} — ${esc(a.name)}</option>`)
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
  // Depois de escolher a rua e o sistema preencher bairro/local mapeado sozinho,
  // já pula o foco pro campo de número/referência — não precisa clicar.
  $('#ticket-address').focus();
});

if (state.token && state.user) {
  enterApp();
} else if (!$('#login-form').contains(document.activeElement)) {
  flyLogo($('#login-logo'), null, { duration: 760, coverPage: true, revealForm: true });
}
