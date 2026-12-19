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
  if (!res.ok) {
    const error = new Error(data.error || 'Erro na requisição');
    error.status = res.status;
    throw error;
  }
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

function renderTickets() {
  const container = $('#tickets-list');
  const activeSummary = container.contains(document.activeElement) ? document.activeElement.closest('summary') : null;
  const focusedDisclosure = activeSummary?.parentElement.dataset.ticketDisclosure;
  const expanded = new Set(Array.from(container.querySelectorAll('details[open]'), (detail) => detail.dataset.ticketDisclosure));
  const filtered = state.tickets.filter((t) => state.filter === 'todos' || t.status === state.filter);

  if (!filtered.length) {
    container.innerHTML = '<p class="card-meta">Nenhum chamado encontrado.</p>';
    return;
  }

  container.innerHTML = filtered
    .map((t) => {
      const canStart = t.status === 'aberto';
      const canFinish = t.status === 'em_andamento';
      const key = t.id || t.client_id;
      const detailsKey = `details-${key}`;
      const materialsKey = `materials-${key}`;
      const materials = ticketMaterialRows(t);
      const address = t.address || t.asset_address;
      const location = t.asset_name || t.asset_code || 'Local não vinculado';
      const reporter = t.reported_by_type === 'secretario' ? 'Secretário/Prefeitura' : 'População';
      const priority = { alta: 'Alta', media: 'Média', baixa: 'Baixa', normal: 'Normal', urgente: 'Urgente' }[t.priority] || t.priority;
      return `
        <article class="card ticket-card" data-status="${esc(t.status)}">
          <div class="ticket-card-top">
            <span class="ticket-number">${esc(ticketNumberLabel(t))}</span>
            <span class="badge badge-${esc(t.status)}">${statusLabel(t.status)}</span>
          </div>
          <h3 class="card-title">${esc(t.title)}</h3>
          <p class="ticket-location">${esc(address || location)}</p>
          ${priority ? `<p class="ticket-priority" data-priority="${esc(t.priority)}">Prioridade <strong>${esc(priority)}</strong></p>` : ''}
          <div class="ticket-links">
            <details data-ticket-disclosure="${esc(detailsKey)}"${expanded.has(detailsKey) ? ' open' : ''}>
              <summary>Detalhes do chamado</summary>
              <div class="ticket-disclosure-body">
                ${address && location !== address ? `<p><strong>Local</strong> ${esc(location)}${t.asset_name && t.asset_code ? ` · ${esc(t.asset_code)}` : ''}</p>` : ''}
                ${t.description ? `<p>${esc(t.description)}</p>` : ''}
                <p><strong>Técnico</strong> ${esc(t.assigned_name || 'Não atribuído')}</p>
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
          ${canStart || canFinish ? `<div class="card-actions ticket-actions">
            ${canStart ? `<button type="button" class="btn btn-primary btn-sm" data-ticket-cid="${esc(t.client_id)}" onclick="startTicket(${t.id || 'null'}, this.dataset.ticketCid)">Iniciar atendimento</button>` : ''}
            ${canFinish ? `<button type="button" class="btn btn-positive btn-sm" data-dialog-origin="concluir-${esc(key)}" data-ticket-cid="${esc(t.client_id)}" onclick="openResolveModal(${t.id || 'null'}, this.dataset.ticketCid, this)">Concluir + Foto</button>` : ''}
            ${t.id ? `<button type="button" class="btn btn-danger btn-sm" data-dialog-origin="recusar-${t.id}" onclick="openRejectModal(${t.id}, this)">Recusar</button>` : ''}
          </div>` : ''}
        </article>
      `;
    })
    .join('');
  if (focusedDisclosure) {
    container.querySelector(`[data-ticket-disclosure="${CSS.escape(focusedDisclosure)}"] summary`)?.focus({ preventScroll: true });
  }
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
        ${isManager() && a.id ? `<div class="card-actions"><button type="button" class="btn btn-sm btn-edit" data-dialog-origin="asset-${a.id}" onclick="openAssetEdit(${a.id}, this)">${editIcon} Editar Mapeamento</button></div>` : ''}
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
          <button type="button" class="btn btn-sm btn-edit" data-dialog-origin="tecnico-${t.id}" onclick="openTecnicoModal(${t.id}, this)">${editIcon} Editar</button>
          ${statusButton('technicians', t)}
        </div>
      </article>
    `
    )
    .join('');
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
  const status = $('#catalog-status').value;
  const stock = $('#catalog-stock').value;
  const materials = state.materials.map((item) => ({
    item,
    active: item.active !== false,
    availability: catalogStockState(item.stock_quantity)
  }));
  const filtered = materials.filter(({ item, active, availability }) => (
    (!status || active === (status === 'active')) &&
    (!stock || stock === availability) &&
    (!query || foldSearchText(`${item.name} ${item.unit || ''}`).includes(query))
  ));

  $('#catalog-total').textContent = materials.length;
  $('#catalog-active').textContent = materials.filter(({ active }) => active).length;
  $('#catalog-out').textContent = materials.filter(({ availability }) => availability === 'out').length;
  const count = filtered.length;
  $('#catalog-count').textContent = `${count} ${count === 1 ? 'material exibido' : 'materiais exibidos'}`;
  $('#catalog-reset').classList.toggle('hidden', !(query || status || stock));
  const empty = $('#catalog-empty');
  empty.classList.toggle('hidden', count > 0);
  empty.textContent = materials.length
    ? 'Nenhum material corresponde à busca e aos filtros.'
    : 'Nenhum material cadastrado. Use “Novo material” para adicionar o primeiro item.';

  $('#materiais-list').innerHTML = filtered.map(({ item: m, active, availability }) => {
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
  }).join('');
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
    tbody.innerHTML = '<tr><td colspan="11" class="card-meta">Nenhum chamado encontrado.</td></tr>';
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
        <td><strong>${esc(t.title)}</strong><br/><span class="card-meta">${statusLabel(t.status)}</span>${t.last_edited_name ? `<br/><span class="edited-tag">editado por ${esc(t.last_edited_name)} em ${fmt(t.last_edited_at)}</span>` : ''}</td>
        <td>${esc(t.asset_code ? `[${t.asset_code}] ` : '')}${esc(t.asset_name || t.address || '—')}</td>
        <td>${reportedLabel}${t.reported_by_name ? `<br/>${esc(t.reported_by_name)}` : ''}</td>
        <td>${esc(t.assigned_name || '—')}</td>
        <td>${esc(t.materials_used || '—')}</td>
        <td>${fmt(t.created_at)}</td>
        <td>${fmt(t.completed_at)}</td>
        <td>${t.photo_before ? `<img class="report-thumb" src="${t.photo_before}" alt="Foto do chamado" onclick="openLightbox('${t.photo_before}')" />` : '—'}</td>
        <td>${t.photo_after ? `<img class="report-thumb" src="${t.photo_after}" alt="Foto da resolução" onclick="openLightbox('${t.photo_after}')" />` : '—'}</td>
        <td>${t.id ? `<button type="button" class="btn btn-sm btn-edit" data-dialog-origin="chamado-${t.id}" onclick="openReportEditModal(${t.id}, this)">${editIcon} Editar</button>` : '—'}</td>
      </tr>
    `;
    })
    .join('');
}

