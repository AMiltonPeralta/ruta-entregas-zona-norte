// Geocodificación: convierte direcciones en coordenadas y decide si el resultado es confiable.
// Proveedores:
//   - "google": Google Geocoding API (si hay GOOGLE_MAPS_API_KEY). Lo más preciso. Recomendado.
//   - "libre":  gratis y sin clave. Combina georef (datos del Estado argentino, interpola la altura)
//               con OpenStreetMap/Nominatim para confirmar que la calle está en esa localidad.
//               Tiene menos cobertura: vas a ver más direcciones marcadas como dudosas.
// Regla de oro: si hay CUALQUIER duda, el resultado vuelve con `motivos` y NO se usa en el orden.

import { ZONE } from './config.js';
import { inZone, distinctPlaces } from './geo.js';
import { digits, normalize, streetMatches, streetTokens } from './text.js';
import { partidosFor, localityCheck, nameMatches } from './localidades.js';
import { httpError } from './extract.js';

export function geoProvider() {
  return process.env.GOOGLE_MAPS_API_KEY ? 'google' : 'libre';
}

const cache = new Map();

export async function geocodeEntry(entry, settings) {
  const provider = geoProvider();
  const key = [provider, normalize(entry.calle), digits(entry.altura), normalize(entry.localidad)].join('|');
  if (cache.has(key)) return cache.get(key);
  const result = provider === 'google' ? await googleGeocode(entry, settings) : await freeGeocode(entry, settings);
  cache.set(key, result);
  return result;
}

function fail(motivos, candidatos = []) {
  return { ok: false, motivos, candidatos: candidatos.filter((c) => c && c.lat != null).slice(0, 4).map(toCandidate) };
}

function toCandidate(p) {
  return { lat: p.lat, lng: p.lng, label: p.label };
}

function titleCase(s) {
  return String(s || '').toLowerCase().replace(/(^|\s)\S/g, (m) => m.toUpperCase());
}

/* ================================ Google ================================ */

async function googleGeocode(entry, settings) {
  const url = new URL('https://maps.googleapis.com/maps/api/geocode/json');
  const parts = [`${entry.calle} ${entry.altura}`];
  if (entry.localidad) parts.push(entry.localidad);
  parts.push('Buenos Aires', 'Argentina');
  url.searchParams.set('address', parts.join(', '));
  url.searchParams.set('components', 'country:AR');
  url.searchParams.set('bounds', `${ZONE.south},${ZONE.west}|${ZONE.north},${ZONE.east}`);
  url.searchParams.set('region', 'ar');
  url.searchParams.set('language', 'es');
  url.searchParams.set('key', process.env.GOOGLE_MAPS_API_KEY);
  const res = await fetch(url);
  const data = await res.json();
  if (data.status === 'ZERO_RESULTS') return fail(['No la encontré en el mapa']);
  if (data.status !== 'OK') {
    throw httpError(502, `Google Maps rechazó la consulta (${data.status}): ${data.error_message || ''}`);
  }
  return evaluateGoogle(entry, data.results, settings);
}

function parseGoogle(r) {
  const c = (t) => r.address_components.find((x) => x.types.includes(t))?.long_name || null;
  return {
    lat: r.geometry.location.lat,
    lng: r.geometry.location.lng,
    label: r.formatted_address,
    number: c('street_number'),
    route: c('route'),
    locals: [c('locality'), c('sublocality'), c('sublocality_level_1'), c('neighborhood'),
      c('administrative_area_level_3')].filter(Boolean),
    partidos: [c('administrative_area_level_2')].filter(Boolean),
    province: c('administrative_area_level_1'),
    locationType: r.geometry.location_type,
    partial: Boolean(r.partial_match),
  };
}

function isCABA(p) {
  const n = normalize(p.province);
  return n.includes('autonoma') || n.includes('capital federal');
}

