// Distancias por ruta real de manejo desde el punto de partida (nunca en línea recta).
//   - "google": Routes API computeRouteMatrix (si hay GOOGLE_MAPS_API_KEY).
//   - "osrm": servidor público de OSRM sobre OpenStreetMap (gratis, sin clave).

import { httpError } from './extract.js';

export function routingProvider() {
  return process.env.GOOGLE_MAPS_API_KEY ? 'google' : 'osrm';
}

const cache = new Map();
const ck = (o, d) => `${routingProvider()}|${o.lat.toFixed(5)},${o.lng.toFixed(5)}|${d.lat.toFixed(5)},${d.lng.toFixed(5)}`;

// Devuelve un array de km (o null si no hay ruta) en el mismo orden que `dests`.
export async function drivingKmFrom(origin, dests) {
  const out = new Array(dests.length).fill(undefined);
  const pending = [];
  dests.forEach((d, i) => {
    const k = ck(origin, d);
    if (cache.has(k)) out[i] = cache.get(k);
    else pending.push(i);
  });
  const chunkSize = routingProvider() === 'google' ? 25 : 60;
  for (let s = 0; s < pending.length; s += chunkSize) {
    const idx = pending.slice(s, s + chunkSize);
    const pts = idx.map((i) => dests[i]);
    const km = routingProvider() === 'google' ? await googleMatrix(origin, pts) : await osrmTable(origin, pts);
    idx.forEach((i, j) => {
      out[i] = km[j];
      if (km[j] != null) cache.set(ck(origin, dests[i]), km[j]);
    });
  }
  return out;
}

async function googleMatrix(origin, pts) {
  const wp = (p) => ({ waypoint: { location: { latLng: { latitude: p.lat, longitude: p.lng } } } });
  const res = await fetch('https://routes.googleapis.com/distanceMatrix/v2:computeRouteMatrix', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': process.env.GOOGLE_MAPS_API_KEY,
      'X-Goog-FieldMask': 'originIndex,destinationIndex,distanceMeters,condition,status',
    },
    body: JSON.stringify({
      origins: [wp(origin)],
      destinations: pts.map(wp),
      travelMode: 'DRIVE',
      routingPreference: 'TRAFFIC_UNAWARE',
    }),
  });
  if (!res.ok) {
    throw httpError(502, `Google Routes rechazó la consulta (${res.status}): ${(await res.text()).slice(0, 300)}`);
  }
  const data = await res.json();
  const km = new Array(pts.length).fill(null);
  for (const el of Array.isArray(data) ? data : []) {
    // Ojo: en JSON, Google omite los índices que valen 0.
    if (el.condition === 'ROUTE_EXISTS') {
      km[el.destinationIndex ?? 0] = (el.distanceMeters ?? 0) / 1000;
    }
  }
  return km;
}

async function osrmTable(origin, pts) {
  const coords = [origin, ...pts].map((p) => `${p.lng.toFixed(6)},${p.lat.toFixed(6)}`).join(';');
  const url = `https://router.project-osrm.org/table/v1/driving/${coords}?sources=0&annotations=distance`;
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(url, { headers: { 'User-Agent': 'ruta-entregas-zona-norte/0.1' } });
    if (res.ok) {
      const data = await res.json();
      if (data.code !== 'Ok') throw httpError(502, `El ruteador gratuito (OSRM) respondió: ${data.code}`);
      // OSRM "engancha" cada punto a la calle más cercana. Si el enganche queda a más de 300 m,
      // el punto probablemente no está sobre una calle transitable: no damos la distancia por buena.
      return data.distances[0].slice(1).map((m, j) => {
        const snap = data.destinations[j + 1]?.distance ?? 0;
        return m == null || snap > 300 ? null : m / 1000;
      });
    }
    if (res.status !== 429 && res.status < 500) throw httpError(502, `El ruteador gratuito (OSRM) respondió ${res.status}.`);
    await new Promise((r) => setTimeout(r, 1200 * (attempt + 1)));
  }
  throw httpError(502, 'El ruteador gratuito (OSRM) no responde. Probá de nuevo en un rato.');
}
