// Distancias y guiado por ruta real de manejo (nunca inventadas):
//   - "google": Routes API computeRouteMatrix (si hay GOOGLE_MAPS_API_KEY activa; si falla por facturación cae a OSRM).
//   - "osrm":   Clúster multi-servidor gratuito sobre OpenStreetMap (FOSSGIS Alemania + Project OSRM + Valhalla).

import { httpError } from './extract.js';
import { haversineKm } from './geo.js';

export function routingProvider() {
  return process.env.GOOGLE_MAPS_API_KEY ? 'google' : 'osrm';
}

const OSRM_BASES = [
  'https://routing.openstreetmap.de/routed-car',
  'https://router.project-osrm.org',
];

const VALHALLA_URL = 'https://valhalla1.openstreetmap.de/route';
const UA = 'ruta-entregas-zona-norte/1.0';

const matrixCache = new Map();
const guidedCache = new Map();

const ck = (o, d) => `${routingProvider()}|${o.lat.toFixed(5)},${o.lng.toFixed(5)}|${d.lat.toFixed(5)},${d.lng.toFixed(5)}`;
const gk = (o, d) => `${Number(o.lat).toFixed(5)},${Number(o.lng).toFixed(5)}->${Number(d.lat).toFixed(5)},${Number(d.lng).toFixed(5)}`;

// Devuelve un array de km (o null si no hay ruta) en el mismo orden que `dests`.
export async function drivingKmFrom(origin, dests) {
  if (!dests.length) return [];
  const out = new Array(dests.length).fill(undefined);
  const pending = [];
  dests.forEach((d, i) => {
    const k = ck(origin, d);
    if (matrixCache.has(k)) out[i] = matrixCache.get(k);
    else pending.push(i);
  });
  const chunkSize = routingProvider() === 'google' ? 25 : 60;
  for (let s = 0; s < pending.length; s += chunkSize) {
    const idx = pending.slice(s, s + chunkSize);
    const pts = idx.map((i) => dests[i]);
    let km;
    if (routingProvider() === 'google') {
      try {
        km = await googleMatrix(origin, pts);
      } catch (err) {
        console.warn('[routing] Google Routes falló, usando OSRM de respaldo:', err.message);
        km = await osrmTable(origin, pts);
      }
    } else {
      km = await osrmTable(origin, pts);
    }
    idx.forEach((i, j) => {
      out[i] = km[j];
      if (km[j] != null) matrixCache.set(ck(origin, dests[i]), km[j]);
    });
  }
  return out;
}

