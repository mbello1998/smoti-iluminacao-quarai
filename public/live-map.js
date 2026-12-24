window.LiveMap = (() => {
  const center = [-30.3872, -56.4514];
  const assetMarkers = new Map();
  const ticketMarkers = new Map();
  const technicianMarkers = new Map();
  const types = { poste: 'Poste', predio_prefeitura: 'Prédio da Prefeitura', casa_populacao: 'Casa popular' };
  let map;
  let assetLayer;
  let ticketLayer;
  let technicianLayer;
  let mappedStreets = [];
  let assetSignature;
  let mapLoading;
  let ticketView;
  let pickerMap;
  let deviceLayers;
  let devicePosition;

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
  let leaflet;
  function loadLeaflet() {
    stylesheet ||= loadResource('link', { rel: 'stylesheet', href: '/vendor/leaflet-1.9.4/leaflet.css' }).catch((error) => {
      stylesheet = undefined;
      throw error;
    });
    leaflet ||= loadResource('script', { src: '/vendor/leaflet-1.9.4/leaflet.js' }).catch((error) => {
      leaflet = undefined;
      throw error;
    });
    return Promise.all([stylesheet, leaflet]);
  }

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
    mapLoading = loadLeaflet().then(() => {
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
    addTiles(map);
    const updateReference = () => {
      const { lat, lng } = map.getCenter();
      const query = new URLSearchParams({ api: '1', map_action: 'map', center: `${lat.toFixed(6)},${lng.toFixed(6)}`, zoom: String(map.getZoom()) });
      document.getElementById('map-external-reference').href = `https://www.google.com/maps/@?${query}`;
    };
    updateReference();
    map.on('moveend', updateReference);
    assetLayer = L.layerGroup().addTo(map);
    ticketLayer = L.layerGroup().addTo(map);
    deviceLayers = L.layerGroup().addTo(map);
    technicianLayer = L.layerGroup().addTo(map);
    drawDevicePosition();
    map.on('zoomend', drawTicketMarkers);
    map.on('click', ({ latlng }) => onMapClick(latlng));
    map.on('popupopen', ({ popup: opened }) => {
      opened.getElement()?.querySelector('.leaflet-popup-close-button')?.setAttribute('aria-label', 'Fechar informações do mapa');
    });
  }

  function addTiles(target) {
    target.attributionControl.setPrefix(false);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '<a href="https://www.openstreetmap.org/copyright">&copy; OpenStreetMap</a>'
    }).addTo(target);
  }

  async function openPicker(container, point, onPick) {
    await loadLeaflet();
    if (!container.getClientRects().length) return false;
    if (!pickerMap) {
      const location = point && validPoint(point.lat, point.lng) ? [point.lat, point.lng] : center;
      pickerMap = L.map(container, { zoomControl: false, scrollWheelZoom: false }).setView(location, 16);
      addTiles(pickerMap);
      pickerMap.on('click', ({ latlng }) => onPick(latlng));
    }
    return true;
  }

  function closePicker() {
    pickerMap?.remove();
    pickerMap = undefined;
  }

  function drawDevicePosition() {
    if (!deviceLayers) return;
    deviceLayers.clearLayers();
    if (!devicePosition) return;
    const { lat, lng, accuracy, recenter } = devicePosition;
    const coordinates = [lat, lng];
    if (Number.isFinite(accuracy) && accuracy > 0) {
      L.circle(coordinates, { radius: accuracy, interactive: false, className: 'map-device-radius' }).addTo(deviceLayers);
    }
    L.circleMarker(coordinates, { radius: 7, interactive: false, className: 'map-device-dot' }).addTo(deviceLayers);
    if (recenter) map.setView(coordinates, accuracy > 80 ? 15 : 17, { animate: false });
    devicePosition.recenter = false;
  }

  function setDevicePosition(point) {
    devicePosition = point ? { ...point, recenter: true } : undefined;
    drawDevicePosition();
  }

  function validPoint(lat, lng) {
    return lat != null && lng != null && lat !== '' && lng !== '' && Math.abs(Number(lat)) <= 90 && Math.abs(Number(lng)) <= 180;
  }

  function isStreetReference(asset) {
    return asset.type === 'poste' && asset.pole_count == null;
  }

  function streetName(asset) {
    const text = (asset.address || asset.name || '').trim();
    return text.split(/,|\s+(?:n[º°]\s*)\d+/i)[0].trim();
  }

  function groupAssets(assets) {
    const rows = [];
    const byStreet = new Map();
    for (const asset of assets) {
      const key = asset.type === 'poste' && streetName(asset).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
      if (!key) {
        rows.push({ asset, ids: [asset.id] });
        continue;
      }
      const existing = byStreet.get(key);
      if (!existing) {
        const row = { asset, ids: [asset.id] };
        byStreet.set(key, row);
        rows.push(row);
        continue;
      }
      existing.ids.push(asset.id);
      if (asset.pole_count != null && (isStreetReference(existing.asset)
        || String(asset.updated_at || '') > String(existing.asset.updated_at || ''))) {
        existing.asset = asset;
      }
    }
    return rows;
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

  function googleSearch(query) {
    return `https://www.google.com/maps/search/?${new URLSearchParams({ api: '1', query })}`;
  }

  function renderAssets(assets, visible) {
    mappedStreets = assets.filter((asset) => asset.address?.trim() && validPoint(asset.lat, asset.lng));
    if (!assetLayer) return;
    const signature = JSON.stringify(visible);
    if (signature === assetSignature) return;
    assetSignature = signature;
    assetLayer.clearLayers();
    assetMarkers.clear();
    for (const { asset, ids } of visible) {
      const reference = isStreetReference(asset);
      const marker = L.circleMarker([asset.lat, asset.lng], {
        radius: reference ? 6 : 8,
        className: `map-asset-marker map-asset-${reference ? 'reference' : asset.type}${asset.status === 'defeito' ? ' map-asset-defective' : ''}`,
        bubblingMouseEvents: false
      });
      marker.bindPopup(() => {
        const notes = reference || (asset.type === 'predio_prefeitura' && asset.source_url) ? '' : asset.notes;
        const details = popup([asset.code, asset.name].filter(Boolean).join(' · '), [
          reference ? 'Via a vistoriar · postes a conferir' : asset.type === 'poste' ? `${asset.pole_count} ${asset.pole_count === 1 ? 'poste contado' : 'postes contados'}` : types[asset.type],
          asset.address, asset.neighborhood, asset.location_verified_at ? 'Local confirmado em atendimento' : '', notes
        ]);
        const link = document.createElement('a');
        link.className = 'btn btn-ghost btn-sm map-asset-google';
        link.textContent = 'Local no Google Maps';
        link.href = googleSearch(`${asset.lat},${asset.lng}`);
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        details.append(link);
        return details;
      });
      marker.addTo(assetLayer);
      for (const id of ids.filter(Boolean)) assetMarkers.set(Number(id), marker);
    }
  }

  function fitAssets(rows) {
    if (!map || !rows.length) return;
    map.fitBounds(rows.map(({ asset }) => [asset.lat, asset.lng]), {
      padding: [28, 28], maxZoom: 16, animate: false
    });
    if (rows.length === 1) assetMarkers.get(Number(rows[0].asset.id))?.openPopup();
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
    const items = [];
    for (const ticket of tickets) {
      if (!ticket.id && !ticket.client_id) continue;
      const key = String(ticket.id || ticket.client_id);
      const asset = ticket.asset_id ? byId.get(Number(ticket.asset_id))
        : ticket.asset_client_id ? byClientId.get(ticket.asset_client_id) : null;
      const point = validPoint(ticket.lat, ticket.lng) ? ticket : asset;
      if (!point || !validPoint(point.lat, point.lng)) continue;
      items.push({ key, ticket, point });
    }
    ticketView = { items, select, activeKey };
    drawTicketMarkers();
  }

  function drawTicketMarkers() {
    if (!ticketView) return;
    const markerSpacing = 48;
    const cells = new Map();
    const groups = [];
    for (const item of ticketView.items) {
      const coordinates = [item.point.lat, item.point.lng];
      const projected = map.project(coordinates);
      const x = Math.floor(projected.x / markerSpacing);
      const y = Math.floor(projected.y / markerSpacing);
      let group;
      for (let dx = -1; dx <= 1 && !group; dx++) {
        for (let dy = -1; dy <= 1 && !group; dy++) {
          group = cells.get(`${x + dx},${y + dy}`)?.find((candidate) =>
            Math.max(Math.abs(candidate.projected.x - projected.x), Math.abs(candidate.projected.y - projected.y)) < markerSpacing);
        }
      }
      if (!group) {
        group = { coordinates, projected, items: [] };
        const key = `${x},${y}`;
        const nearby = cells.get(key) || [];
        nearby.push(group);
        cells.set(key, nearby);
        groups.push(group);
      }
      group.items.push(item);
    }
    const visible = new Set();
    for (const group of groups) {
      const keys = group.items.map(({ key }) => key);
      const key = [...keys].sort().join('|');
      visible.add(key);
      let entry = ticketMarkers.get(key);
      if (!entry) {
        const marker = L.marker(group.coordinates, {
          icon: L.divIcon({ className: 'map-ticket-marker', iconSize: [44, 44], iconAnchor: [22, 36] }),
          bubblingMouseEvents: false
        }).addTo(ticketLayer);
        const select = () => ticketView.select(ticketMarkers.get(key).keys);
        marker.on('click', select);
        marker.getElement().addEventListener('keydown', (event) => {
          if (event.key !== ' ') return;
          event.preventDefault();
          event.stopPropagation();
          select();
        });
        entry = { marker, keys };
        ticketMarkers.set(key, entry);
      } else if (!entry.marker.getLatLng().equals(group.coordinates)) {
        entry.marker.setLatLng(group.coordinates);
      }
      const element = entry.marker.getElement();
      const status = group.items[0].ticket.status;
      element.dataset.status = group.items.every(({ ticket }) => ticket.status === status) ? status : 'mixed';
      element.dataset.ticketKeys = keys.join(' ');
      element.textContent = keys.length > 1 ? String(keys.length) : '';
      element.setAttribute('aria-label', keys.length > 1 ? `${keys.length} chamados próximos` : `Chamado: ${group.items[0].ticket.title}`);
      element.setAttribute('aria-controls', 'map-ticket');
      element.setAttribute('aria-pressed', String(keys.includes(ticketView.activeKey)));
    }
    for (const [key, { marker }] of ticketMarkers) {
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
        marker = L.circleMarker(location, {
          radius: 10, className: 'map-technician-position', bubblingMouseEvents: false
        });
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
    fitAssets,
    googleSearch,
    renderTickets,
    renderTeam,
    validPoint,
    isStreetReference,
    groupAssets,
    setDevicePosition,
    openPicker,
    closePicker,
    pickerCenter: () => pickerMap?.getCenter(),
    focusTicket: (key) => [...ticketMarkers.values()].find((entry) => entry.keys.includes(key))?.marker.getElement().focus({ preventScroll: true }),
    focusAsset: (id) => focusMarker(assetMarkers.get(Number(id))),
    resize: () => map?.invalidateSize()
  };
})();