// Pura (testeable): decide si el resultado de Google es confiable.
export function evaluateGoogle(entry, results, settings) {
  const parsed = results.map(parseGoogle);
  if (!parsed.length) return fail(['No la encontré en el mapa']);
  const zoneRes = parsed.filter((p) => inZone(p) && !isCABA(p));
  if (!zoneRes.length) {
    return fail([`Ubicación fuera de zona norte (el mapa dio: ${parsed[0].label})`], parsed);
  }
  const best = zoneRes[0];
  const places = distinctPlaces(zoneRes, settings.ambiguityMeters);
  const motivos = [];
  if (places.length > 1) motivos.push('Localidad ambigua: el mapa encontró más de un lugar posible');
  if (best.partial) motivos.push('El mapa no encontró la dirección exacta (coincidencia parcial)');
  if (!['ROOFTOP', 'RANGE_INTERPOLATED'].includes(best.locationType)) {
    motivos.push('Ubicación aproximada: el mapa no encontró la altura exacta');
  }
  if (!best.number) motivos.push('El mapa no encontró esa altura');
  else if (digits(best.number) !== digits(entry.altura)) motivos.push(`El mapa dio otra altura (${best.number})`);
  if (!best.route) motivos.push('El mapa no identificó la calle');
  else if (!streetMatches(entry.calle, best.route)) motivos.push(`La calle no coincide (el mapa dio "${best.route}")`);
  if (entry.localidad && !localityCheck(entry.localidad, best.locals, best.partidos)) {
    const got = best.locals[0] || best.partidos[0] || 'otra';
    motivos.push(`La localidad no coincide (dice "${entry.localidad}", el mapa dio "${got}")`);
  }
  if (motivos.length) return fail(motivos, places.length > 1 ? places : [best]);
  return {
    ok: true,
    lat: best.lat,
    lng: best.lng,
    direccion: best.label,
    localidad: best.locals[0] || best.partidos[0] || entry.localidad,
    partido: best.partidos[0] || null,
    precision: best.locationType === 'ROOFTOP' ? 'exacta' : 'interpolada',
    motivos: [],
    candidatos: [],
  };
}

/* ======================= Libre: georef + OpenStreetMap ======================= */

async function freeGeocode(entry, settings) {
  const g = await georefGeocode(entry, settings);
  if (g.ok) {
    // georef solo sabe el PARTIDO (no distingue Don Torcuato de Pacheco, por ejemplo).
    // Confirmamos con OpenStreetMap que esa calle pasa por ahí dentro de la localidad del pedido.
    if (g.localVerificada) return g;
    const v = await osmStreetCheck(entry, g);
    if (v === true) return g;
    const exact = await nominatimExact(entry, settings);
    if (exact.ok) return exact;
    return fail(
      [v === false
        ? `Encontré la calle en el partido, pero no pude confirmar que esa altura esté en ${entry.localidad}`
        : `No pude confirmar que la calle esté en ${entry.localidad}`],
      [{ lat: g.lat, lng: g.lng, label: g.direccion }],
    );
  }
  // Si georef encontró varios lugares en el mismo partido (ej: una calle repetida en Tigre y en Don Torcuato),
  // vemos si OpenStreetMap confirma que SOLO UNO de esos lugares está dentro de la localidad pedida.
  if (entry.localidad && g.places && g.places.length > 1) {
    const ways = await osmLocalityWays(entry);
    if (ways && ways.length) {
      const pad = 0.0025;
      const inLoc = g.places.filter((pt) =>
        ways.some((r) => {
          const [s, nn, w, e] = (r.boundingbox || []).map(Number);
          return pt.lat >= s - pad && pt.lat <= nn + pad && pt.lng >= w - pad && pt.lng <= e + pad;
        }),
      );
      if (inLoc.length === 1) {
        const best = inLoc[0];
        return {
          ok: true,
          lat: best.lat,
          lng: best.lng,
          direccion: `${titleCase(best.route)} ${digits(entry.altura)}, ${entry.localidad}`,
          localidad: entry.localidad,
          partido: best.partidos?.[0] || null,
          precision: 'interpolada',
          localVerificada: true,
          motivos: [],
          candidatos: [],
        };
      }
    }
  }
  const exact = await nominatimExact(entry, settings);
  if (exact.ok) return exact;
  // Devolvemos el motivo más útil y juntamos candidatos de las dos fuentes.
  return { ...g, candidatos: [...g.candidatos, ...exact.candidatos].slice(0, 4) };
}

const GEOREF = 'https://apis.datos.gob.ar/georef/api/direcciones';

async function georefQuery(direccion, departamento) {
  const url = new URL(GEOREF);
  url.searchParams.set('direccion', direccion);
  url.searchParams.set('provincia', '06'); // Provincia de Buenos Aires
  url.searchParams.set('max', departamento ? '50' : '300');
  if (departamento) url.searchParams.set('departamento', departamento);
  url.searchParams.set('campos', 'completo');
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(url);
    if (res.ok) return (await res.json()).direcciones || [];
    if (res.status !== 429 && res.status < 500) {
      throw httpError(502, `El servicio de mapas gratuito (georef) respondió ${res.status}.`);
    }
    await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
  }
  throw httpError(502, 'El servicio de mapas gratuito (georef) no responde. Probá de nuevo en un rato.');
}

// georef se confunde con "Av.", "Pte.", etc. Le mandamos solo las palabras importantes
// y después filtramos nosotros los resultados con streetMatches.
function georefStreetQuery(calle) {
  const toks = streetTokens(calle);
  return toks.length ? toks.join(' ') : normalize(calle);
}