function renderAll() {
  const focusedOrigin = document.activeElement?.dataset.dialogOrigin;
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
  if (focusedOrigin) (findDialogOrigin(focusedOrigin) || $('.tab.active'))?.focus({ preventScroll: true });
}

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

function openAssetModal(lat = QUARAI_COORDS[0], lng = QUARAI_COORDS[1], asset = null, trigger) {
  $('#asset-error').classList.add('hidden');
  $('#asset-edit-cid').value = asset ? asset.client_id || '' : '';
  $('#asset-edit-id').value = asset ? asset.id || '' : '';
  $('#modal-asset-title').textContent = asset ? `Editar Ponto — ${asset.code}` : 'Cadastrar Ponto no Mapa';
  $('#btn-save-asset').textContent = asset ? 'Salvar Alterações' : 'Salvar Ponto';
  $('#asset-type').value = asset ? asset.type : 'poste';
  $('#asset-code').value = asset ? asset.code : '';
  $('#asset-name').value = asset ? asset.name : '';
  $('#asset-address').value = asset ? asset.address || '' : '';
  $('#asset-neighborhood').value = asset ? asset.neighborhood || '' : '';
  $('#asset-status').value = asset ? asset.status : 'ativo';
  $('#asset-notes').value = asset ? asset.notes || '' : '';
  $('#asset-lat').value = Number(lat).toFixed(6);
  $('#asset-lng').value = Number(lng).toFixed(6);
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
        <label class="mat-quantity hidden">
          <span>Quantidade${m.unit ? ` (${esc(m.unit)})` : ''}</span>
          <input type="number" class="mat-qty" aria-label="Quantidade de ${esc(m.name)}${m.unit ? ` (${esc(m.unit)})` : ''}" min="0.01" step="0.01" value="1" disabled />
        </label>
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
  $('#resolve-ticket-id').value = id || '';
  $('#resolve-ticket-cid').value = cid || '';
  const ticket = state.tickets.find((t) => (id && t.id === id) || (cid && t.client_id === cid));
  $('#resolve-ticket-number').textContent = ticket ? ticketNumberLabel(ticket) : '';
  $('#resolve-notes').value = '';
  $('#resolve-materials-extra').value = '';
  $('#resolve-materials-search').value = '';
  renderMaterialsGrid();
  $('#resolve-photo').value = '';
  $('#resolve-preview').classList.add('hidden');
  $('#resolve-photo-label').textContent = 'Toque para tirar ou escolher uma foto';
  $('#resolve-photo').closest('.photo-drop').classList.remove('has-file');
  state.compressedPhoto = '';
  $('#resolve-error').classList.add('hidden');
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
  const token = state.token;
  // ATUALIZAÇÃO OTIMISTA: o atraso que existia era o "await getGPS()" travando a tela
  // por até 6s antes de qualquer coisa acontecer. Agora a tela muda PRIMEIRO (instantâneo,
  // é só re-render local), e o GPS + o envio pro servidor rodam depois, em segundo plano.
  const target = state.tickets.find((t) => (id && t.id === id) || (cid && t.client_id === cid));
  if (target) {
    target.status = 'em_andamento';
    target.started_at = target.started_at || new Date().toISOString();
  }
  renderAll();

  const gps = await getGPS();
  if (state.token !== token) return;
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
      showToast(`Atendimento iniciado no chamado #${id}.`, 'success');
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
  if (target) Object.assign(target, payload);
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
function scheduleRealtimeReload() {
  clearTimeout(sseReloadTimer);
  sseReloadTimer = setTimeout(() => loadData(), 400);
}
function connectRealtime() {
  if (sseSource) sseSource.close();
  if (!state.token) return;
  sseSource = new EventSource(`/api/events?token=${encodeURIComponent(state.token)}`);
  ['tickets', 'assets', 'materials', 'team'].forEach((evt) => {
    sseSource.addEventListener(evt, scheduleRealtimeReload);
  });
  sseSource.onerror = () => {
    // EventSource já tenta reconectar sozinho (é nativo do navegador); não precisa de lógica extra aqui.
  };
}
function disconnectRealtime() {
  if (sseSource) {
    sseSource.close();
    sseSource = null;
  }
  clearTimeout(sseReloadTimer);
}

const motionPreference = matchMedia('(prefers-reduced-motion: reduce)');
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
  disconnectRealtime();
  $('#app-shell').classList.add('hidden');
  $('#login-screen').classList.remove('hidden');
}