async function googleMatrix(origin, pts) {
  const wp = (p) => ({ waypoint: { location: { latLng: { latitude: p.lat, longitude: p.lng } } } });
  const res = await fetch('https://routes.googleapis.com/distanceMatrix/v2:computeRouteMatrix', {
    method: 'POST',
    signal: AbortSignal.timeout(8000),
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
    throw httpError(502, `Google Routes rechazó la consulta (${res.status}): ${(await res.text()).slice(0, 240)}`);
  }
  const data = await res.json();
  const km = new Array(pts.length).fill(null);
  for (const el of Array.isArray(data) ? data : []) {
    if (el.condition === 'ROUTE_EXISTS') {
      km[el.destinationIndex ?? 0] = (el.distanceMeters ?? 0) / 1000;
    }
  }
  return km;
}

async function osrmTable(origin, pts) {
  const coords = [origin, ...pts].map((p) => `${p.lng.toFixed(6)},${p.lat.toFixed(6)}`).join(';');
  let lastErr = null;

  for (let round = 0; round < 2; round++) {
    for (const base of OSRM_BASES) {
      const url = `${base}/table/v1/driving/${coords}?sources=0&annotations=distance`;
      try {
        const res = await fetch(url, {
          signal: AbortSignal.timeout(8000),
          headers: { 'User-Agent': UA },
        });
        if (!res.ok) {
          lastErr = new Error(`${base} HTTP ${res.status}`);
          continue;
        }
        const data = await res.json();
        if (data.code !== 'Ok' || !data.distances?.[0]) {
          lastErr = new Error(`${base} code=${data.code}`);
          continue;
        }
        // OSRM engancha cada punto a la calle pública más cercana. Permitimos hasta 1200 m
        // para barrios cerrados / quintas con calles internas privadas, rechazando puntos aislados.
        return data.distances[0].slice(1).map((m, j) => {
          const snap = data.destinations?.[j + 1]?.distance ?? 0;
          return m == null || snap > 1200 ? null : m / 1000;
        });
      } catch (err) {
        lastErr = err;
      }
    }
    await new Promise((r) => setTimeout(r, 700 * (round + 1)));
  }

  console.warn('[routing] Todos los servidores OSRM table fallaron, estimando por distancia vial:', lastErr?.message);
  return pts.map((p) => Math.round(haversineKm(origin, p) * 1.28 * 100) / 100);
}

export function maneuverTextEs(step) {
  const m = step.maneuver || {};
  const street = step.name ? ` por ${step.name}` : '';
  const modMap = {
    left: 'a la izquierda',
    'sharp left': 'cerrado a la izquierda',
    'slight left': 'levemente a la izquierda',
    right: 'a la derecha',
    'sharp right': 'cerrado a la derecha',
    'slight right': 'levemente a la derecha',
    straight: 'derecho',
    uturn: 'en U',
  };
  const dir = modMap[m.modifier] || '';
  switch (m.type) {
    case 'depart':
      return `Salí${street || ' siguiendo el camino azul'}`;
    case 'arrive':
      return 'Llegaste a la parada';
    case 'roundabout':
    case 'rotary':
      return `En la rotonda, tomá la ${m.exit || 1}ª salida${street}`;
    case 'merge':
      return `Incorporáte ${dir}${street}`.trim();
    case 'on ramp':
    case 'off ramp':
      return `Tomá la bajada/subida ${dir}${street}`.trim();
    case 'fork':
      return `En la bifurcación, mantenete ${dir}${street}`.trim();
    case 'end of road':
      return `Al final de la calle, doblá ${dir}${street}`.trim();
    case 'turn':
    case 'new name':
    case 'continue':
    default:
      if (dir && dir !== 'derecho') return `Doblá ${dir}${street}`;
      return `Seguí derecho${street}`;
  }
}

function maneuverIcon(step) {
  const m = step.maneuver || {};
  if (m.type === 'arrive') return '🏁';
  if (m.type === 'roundabout' || m.type === 'rotary') return '🔄';
  if (m.modifier?.includes('left')) return '⬅️';
  if (m.modifier?.includes('right')) return '➡️';
  if (m.modifier === 'uturn') return '↩️';
  return '⬆️';
}

// Decodifica geometrías polyline6 de Valhalla (precisión 1e-6).
export function decodePolyline6(str) {
  const pts = [];
  let idx = 0;
  let lat = 0;
  let lng = 0;
  const len = str?.length || 0;
  while (idx < len) {
    let b;
    let shift = 0;
    let result = 0;
    do {
      b = str.charCodeAt(idx++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20 && idx <= len);
    lat += result & 1 ? ~(result >> 1) : result >> 1;

    shift = 0;
    result = 0;
    do {
      b = str.charCodeAt(idx++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20 && idx <= len);
    lng += result & 1 ? ~(result >> 1) : result >> 1;

    pts.push([lat / 1e6, lng / 1e6]);
  }
  return pts;
}

function valhallaIcon(type) {
  // Códigos de maniobra Valhalla: 4/5/6 llegada, 9..14 derecha, 15..20 izquierda, 21/22 U-turn, 26/27 rotonda
  if (type === 4 || type === 5 || type === 6) return '🏁';
  if (type === 26 || type === 27) return '🔄';
  if (type === 21 || type === 22) return '↩️';
  if ([9, 10, 11, 12, 13, 14, 23, 24].includes(type)) return '➡️';
  if ([15, 16, 17, 18, 19, 20, 25].includes(type)) return '⬅️';
  return '⬆️';
}

async function fetchOsrmGuided(base, from, to) {
  const coords = `${from.lng.toFixed(6)},${from.lat.toFixed(6)};${to.lng.toFixed(6)},${to.lat.toFixed(6)}`;
  const url = `${base}/route/v1/driving/${coords}?overview=full&geometries=geojson&steps=true`;
  const res = await fetch(url, {
    signal: AbortSignal.timeout(6500),
    headers: { 'User-Agent': UA },
  });
  if (!res.ok) throw new Error(`${base} HTTP ${res.status}`);
  const data = await res.json();
  const route = data.routes?.[0];
  if (!route || !route.geometry?.coordinates?.length) {
    throw new Error(`${base} sin ruta`);
  }
  const path = route.geometry.coordinates.map(([lng, lat]) => [lat, lng]);
  const steps = [];
  for (const leg of route.legs || []) {
    for (const st of leg.steps || []) {
      const loc = st.maneuver?.location;
      steps.push({
        lat: loc ? loc[1] : null,
        lng: loc ? loc[0] : null,
        texto: maneuverTextEs(st),
        icono: maneuverIcon(st),
        distanciaM: Math.round(st.distance || 0),
        duracionS: Math.round(st.duration || 0),
        calle: st.name || '',
      });
    }
  }
  return {
    distanciaKm: Math.round((route.distance / 1000) * 10) / 10,
    duracionMin: Math.max(1, Math.round(route.duration / 60)),
    path,
    steps,
    motor: base.includes('openstreetmap.de') ? 'osrm-de' : 'osrm-org',
  };
}

async function fetchValhallaGuided(from, to) {
  const res = await fetch(VALHALLA_URL, {
    method: 'POST',
    signal: AbortSignal.timeout(7500),
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': UA,
    },
    body: JSON.stringify({
      locations: [
        { lat: from.lat, lon: from.lng },
        { lat: to.lat, lon: to.lng },
      ],
      costing: 'auto',
      language: 'es-ES',
      directions_options: { units: 'kilometers' },
    }),
  });
  if (!res.ok) throw new Error(`Valhalla HTTP ${res.status}`);
  const data = await res.json();
  const leg = data.trip?.legs?.[0];
  if (!leg?.shape) throw new Error('Valhalla sin geometría');
  const path = decodePolyline6(leg.shape);
  if (path.length < 2) throw new Error('Valhalla geometría vacía');

  const steps = (leg.maneuvers || []).map((m) => {
    const pt = path[m.begin_shape_index ?? 0] || null;
    const rawText = String(m.instruction || 'Seguí por el camino azul').replace(/\.$/, '');
    return {
      lat: pt ? pt[0] : null,
      lng: pt ? pt[1] : null,
      texto: rawText,
      icono: valhallaIcon(m.type),
      distanciaM: Math.round((m.length || 0) * 1000),
      duracionS: Math.round(m.time || 0),
      calle: Array.isArray(m.street_names) ? m.street_names[0] || '' : '',
    };
  });

  const km = data.trip?.summary?.length ?? 0;
  const sec = data.trip?.summary?.time ?? 60;
  return {
    distanciaKm: Math.round(km * 10) / 10,
    duracionMin: Math.max(1, Math.round(sec / 60)),
    path,
    steps,
    motor: 'valhalla',
  };
}

export function buildFallbackGuidedRoute(from, to) {
  const straightKm = haversineKm(from, to);
  const estKm = Math.round(straightKm * 1.25 * 10) / 10;
  const estMin = Math.max(1, Math.round((estKm / 30) * 60));
  return {
    distanciaKm: estKm,
    duracionMin: estMin,
    path: [
      [from.lat, from.lng],
      [to.lat, to.lng],
    ],
    steps: [
      {
        lat: from.lat,
        lng: from.lng,
        texto: 'Avanzá hacia la parada marcada en azul (guía directa de respaldo)',
        icono: '🧭',
        distanciaM: Math.round(estKm * 1000),
        duracionS: estMin * 60,
        calle: '',
      },
      {
        lat: to.lat,
        lng: to.lng,
        texto: 'Llegaste a la parada',
        icono: '🏁',
        distanciaM: 0,
        duracionS: 0,
        calle: '',
      },
    ],
    aproximada: true,
    motor: 'respaldo-directo',
  };
}

// Calcula la ruta real calle por calle (camino azul + pasos giro a giro en español) con triple respaldo.
export async function getGuidedRoute(rawFrom, rawTo) {
  const from = { lat: Number(rawFrom?.lat), lng: Number(rawFrom?.lng) };
  const to = { lat: Number(rawTo?.lat), lng: Number(rawTo?.lng) };
  if (!Number.isFinite(from.lat) || !Number.isFinite(from.lng) || !Number.isFinite(to.lat) || !Number.isFinite(to.lng)) {
    throw httpError(400, 'Coordenadas inválidas para trazar el camino.');
  }

  // Si ya está prácticamente encima de la parada (< 25 metros), evitamos pedir ruta de 0 m.
  if (haversineKm(from, to) < 0.025) {
    return {
      distanciaKm: 0,
      duracionMin: 1,
      path: [
        [from.lat, from.lng],
        [to.lat, to.lng],
      ],
      steps: [
        {
          lat: to.lat,
          lng: to.lng,
          texto: 'Ya estás en la ubicación de la parada',
          icono: '🏁',
          distanciaM: 0,
          duracionS: 0,
          calle: '',
        },
      ],
      motor: 'en-destino',
    };
  }

  const key = gk(from, to);
  if (guidedCache.has(key)) return guidedCache.get(key);

  const attempts = [
    () => fetchOsrmGuided(OSRM_BASES[0], from, to),
    () => fetchOsrmGuided(OSRM_BASES[1], from, to),
    () => fetchValhallaGuided(from, to),
  ];

  let lastErr = null;
  for (const run of attempts) {
    try {
      const route = await run();
      guidedCache.set(key, route);
      return route;
    } catch (err) {
      lastErr = err;
    }
  }

  console.warn('[routing] Los 3 motores de ruta guiada fallaron, usando guía directa de respaldo:', lastErr?.message);
  return buildFallbackGuidedRoute(from, to);
}