async function georefGeocode(entry, settings) {
  const direccion = `${georefStreetQuery(entry.calle)} ${digits(entry.altura)}`;
  const partidos = entry.localidad ? partidosFor(entry.localidad) : null;
  let dirs = [];
  if (partidos) {
    for (const p of partidos) dirs.push(...(await georefQuery(direccion, p)));
  } else {
    dirs = await georefQuery(direccion, null);
  }
  return evaluateGeoref(entry, dirs, settings);
}

function parseGeoref(d) {
  const loc = d.localidad_censal?.nombre || null;
  const dep = d.departamento?.nombre || null;
  // En el conurbano, la "localidad censal" de georef suele ser el partido entero: no sirve como localidad.
  const locIsPartido = loc && dep && nameMatches(loc, dep);
  return {
    lat: d.ubicacion?.lat ?? null,
    lng: d.ubicacion?.lon ?? null,
    route: d.calle?.nombre || '',
    number: d.altura?.valor != null ? String(d.altura.valor) : null,
    locals: locIsPartido ? [] : [loc].filter(Boolean),
    partidos: [dep].filter(Boolean),
    label: `${titleCase(d.calle?.nombre)} ${d.altura?.valor ?? ''}, ${loc || ''}${dep && !locIsPartido ? ` (${dep})` : ''}`.trim(),
  };
}

// Pura (testeable).
export function evaluateGeoref(entry, direcciones, settings) {
  const parsed = direcciones.map(parseGeoref);
  if (!parsed.length) return fail(['No la encontré en el mapa (revisá el nombre de la calle y la localidad)']);
  const located = parsed.filter((p) => p.lat != null && p.lng != null);
  if (!located.length) return fail(['El mapa no tiene esa altura en esa calle']);
  let cands = located.filter((p) => streetMatches(entry.calle, p.route));
  if (!cands.length) {
    return fail([`La calle no coincide (el mapa dio "${titleCase(located[0].route)}")`], located.filter(inZone));
  }
  if (entry.localidad) {
    const sameLoc = cands.filter((p) => localityCheck(entry.localidad, p.locals, p.partidos));
    if (!sameLoc.length) {
      const got = cands[0].locals[0] || cands[0].partidos[0] || 'otra';
      return fail([`La localidad no coincide (dice "${entry.localidad}", el mapa dio "${got}")`], cands.filter(inZone));
    }
    cands = sameLoc;
  }
  const zoneC = cands.filter((p) => inZone(p));
  if (!zoneC.length) return fail([`Ubicación fuera de zona norte (el mapa dio: ${cands[0].label})`], cands);
  const places = distinctPlaces(zoneC, settings.ambiguityMeters);
  if (places.length > 1) {
    return {
      ...fail(['Localidad ambigua: el mapa encontró más de un lugar posible para esa dirección'], places),
      places,
    };
  }
  const best = zoneC[0];
  return {
    ok: true,
    lat: best.lat,
    lng: best.lng,
    direccion: best.label,
    localidad: entry.localidad || best.partidos[0],
    partido: best.partidos[0] || null,
    precision: 'interpolada',
    localVerificada: Boolean(entry.localidad && best.locals.some((n) => nameMatches(entry.localidad, n))),
    motivos: [],
    candidatos: [],
  };
}

/* ---------- Nominatim (OpenStreetMap). Máximo 1 consulta por segundo (política de uso). ---------- */

let nominatimChain = Promise.resolve();
let lastNominatim = 0;

function nominatim(params) {
  const run = async () => {
    const wait = lastNominatim + 1100 - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    lastNominatim = Date.now();
    const url = new URL('https://nominatim.openstreetmap.org/search');
    for (const [k, v] of Object.entries({ format: 'jsonv2', addressdetails: '1', countrycodes: 'ar', ...params })) {
      url.searchParams.set(k, v);
    }
    const res = await fetch(url, {
      headers: { 'User-Agent': 'ruta-entregas-zona-norte/0.1 (app de repartidor)', 'Accept-Language': 'es' },
    });
    if (!res.ok) throw httpError(502, `OpenStreetMap respondió ${res.status}.`);
    return res.json();
  };
  const p = nominatimChain.then(run, run);
  nominatimChain = p.catch(() => {});
  return p;
}

function osmNames(r) {
  const a = r.address || {};
  return {
    locals: [a.suburb, a.city, a.town, a.village, a.hamlet, a.neighbourhood, a.city_district, a.quarter].filter(Boolean),
    partidos: [a.county, a.state_district, a.municipality].filter(Boolean),
    road: a.road || r.name || '',
  };
}