function enterApp(origin) {
  finishLogoFlight?.();
  $('#login-screen').classList.add('hidden');
  $('#app-shell').classList.remove('hidden');
  $('#user-badge').textContent = `${state.user.name} (${roleLabel(state.user.role)})`;
  $$('.manager-only').forEach((el) => el.classList.toggle('hidden', !isManager()));
  if ($('.tab.active').classList.contains('hidden')) selectPanel($('#aba-mapa'), false);
  if (origin) flyLogo($('#header-logo'), origin);
  initMap();
  setTimeout(() => state.map && state.map.invalidateSize(), 150);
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
  panelFade?.cancel();

  if (fade && !motionPreference.matches) {
    panelFade = next.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 190, easing: 'ease-out' });
  }
  if (button.dataset.tab === 'mapa' && state.map) {
    requestAnimationFrame(() => {
      if (next.classList.contains('active')) state.map.invalidateSize();
    });
  }
}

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

$$('.pill').forEach((pill) => {
  pill.addEventListener('click', () => {
    $$('.pill').forEach((p) => {
      p.classList.toggle('active', p === pill);
      p.setAttribute('aria-pressed', String(p === pill));
    });
    state.filter = pill.dataset.filter;
    renderTickets();
  });
});

$('#asset-search').addEventListener('input', (e) => {
  state.search = e.target.value;
  renderAssets();
});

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
$('#btn-add-pin-gps').addEventListener('click', async (event) => {
  const button = event.currentTarget;
  button.disabled = true;
  try {
    const gps = await getGPS();
    if (!button.getClientRects().length || !isManager() || originDialog) return;
    openAssetModal(gps?.lat, gps?.lng, null, button);
    if (!gps) showToast('GPS indisponível. Confira as coordenadas antes de salvar.', 'warning');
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
    if (!gps) {
      showToast('Não foi possível obter a localização.', 'warning');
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
  const next = (Number.isFinite(current) ? current : 0) + direction * coordinateIncrement;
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
    lat: Number($('#asset-lat').value),
    lng: Number($('#asset-lng').value),
    status: $('#asset-status').value,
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
  const { materials_used, materials_detail } = collectResolveMaterials();

  const payload = {
    id: id ? Number(id) : undefined,
    client_id: cid || undefined,
    status: 'concluido',
    resolution_notes: $('#resolve-notes').value.trim(),
    materials_used,
    materials_detail,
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
    Object.assign(target, payload, { completed_at: new Date().toISOString() });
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
    if (OfflineSync.getQueue().length) showToast('Ainda há alterações aguardando sincronização.', 'warning');
    else showToast('Alterações sincronizadas.', 'success');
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
  // Depois de escolher a rua e o sistema preencher bairro/local mapeado sozinho,
  // já pula o foco pro campo de número/referência — não precisa clicar.
  $('#ticket-address').focus();
});

if (state.token && state.user) {
  enterApp();
} else if (!$('#login-form').contains(document.activeElement)) {
  flyLogo($('#login-logo'), null, { duration: 760, coverPage: true, revealForm: true });
}
