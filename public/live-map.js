window.LiveMap = (() => {
  const center = [-30.3872, -56.4514];
  const assetMarkers = new Map();
  const ticketMarkers = new Map();
  const technicianMarkers = new Map();
  const palette = { poste: '#f5a623', predio_prefeitura: '#45c7c0', casa_populacao: '#a78bfa' };
  const types = { poste: 'Poste', predio_prefeitura: 'Prédio da Prefeitura', casa_populacao: 'Casa popular' };
  let map;
  let assetLayer;
  let ticketLayer;
  let technicianLayer;
  let mappedStreets = [];
  let assetSignature;
  let mapLoading;

  function loadResource(tag, attributes) {
    return new Promise((resolve, reject) => {
      const element = Object.assign(document.createElement(tag), attributes);
      element.onload = resolve;
      element.onerror = () => {
        element.remove();
        reject(new Error('Falha ao carregar o mapa'));
      };
      document.head.append(element);
    });
  }

  let stylesheet;
  function init(onMapClick, shouldLoad) {
    if (map || mapLoading) return mapLoading || true;
    const status = document.getElementById('map-load-status');
    const button = document.getElementById('map-load');
    if (!shouldLoad) {
      status.textContent = 'Carregue o mapa quando precisar consultar os pontos.';
      button.classList.remove('hidden');
      return false;
    }
    status.textContent = 'Carregando mapa…';
    const restoreFocus = document.activeElement === button;
    button.disabled = true;
    const base = '/vendor/leaflet-1.9.4';
    stylesheet ||= loadResource('link', { rel: 'stylesheet', href: `${base}/leaflet.css` }).catch((error) => {
      stylesheet = undefined;
      throw error;
    });
    mapLoading = Promise.all([
      stylesheet,
      window.L || loadResource('script', { src: `${base}/leaflet.js` })
    ]).then(() => {
      createMap(onMapClick);
      document.getElementById('map-loading').remove();
      if (restoreFocus && document.activeElement === document.body) {
        map.getContainer().focus({ preventScroll: true });
      }
      return true;
    }).catch(() => {
      status.textContent = 'Não foi possível carregar o mapa. Verifique sua conexão e tente novamente.';
      button.classList.remove('hidden');
      button.disabled = false;
      if (restoreFocus && document.activeElement === document.body) button.focus({ preventScroll: true });
      return false;
    }).finally(() => { mapLoading = undefined; });
    return mapLoading;
  }

  function createMap(onMapClick) {
    map = L.map('map', { zoomControl: false }).setView(center, 14);
    const zoom = L.control.zoom({ zoomInTitle: 'Aproximar mapa', zoomOutTitle: 'Afastar mapa' }).addTo(map);
    const zoomControls = document.getElementById('map-zoom-controls');
    zoomControls.append(zoom.getContainer());
    zoomControls.classList.remove('hidden');
    map.attributionControl.setPrefix(false);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '<a href="https://www.openstreetmap.org/copyright">&copy; OpenStreetMap</a>'
    }).addTo(map);
    assetLayer = L.layerGroup().addTo(map);
    ticketLayer = L.layerGroup().addTo(map);
    technicianLayer = L.layerGroup().addTo(map);
    map.on('click', ({ latlng }) => onMapClick(latlng));
    map.on('popupopen', ({ popup: opened }) => {
      opened.getElement()?.querySelector('.leaflet-popup-close-button')?.setAttribute('aria-label', 'Fechar informações do mapa');
    });
  }

  function validPoint(lat, lng) {
    return lat != null && lng != null && lat !== '' && lng !== '' && Math.abs(Number(lat)) <= 90 && Math.abs(Number(lng)) <= 180;
  }

  function popup(title, lines) {
    const content = document.createElement('div');
    const heading = document.createElement('strong');
    heading.textContent = title;
    content.append(heading);
    for (const line of lines.filter(Boolean)) {
      const row = document.createElement('div');
      row.textContent = line;
      content.append(row);
    }
    return content;
  }

  function renderAssets(assets) {
    const signature = JSON.stringify(assets.map((asset) => [asset.id, asset.lat, asset.lng, asset.type, asset.status, asset.address, asset.code, asset.name, asset.neighborhood, asset.notes]));
    if (signature === assetSignature) return;
    mappedStreets = assets.filter((asset) => asset.address?.trim() && validPoint(asset.lat, asset.lng));
    if (!assetLayer) return;
    assetSignature = signature;
    assetLayer.clearLayers();
    assetMarkers.clear();
    for (const asset of assets) {
      if (!validPoint(asset.lat, asset.lng)) continue;
      const marker = L.circleMarker([asset.lat, asset.lng], {
        radius: 7,
        fillColor: palette[asset.type] || palette.poste,
        color: asset.status === 'defeito' ? '#f2555f' : '#0a0f1c',
        weight: 2,
        fillOpacity: 0.92,
        bubblingMouseEvents: false
      });
      marker.bindPopup(popup([asset.code, asset.name].filter(Boolean).join(' · '), [types[asset.type], asset.address, asset.neighborhood, asset.notes]));
      marker.addTo(assetLayer);
      if (asset.id) assetMarkers.set(Number(asset.id), marker);
    }
  }

  function nearbyStreet(position) {
    if (position.accuracy > 65) return '';
    const longitudeScale = Math.cos(position.lat * Math.PI / 180);
    let closest = null;
    let distance = 95;
    for (const asset of mappedStreets) {
      const meters = Math.hypot(asset.lat - position.lat, (asset.lng - position.lng) * longitudeScale) * 111_320;
      if (meters < distance) {
        distance = meters;
        closest = asset;
      }
    }
    const address = closest?.address.split(/[,—]|\s+n[º°]\s*/i)[0].trim();
    return address || '';
  }

  function renderTickets(tickets, assets, select, activeKey) {
    if (!ticketLayer) return;
    const byId = new Map(assets.map((asset) => [Number(asset.id), asset]));
    const byClientId = new Map(assets.map((asset) => [asset.client_id, asset]));
    const visible = new Set();
    for (const ticket of tickets) {
      if (!ticket.id && !ticket.client_id) continue;
      const key = String(ticket.id || ticket.client_id);
      const asset = ticket.asset_id ? byId.get(Number(ticket.asset_id))
        : ticket.asset_client_id ? byClientId.get(ticket.asset_client_id) : null;
      const point = validPoint(ticket.lat, ticket.lng) ? ticket : asset;
      if (!point || !validPoint(point.lat, point.lng)) continue;
      visible.add(key);
      let marker = ticketMarkers.get(key);
      if (!marker) {
        marker = L.marker([point.lat, point.lng], {
          icon: L.divIcon({ className: 'map-ticket-marker', iconSize: [44, 44], iconAnchor: [22, 36] }),
          bubblingMouseEvents: false
        }).addTo(ticketLayer);
        marker.on('click', () => select(key));
        marker.getElement().addEventListener('keydown', (event) => {
          if (event.key !== ' ') return;
          event.preventDefault();
          event.stopPropagation();
          select(key);
        });
        ticketMarkers.set(key, marker);
      } else if (!marker.getLatLng().equals([point.lat, point.lng])) {
        marker.setLatLng([point.lat, point.lng]);
      }
      const element = marker.getElement();
      element.dataset.status = ticket.status;
      element.setAttribute('aria-label', `Chamado: ${ticket.title}`);
      element.setAttribute('aria-controls', 'map-ticket');
      element.setAttribute('aria-pressed', String(key === activeKey));
    }
    for (const [key, marker] of ticketMarkers) {
      if (visible.has(key)) continue;
      ticketLayer.removeLayer(marker);
      ticketMarkers.delete(key);
    }
  }

  function focusMarker(marker) {
    if (!marker || !map) return;
    map.invalidateSize({ pan: false });
    map.setView(marker.getLatLng(), Math.max(map.getZoom(), 17), { animate: false });
    marker.openPopup();
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
    map.getContainer().scrollIntoView({ block: 'nearest', behavior: reducedMotion ? 'auto' : 'smooth' });
  }

  function syncTechnicianMarkers(online, positions, tickets) {
    const markers = new Map();
    for (const technician of online) {
      const position = positions.get(Number(technician.id));
      if (!position || !map) continue;
      const ticket = tickets.get(Number(position.ticketId));
      const location = [position.lat, position.lng];
      let marker = technicianMarkers.get(technician.id);
      if (!marker) {
        marker = L.circleMarker(location, { radius: 10, fillColor: '#35c57e', color: '#ffffff', weight: 3, fillOpacity: 1, bubblingMouseEvents: false });
        marker.addTo(technicianLayer);
      } else marker.setLatLng(location);
      marker.bringToFront();
      const street = nearbyStreet(position);
      const details = popup(technician.name, [
        `Chamado #${position.ticketId}${ticket?.title ? ` · ${ticket.title}` : ''}`,
        street ? `Próximo a ${street}` : 'Rua ainda não identificada',
        `GPS atualizado às ${new Date(position.updatedAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`
      ]);
      if (marker.getPopup()) marker.setPopupContent(details);
      else marker.bindPopup(details, { autoPanPaddingTopLeft: [60, 100], autoPanPaddingBottomRight: [12, 12] });
      markers.set(technician.id, marker);
    }
    for (const [id, marker] of technicianMarkers) {
      if (!markers.has(id)) technicianLayer.removeLayer(marker);
    }
    technicianMarkers.clear();
    for (const [id, marker] of markers) technicianMarkers.set(id, marker);
  }

  function renderTeam({ connection, online, positions, tickets }) {
    const status = document.getElementById('map-live-status');
    const count = document.getElementById('map-live-count');
    const list = document.getElementById('map-live-list');
    const message = document.getElementById('map-live-message');
    const sorted = [...online].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
    const ticketIndex = new Map(tickets.map((ticket) => [Number(ticket.id), ticket]));
    const activity = new Map([...ticketIndex].filter(([, ticket]) => ticket.status === 'em_andamento'));
    const onDuty = new Set([...activity.values()].map((ticket) => Number(ticket.assigned_to)));
    const current = new Map(positions.filter((position) => {
      const ticket = ticketIndex.get(Number(position.ticketId));
      return !ticket || (ticket.status === 'em_andamento' && Number(ticket.assigned_to) === Number(position.technicianId));
    }).map((position) => [Number(position.technicianId), position]));
    syncTechnicianMarkers(sorted, current, activity);

    const connected = connection === 'live';
    status.textContent = { live: 'Ao vivo', offline: 'Sem internet', retrying: 'Reconectando…', connecting: 'Conectando…' }[connection];
    status.classList.toggle('is-live', connected);
    count.textContent = connected ? String(sorted.length) : '–';
    message.textContent = {
      live: 'Nenhum técnico online agora.',
      offline: 'Conecte-se à internet para atualizar presença e GPS.',
      retrying: 'O servidor perdeu a conexão com esta tela. Tentando novamente.',
      connecting: 'Aguardando conexão para mostrar a equipe.'
    }[connection];
    document.getElementById('map-live-retry').classList.toggle('hidden', connection !== 'retrying');
    message.classList.toggle('hidden', connected && sorted.length > 0);
    const focused = list.contains(document.activeElement) ? document.activeElement.dataset.techMarker : '';
    list.replaceChildren(...sorted.map((technician) => {
      const position = current.get(Number(technician.id));
      const row = document.createElement('li');
      const name = document.createElement('strong');
      name.textContent = technician.name;
      const info = document.createElement('span');
      const street = position ? nearbyStreet(position) : '';
      info.textContent = position
        ? `#${position.ticketId} · ${street ? `Próximo a ${street}` : 'GPS disponível, rua ainda não identificada'}`
        : onDuty.has(Number(technician.id)) ? 'Em atendimento' : 'Online';
      row.append(name, info);
      if (position && technicianMarkers.has(technician.id)) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'btn btn-edit btn-sm';
        button.textContent = 'Mostrar no mapa';
        button.dataset.techMarker = technician.id;
        button.setAttribute('aria-label', `Mostrar no mapa · ${technician.name}`);
        button.addEventListener('click', () => focusMarker(technicianMarkers.get(technician.id)));
        row.append(button);
      }
      return row;
    }));
    if (focused) list.querySelector(`[data-tech-marker="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
  }

  return {
    center,
    init,
    renderAssets,
    renderTickets,
    renderTeam,
    focusTicket: (key) => ticketMarkers.get(key)?.getElement().focus({ preventScroll: true }),
    focusAsset: (id) => focusMarker(assetMarkers.get(Number(id))),
    resize: () => map?.invalidateSize()
  };
})();