function osmStreetName(calle) {
  // Sacamos el tipo de vía abreviado ("Av.", "Calle") que confunde a Nominatim.
  return String(calle).replace(/^\s*(av(da)?|avenida|calle|pje|pasaje|bv|boulevard|diag(onal)?)\.?\s+/i, '');
}

async function osmLocalityWays(entry) {
  let rs;
  try {
    rs = await nominatim({
      street: osmStreetName(entry.calle), city: entry.localidad, state: 'Buenos Aires', country: 'Argentina', limit: '15',
    });
  } catch {
    return null;
  }
  return rs.filter((r) => {
    if ((r.category || r.class) !== 'highway') return false;
    const n = osmNames(r);
    return streetMatches(entry.calle, n.road) && localityCheck(entry.localidad, n.locals, n.partidos);
  });
}

// true: OSM confirma que la calle pasa cerca del punto dentro de la localidad.
// false: OSM conoce la calle en esa localidad pero lejos del punto.  null: OSM no sabe.
async function osmStreetCheck(entry, point) {
  const ways = await osmLocalityWays(entry);
  if (!ways || !ways.length) return null;
  const pad = 0.0025; // ~250 m
  return ways.some((r) => {
    const [s, nn, w, e] = (r.boundingbox || []).map(Number);
    return point.lat >= s - pad && point.lat <= nn + pad && point.lng >= w - pad && point.lng <= e + pad;
  });
}

// Búsqueda exacta con número de puerta en OSM. Solo se acepta si OSM tiene ESE número.
async function nominatimExact(entry, settings) {
  if (!entry.localidad) return fail(['Falta la localidad']);
  let rs;
  try {
    rs = await nominatim({
      street: `${digits(entry.altura)} ${osmStreetName(entry.calle)}`, city: entry.localidad,
      state: 'Buenos Aires', country: 'Argentina', limit: '10',
    });
  } catch {
    return fail(['No pude consultar OpenStreetMap']);
  }
  const cands = rs
    .map((r) => ({ r, n: osmNames(r), lat: Number(r.lat), lng: Number(r.lon), label: r.display_name }))
    .filter(({ r, n, lat, lng }) =>
      digits(r.address?.house_number) === digits(entry.altura) &&
      streetMatches(entry.calle, n.road) &&
      localityCheck(entry.localidad, n.locals, n.partidos) &&
      inZone({ lat, lng }));
  if (!cands.length) return fail(['OpenStreetMap no tiene esa altura exacta']);
  const places = distinctPlaces(cands, settings.ambiguityMeters);
  if (places.length > 1) return fail(['Localidad ambigua: hay más de un lugar posible'], places);
  const best = cands[0];
  return {
    ok: true,
    lat: best.lat,
    lng: best.lng,
    direccion: `${titleCase(best.n.road)} ${digits(entry.altura)}, ${best.n.locals[0] || entry.localidad}`,
    localidad: best.n.locals[0] || entry.localidad,
    partido: best.n.partidos[0] || null,
    precision: 'exacta',
    motivos: [],
    candidatos: [],
  };
}

/* ======================= Búsqueda del punto de partida ======================= */

export async function searchPlace(text) {
  const q = String(text || '').trim();
  if (!q) return [];
  const full = /argentina/i.test(q) ? q : `${q}, Buenos Aires, Argentina`;
  if (geoProvider() === 'google') {
    const url = new URL('https://maps.googleapis.com/maps/api/geocode/json');
    url.searchParams.set('address', full);
    url.searchParams.set('components', 'country:AR');
    url.searchParams.set('bounds', `${ZONE.south},${ZONE.west}|${ZONE.north},${ZONE.east}`);
    url.searchParams.set('language', 'es');
    url.searchParams.set('key', process.env.GOOGLE_MAPS_API_KEY);
    const data = await (await fetch(url)).json();
    if (data.status === 'ZERO_RESULTS') return [];
    if (data.status !== 'OK') throw httpError(502, `Google Maps rechazó la consulta (${data.status}).`);
    return data.results.slice(0, 5).map((r) => ({
      lat: r.geometry.location.lat, lng: r.geometry.location.lng, label: r.formatted_address,
    }));
  }
  const out = [];
  try {
    const rs = await nominatim({
      q: full, limit: '6', viewbox: `${ZONE.west},${ZONE.north},${ZONE.east},${ZONE.south}`,
    });
    for (const r of rs) out.push({ lat: Number(r.lat), lng: Number(r.lon), label: r.display_name });
  } catch { /* sin resultados */ }
  return distinctPlaces(out, 50).slice(0, 6);
}
