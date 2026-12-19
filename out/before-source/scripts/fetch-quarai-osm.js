const fs = require('fs');
const path = require('path');

const OVERPASS_URL = 'https://overpass-api.de/api/interpreter';

const QUERY = `
[out:json][timeout:45];
area["name"="Quaraí"]["admin_level"="8"]->.q;
(
  way["highway"]["name"](area.q);
  nwr["place"~"suburb|neighbourhood|quarter"](area.q);
  nwr["amenity"~"townhall|school|clinic|hospital|community_centre|public_building|library|social_facility"](area.q);
  nwr["office"="government"](area.q);
);
out center;
`;

function dist2(lat1, lng1, lat2, lng2) {
  const dLat = lat1 - lat2;
  const dLng = lng1 - lng2;
  return dLat * dLat + dLng * dLng;
}

async function main() {
  console.log('Consultando OpenStreetMap Overpass API para Quaraí/RS...');
  const res = await fetch(OVERPASS_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Accept': 'application/json',
      'User-Agent': 'SMOTI-Quarai-Iluminacao/1.0'
    },
    body: 'data=' + encodeURIComponent(QUERY)
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();

  const streetsMap = new Map();
  const neighborhoods = [];
  const buildings = [];
  const seenBuildings = new Set();

  for (const el of data.elements || []) {
    const tags = el.tags || {};
    const lat = el.lat ?? el.center?.lat;
    const lng = el.lon ?? el.center?.lon;
    if (!lat || !lng) continue;

    if (tags.place && /suburb|neighbourhood|quarter/.test(tags.place) && tags.name) {
      neighborhoods.push({ name: tags.name.trim(), lat, lng });
    } else if (tags.highway && tags.name) {
      const key = tags.name.trim().toLowerCase();
      if (!streetsMap.has(key)) {
        streetsMap.set(key, {
          name: tags.name.trim(),
          suburb: tags['addr:suburb'] || '',
          lat,
          lng
        });
      }
    } else if (tags.amenity || tags.office) {
      const bName = (tags.name || tags.amenity || tags.office || 'Prédio Público').trim();
      const bKey = bName.toLowerCase();
      if (!seenBuildings.has(bKey)) {
        seenBuildings.add(bKey);
        buildings.push({
          name: bName,
          address: tags['addr:street'] ? `${tags['addr:street']}${tags['addr:housenumber'] ? ', ' + tags['addr:housenumber'] : ''}` : '',
          lat,
          lng,
          notes: tags.amenity || tags.office || ''
        });
      }
    }
  }

  const findNeighborhood = (lat, lng, explicit) => {
    if (explicit) return explicit;
    if (!neighborhoods.length) return 'Centro';
    let best = neighborhoods[0];
    let bestD = dist2(lat, lng, best.lat, best.lng);
    for (let i = 1; i < neighborhoods.length; i++) {
      const d = dist2(lat, lng, neighborhoods[i].lat, neighborhoods[i].lng);
      if (d < bestD) {
        best = neighborhoods[i];
        bestD = d;
      }
    }
    return best.name;
  };

  const assets = [];
  let pIdx = 1;
  for (const s of streetsMap.values()) {
    assets.push({
      client_id: `seed-rua-${pIdx}`,
      type: 'poste',
      code: `R-${String(pIdx).padStart(3, '0')}`,
      name: s.name,
      address: s.name,
      neighborhood: findNeighborhood(s.lat, s.lng, s.suburb),
      lat: s.lat,
      lng: s.lng,
      status: 'ativo',
      notes: 'Rua mapeada via OpenStreetMap'
    });
    pIdx++;
  }

  let bIdx = 1;
  for (const b of buildings) {
    assets.push({
      client_id: `seed-pref-${bIdx}`,
      type: 'predio_prefeitura',
      code: `PREF-${String(bIdx).padStart(2, '0')}`,
      name: b.name,
      address: b.address,
      neighborhood: 'Quaraí',
      lat: b.lat,
      lng: b.lng,
      status: 'ativo',
      notes: `Prédio público (${b.notes})`
    });
    bIdx++;
  }

  const outPath = path.join(__dirname, '..', 'src', 'seed-assets.json');
  fs.writeFileSync(outPath, JSON.stringify(assets, null, 2));
  console.log(`Salvo ${streetsMap.size} ruas e ${buildings.length} prédios públicos em src/seed-assets.json (total: ${assets.length})`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
