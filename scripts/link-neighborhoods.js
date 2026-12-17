const fs = require('fs');
const path = require('path');

const q = `
[out:json][timeout:25];
area["name"="Quaraí"]["admin_level"="8"]->.q;
nwr["place"~"suburb|neighbourhood|quarter"](area.q);
out center;
`;

fetch('https://overpass-api.de/api/interpreter', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/x-www-form-urlencoded',
    'Accept': 'application/json',
    'User-Agent': 'SMOTI-Quarai/1.0'
  },
  body: 'data=' + encodeURIComponent(q)
})
  .then((r) => r.json())
  .then((d) => {
    const hoods = (d.elements || [])
      .map((e) => ({ name: e.tags?.name, lat: e.lat ?? e.center?.lat, lng: e.lon ?? e.center?.lon }))
      .filter((h) => h.name && h.lat && h.lng);
    console.log('Bairros encontrados:', hoods.length, hoods.map((h) => h.name).join(', '));
    if (!hoods.length) return;
    const seedPath = path.join(__dirname, '..', 'src', 'seed-assets.json');
    const assets = JSON.parse(fs.readFileSync(seedPath, 'utf8'));
    for (const a of assets) {
      let best = hoods[0];
      let bestD = (a.lat - best.lat) ** 2 + (a.lng - best.lng) ** 2;
      for (const h of hoods) {
        const dist = (a.lat - h.lat) ** 2 + (a.lng - h.lng) ** 2;
        if (dist < bestD) {
          best = h;
          bestD = dist;
        }
      }
      a.neighborhood = best.name;
    }
    fs.writeFileSync(seedPath, JSON.stringify(assets, null, 2));
    console.log('Atualizado src/seed-assets.json com bairros reais!');
  })
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
