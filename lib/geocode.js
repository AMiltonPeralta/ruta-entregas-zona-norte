// Geocodificación multi-motor de alta precisión para Zona Norte GBA:
//   - "google": Google Geocoding API (si hay GOOGLE_MAPS_API_KEY).
//   - "libre":  Motor combinado sin API key: ArcGIS World Geocoder + Georef (Estado argentino) + OpenStreetMap.
// Regla de oro: jamás inventar ni aceptar resultados a nivel ciudad/barrio como si fueran una altura exacta;
// si hay ambigüedad real entre dos calles distintas de la misma zona, se marca como dudosa y se muestran candidatos.

import { ZONE } from './config.js';
import { inZone, distinctPlaces, haversineKm } from './geo.js';
import { digits, normalize, streetMatches, streetTokens } from './text.js';
import { partidosFor, localityCheck, nameMatches } from './localidades.js';
import { httpError } from './extract.js';

export function geoProvider() {
  return process.env.GOOGLE_MAPS_API_KEY ? 'google' : 'libre';
}

const cache = new Map();

// Limpia ruido frecuente de OCR en el nombre de calle (letra suelta de ícono adelante o localidad pegada al final).
export function cleanStreetForSearch(calle, localidad) {
  let s = String(calle || '')
    .replace(/^\s*[A-Za-z]\s+(?=(?:calle|av\.?|avda\.?|avenida|ruta|pje\.?|pasaje|bv\.?|boulevard|diag\.?|diagonal)\b)/i, '')
    .trim();
  if (localidad) {
    const nl = normalize(localidad);
    const ns = normalize(s);
    if (nl && ns.endsWith(' ' + nl)) {
      const idx = s.toLowerCase().lastIndexOf(localidad.toLowerCase());
      if (idx > 2) {
        const trimmed = s.slice(0, idx).replace(/[\s,.\-]+$/, '').trim();
        if (streetTokens(trimmed).length >= 1) s = trimmed;
      }
    }
  }
  return s;
}

export async function geocodeEntry(rawEntry, settings, zoneContext = null) {
  const effectiveLoc = rawEntry.localidad || null;
  const entry = {
    ...rawEntry,
    calle: cleanStreetForSearch(rawEntry.calle, effectiveLoc || zoneContext?.localidadPrincipal),
  };
  const provider = geoProvider();
  const zKey = zoneContext
    ? [
        zoneContext.localidadPrincipal || '',
        (zoneContext.partidos || []).join(','),
        zoneContext.center ? `${zoneContext.center.lat.toFixed(2)},${zoneContext.center.lng.toFixed(2)}` : '',
      ].join('@')
    : '';
  const key = [provider, normalize(entry.calle), digits(entry.altura), normalize(entry.localidad), zKey].join('|');
  if (cache.has(key)) return cache.get(key);
  const result =
    provider === 'google'
      ? await googleGeocode(entry, settings, zoneContext)
      : await freeGeocode(entry, settings, zoneContext);
  cache.set(key, result);
  return result;
}

// Si hay varios candidatos posibles pero UNO solo cae dentro del radio de la zona de trabajo
// y todos los demás quedan lejos (> farKm), elige el de la zona de trabajo.
export function pickCandidateByZone(candidates, center, nearKm = 7, farKm = 9) {
  if (!center || !Array.isArray(candidates) || candidates.length <= 1) return null;
  const near = candidates.filter((c) => c && c.lat != null && haversineKm(c, center) <= nearKm);
  if (near.length !== 1) return null;
  const withinFar = candidates.filter((c) => c && c.lat != null && haversineKm(c, center) <= farKm);
  if (withinFar.length !== 1) return null;
  return near[0];
}

function fail(motivos, candidatos = []) {
  return {
    ok: false,
    motivos,
    candidatos: distinctPlaces(
      candidatos.filter((c) => c && Number.isFinite(c.lat) && Number.isFinite(c.lng)),
      40,
    )
      .slice(0, 5)
      .map(toCandidate),
  };
}

function toCandidate(p) {
  return { lat: p.lat, lng: p.lng, label: p.label };
}

function titleCase(s) {
  return String(s || '').toLowerCase().replace(/(^|\s)\S/g, (m) => m.toUpperCase());
}

function isCABAText(s) {
  const n = normalize(s);
  return n.includes('autonoma') || n.includes('capital federal') || /^comuna \d+$/.test(n);
}

/* ================================ Google ================================ */

// Consulta Places API (New) Text Search solo para sugerir candidatos a 1 toque (barrios cerrados, quintas, comercios)
// cuando Geocoding API no encuentra numeración exacta. Sin reintentos automáticos en 400/403/429.
async function googlePlacesCandidates(queryText) {
  const key = process.env.GOOGLE_MAPS_API_KEY;
  if (!key || !queryText) return [];
  try {
    const res = await fetch('https://places.googleapis.com/v1/places:searchText', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': key,
        'X-Goog-FieldMask': 'places.displayName,places.formattedAddress,places.location',
      },
      body: JSON.stringify({
        textQuery: queryText,
        languageCode: 'es',
        regionCode: 'AR',
        locationRestriction: {
          rectangle: {
            low: { latitude: ZONE.south, longitude: ZONE.west },
            high: { latitude: ZONE.north, longitude: ZONE.east },
          },
        },
        maxResultCount: 4,
      }),
    });
    if (!res.ok) return [];
    const data = await res.json();
    return (data.places || [])
      .filter((p) => p.location && inZone({ lat: p.location.latitude, lng: p.location.longitude }))
      .map((p) => ({
        lat: p.location.latitude,
        lng: p.location.longitude,
        label: [p.displayName?.text, p.formattedAddress].filter(Boolean).join(' · '),
      }));
  } catch {
    return [];
  }
}

async function googleGeocode(entry, settings, zoneContext = null) {
  const url = new URL('https://maps.googleapis.com/maps/api/geocode/json');
  const loc = entry.localidad || zoneContext?.localidadPrincipal || '';
  const parts = [`${entry.calle} ${entry.altura}`];
  if (loc) parts.push(loc);
  parts.push('Buenos Aires', 'Argentina');
  url.searchParams.set('address', parts.join(', '));
  url.searchParams.set('components', 'country:AR');
  url.searchParams.set('bounds', `${ZONE.south},${ZONE.west}|${ZONE.north},${ZONE.east}`);
  url.searchParams.set('region', 'ar');
  url.searchParams.set('language', 'es');
  url.searchParams.set('key', process.env.GOOGLE_MAPS_API_KEY);
  const res = await fetch(url);
  const data = await res.json();
  if (data.status === 'ZERO_RESULTS') {
    const placeCands = await googlePlacesCandidates(parts.join(', '));
    return fail(['No la encontré como calle numerada en Google Maps'], placeCands);
  }
  if (data.status !== 'OK') {
    if (data.status === 'REQUEST_DENIED' || data.status === 'OVER_DAILY_LIMIT') {
      console.warn(`[geocode] Google Maps respondió ${data.status}; usando los 5 motores gratuitos de respaldo.`);
      return freeGeocode(entry, settings, zoneContext);
    }
    throw httpError(502, `Google Maps rechazó la consulta (${data.status}): ${data.error_message || ''}`);
  }
  const ev = evaluateGoogle(entry, data.results, settings, zoneContext);
  if (!ev.ok) {
    const placeCands = await googlePlacesCandidates(
      [entry.calle, entry.altura, entry.observaciones, loc, 'Buenos Aires'].filter(Boolean).join(', '),
    );
    return fail(ev.motivos, [...placeCands, ...(ev.candidatos || [])]);
  }
  return ev;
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

export function evaluateGoogle(entry, results, settings, zoneContext = null) {
  const parsed = results.map(parseGoogle);
  if (!parsed.length) return fail(['No la encontré en el mapa']);
  const zoneRes = parsed.filter((p) => inZone(p) && !isCABAText(p.province));
  if (!zoneRes.length) {
    return fail([`Ubicación fuera de zona norte (el mapa dio: ${parsed[0].label})`], parsed);
  }
  let best = zoneRes[0];
  const places = distinctPlaces(zoneRes, settings.ambiguityMeters);
  const motivos = [];
  let ubicadaPorZona = false;
  if (places.length > 1) {
    const picked = zoneContext?.center
      ? pickCandidateByZone(places, zoneContext.center, settings.zoneRadiusKm || 7, Math.max((settings.zoneRadiusKm || 7) + 2, 9))
      : null;
    if (picked) {
      best = picked;
      ubicadaPorZona = true;
    } else {
      motivos.push('Localidad ambigua: el mapa encontró más de un lugar posible');
    }
  }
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
    ubicadaPorZona,
    motivos: [],
    candidatos: [],
  };
}

/* ============ Motor Libre Multi-Fuente: ArcGIS + Georef + OpenStreetMap ============ */

// ¿Georef detectó 2+ CALLES CON NOMBRE DISTINTO en la misma zona (ej: "M T de Alvear" vs "Av Grl Alvear")?
function hasDistinctCompetingStreets(places) {
  if (!places || places.length <= 1) return false;
  const names = new Set(places.map((p) => normalize(p.route)));
  return names.size > 1;
}

async function freeGeocode(entry, settings, zoneContext = null) {
  const zoneRadius = settings.zoneRadiusKm || 7;
  const farKm = Math.max(zoneRadius + 2, 9);

  // Consultamos Georef, ArcGIS y USIG AMBA en paralelo (los 3 son rápidos y sin límite de 1 seg).
  const [g, arc, usig] = await Promise.all([
    georefGeocode(entry, settings, zoneContext).catch(() => fail(['No pude consultar Georef'])),
    arcgisGeocode(entry, settings, zoneContext).catch(() => fail(['No pude consultar ArcGIS'])),
    usigGeocode(entry, settings, zoneContext).catch(() => fail(['No pude consultar USIG'])),
  ]);

  // Si Georef detectó varias calles de NOMBRE DISTINTO en el mismo partido (ej: "Alvear 1500" -> M. T. de Alvear vs Gral. Alvear),
  // primero intentamos desambiguar por localidad exacta en OSM o por radio de zona de trabajo; si ambas están en la misma localidad, NO adivinamos.
  if (g.places && g.places.length > 1 && hasDistinctCompetingStreets(g.places)) {
    const locForCheck = entry.localidad || zoneContext?.localidadPrincipal;
    if (locForCheck) {
      const ways = await osmLocalityWays({ ...entry, localidad: locForCheck });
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
            direccion: `${titleCase(best.route)} ${digits(entry.altura)}, ${locForCheck}`,
            localidad: locForCheck,
            partido: best.partidos?.[0] || null,
            precision: 'interpolada',
            localVerificada: true,
            ubicadaPorZona: !entry.localidad,
            motivos: [],
            candidatos: [],
          };
        }
      }
    }
    const picked = pickCandidateByZone(g.places, zoneContext?.center, zoneRadius, farKm);
    if (picked) {
      return {
        ok: true,
        lat: picked.lat,
        lng: picked.lng,
        direccion: picked.label,
        localidad: entry.localidad || picked.locals?.[0] || zoneContext?.localidadPrincipal || picked.partidos?.[0] || '',
        partido: picked.partidos?.[0] || null,
        precision: 'interpolada',
        ubicadaPorZona: true,
        motivos: [],
        candidatos: [],
      };
    }
    return fail(
      ['Localidad ambigua: el mapa encontró más de una calle posible con ese nombre'],
      [...g.places, ...(arc.candidatos || [])],
    );
  }

  // 1) Si ArcGIS encontró una altura exacta o interpolada verificada (PointAddress / StreetAddress / StreetAddressExt),
  // tiene excelente cobertura de calles de barrio (Cristóbal Colón, Sebastián Elcano, Pedro de Mendoza, Hernán Cortés, O'Higgins, etc.).
  if (arc.ok) {
    const farFromZone = Boolean(zoneContext?.center && haversineKm(arc, zoneContext.center) > 15);
    if (!farFromZone) return arc;
  }

  // 2) Si ArcGIS no tenía esa cuadra numerada pero USIG AMBA sí la normalizó y geocodificó:
  if (usig.ok) {
    const farFromZone = Boolean(zoneContext?.center && haversineKm(usig, zoneContext.center) > 15);
    if (!farFromZone) return usig;
  }

  // 3) Si tampoco estaba en USIG pero Georef sí encontró un punto único válido:
  if (g.ok) {
    const farFromZone = Boolean(zoneContext?.center && haversineKm(g, zoneContext.center) > 15);
    if (!farFromZone) {
      return {
        ...g,
        ubicadaPorZona: g.ubicadaPorZona || !entry.localidad,
      };
    }
  }

  // 3) Si Georef devolvió 2 tramos de la misma calle y ArcGIS no resolvió, probamos desambiguar por zona:
  if (g.places && g.places.length > 1) {
    const picked = pickCandidateByZone(g.places, zoneContext?.center, zoneRadius, farKm);
    if (picked) {
      return {
        ok: true,
        lat: picked.lat,
        lng: picked.lng,
        direccion: picked.label,
        localidad: entry.localidad || picked.locals?.[0] || zoneContext?.localidadPrincipal || picked.partidos?.[0] || '',
        partido: picked.partidos?.[0] || null,
        precision: 'interpolada',
        ubicadaPorZona: true,
        motivos: [],
        candidatos: [],
      };
    }
  }

  // 4) Último intento exacto con numeración de puerta en OpenStreetMap:
  const exact = await nominatimExact(entry, settings, zoneContext);
  if (exact.ok) return exact;

  // 5) Si sigue sin encontrarse, buscamos si menciona un Barrio Cerrado / Country como candidato sugerido a 1 toque:
  const barrioCands = await findBarrioCandidates(entry, zoneContext);
  const allCands = [...barrioCands, ...(arc.candidatos || []), ...(g.candidatos || []), ...(exact.candidatos || [])];
  const motivos = g.motivos?.some((m) => m.includes('ambigua')) ? g.motivos : (arc.motivos?.length ? arc.motivos : g.motivos);
  return fail(motivos?.length ? motivos : ['No la encontré en el mapa (revisá calle, altura y localidad)'], allCands);
}

/* -------------------------- ArcGIS World Geocoder -------------------------- */

const ARCGIS_URL = 'https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/findAddressCandidates';

async function arcgisGeocode(entry, settings, zoneContext = null) {
  const loc = entry.localidad || zoneContext?.localidadPrincipal || '';
  const singleLine = [
    `${entry.calle} ${digits(entry.altura)}`,
    loc || (zoneContext?.partidos?.[0] ? `Partido de ${zoneContext.partidos[0]}` : ''),
    'Provincia de Buenos Aires',
    'Argentina',
  ]
    .filter(Boolean)
    .join(', ');

  const url = new URL(ARCGIS_URL);
  url.searchParams.set('f', 'json');
  url.searchParams.set('SingleLine', singleLine);
  url.searchParams.set('countryCode', 'ARG');
  url.searchParams.set('maxLocations', '6');
  url.searchParams.set(
    'outFields',
    'Addr_type,Match_addr,StPreType,StName,StType,AddNum,Nbrhd,District,City,Subregion,Region,Postal',
  );
  url.searchParams.set('searchExtent', `${ZONE.west},${ZONE.south},${ZONE.east},${ZONE.north}`);

  const res = await fetch(url);
  if (!res.ok) throw httpError(502, `ArcGIS respondió ${res.status}`);
  const data = await res.json();
  return evaluateArcgis(entry, data.candidates || [], settings, zoneContext);
}

function parseArcgis(c) {
  const a = c.attributes || {};
  const streetFull = [a.StPreType, a.StName, a.StType].filter(Boolean).join(' ').trim();
  // En ArcGIS, cuando District trae la localidad real ("El Talar", "Don Torcuato", "Del Viso"), City suele repetir el Partido ("Tigre", "Pilar").
  const cityIsPartido = Boolean(a.District && a.City && a.Subregion && nameMatches(a.City, a.Subregion) && !nameMatches(a.District, a.City));
  return {
    lat: c.location?.y ?? null,
    lng: c.location?.x ?? null,
    score: Number(c.score) || 0,
    addrType: a.Addr_type || '',
    number: a.AddNum ? String(a.AddNum) : null,
    route: streetFull || a.StName || '',
    locals: (cityIsPartido ? [a.District, a.Nbrhd] : [a.District, a.Nbrhd, a.City]).filter(Boolean),
    partidos: [a.Subregion, a.City].filter(Boolean),
    region: a.Region || '',
    label: a.Match_addr || c.address || '',
  };
}

export function evaluateArcgis(entry, candidates, settings, zoneContext = null) {
  const parsed = (candidates || []).map(parseArcgis).filter((p) => p.lat != null && p.lng != null);
  if (!parsed.length) return fail(['No la encontré en el mapa']);

  // Solo aceptamos direcciones con altura real (PointAddress, StreetAddress, StreetAddressExt), NUNCA Locality ni StreetName pelado.
  const withNum = parsed.filter(
    (p) =>
      ['PointAddress', 'StreetAddress', 'StreetAddressExt'].includes(p.addrType) &&
      digits(p.number) === digits(entry.altura),
  );
  if (!withNum.length) {
    return fail(['No encontré esa calle con esa altura exacta en el mapa']);
  }

  const inZ = withNum.filter((p) => inZone(p) && !isCABAText(p.region) && !p.partidos.some(isCABAText));
  if (!inZ.length) {
    return fail([`Ubicación fuera de zona norte (el mapa dio: ${withNum[0].label})`], withNum);
  }

  const streetOk = inZ.filter((p) => streetMatches(entry.calle, p.route || p.label));
  if (!streetOk.length) {
    return fail([`La calle no coincide (el mapa dio "${inZ[0].route || inZ[0].label}")`], inZ);
  }

  const targetLoc = entry.localidad || null;
  let locOk = streetOk;
  if (targetLoc) {
    locOk = streetOk.filter((p) => localityCheck(targetLoc, p.locals, p.partidos));
    if (!locOk.length) {
      const got = streetOk[0].locals[0] || streetOk[0].partidos[0] || 'otra';
      return fail([`La localidad no coincide (dice "${targetLoc}", el mapa dio "${got}")`], streetOk);
    }
  } else if (zoneContext?.partidos?.length) {
    const inPartidos = streetOk.filter((p) =>
      p.partidos.some((pr) => zoneContext.partidos.some((zp) => nameMatches(zp, pr))),
    );
    if (inPartidos.length) locOk = inPartidos;
  }

  const places = distinctPlaces(locOk, settings.ambiguityMeters);
  let best = places[0];
  let ubicadaPorZona = !entry.localidad;

  if (places.length > 1) {
    const picked = pickCandidateByZone(
      places,
      zoneContext?.center,
      settings.zoneRadiusKm || 7,
      Math.max((settings.zoneRadiusKm || 7) + 2, 9),
    );
    if (!picked) {
      return fail(['Localidad ambigua: el mapa encontró más de un lugar posible'], places);
    }
    best = picked;
    ubicadaPorZona = true;
  }

  return {
    ok: true,
    lat: best.lat,
    lng: best.lng,
    direccion: best.label,
    localidad: entry.localidad || best.locals[0] || zoneContext?.localidadPrincipal || best.partidos[0] || '',
    partido: best.partidos[0] || null,
    precision: best.addrType === 'PointAddress' ? 'exacta' : 'interpolada',
    ubicadaPorZona,
    motivos: [],
    candidatos: [],
  };
}

/* -------------------------- USIG AMBA (Normalizador GCBA / GBA) -------------------------- */

const USIG_URL = 'https://servicios.usig.buenosaires.gob.ar/normalizar/';

async function usigGeocode(entry, settings, zoneContext = null) {
  const loc = entry.localidad || zoneContext?.localidadPrincipal || '';
  if (!loc) return fail(['Falta la localidad']);
  const url = new URL(USIG_URL);
  url.searchParams.set('direccion', `${entry.calle} ${digits(entry.altura)}, ${loc}`);
  url.searchParams.set('geocodificar', 'true');
  url.searchParams.set('maxOptions', '4');
  const res = await fetch(url);
  if (!res.ok) throw httpError(502, `USIG respondió ${res.status}`);
  const data = await res.json();
  const cands = (data.direccionesNormalizadas || [])
    .filter((d) => d.tipo === 'calle_altura' && d.coordenadas?.y != null && d.coordenadas?.x != null)
    .map((d) => ({
      lat: Number(d.coordenadas.y),
      lng: Number(d.coordenadas.x),
      route: d.nombre_calle || '',
      number: d.altura != null ? String(d.altura) : null,
      locals: [d.nombre_localidad].filter(Boolean),
      partidos: [d.nombre_partido].filter(Boolean),
      label: d.direccion || `${d.nombre_calle} ${d.altura}, ${d.nombre_localidad}`,
    }))
    .filter((p) => inZone(p) && !p.partidos.some(isCABAText) && digits(p.number) === digits(entry.altura))
    .filter((p) => streetMatches(entry.calle, p.route))
    .filter((p) => localityCheck(loc, p.locals, p.partidos));

  if (!cands.length) return fail(['USIG no encontró esa dirección']);
  const places = distinctPlaces(cands, settings.ambiguityMeters);
  if (places.length > 1) {
    const picked = pickCandidateByZone(places, zoneContext?.center, settings.zoneRadiusKm || 7, 9);
    if (!picked) return fail(['Localidad ambigua en USIG'], places);
    return {
      ok: true,
      lat: picked.lat,
      lng: picked.lng,
      direccion: picked.label,
      localidad: entry.localidad || picked.locals[0] || loc,
      partido: picked.partidos[0] || null,
      precision: 'interpolada',
      ubicadaPorZona: true,
      motivos: [],
      candidatos: [],
    };
  }
  const best = places[0];
  return {
    ok: true,
    lat: best.lat,
    lng: best.lng,
    direccion: best.label,
    localidad: entry.localidad || best.locals[0] || loc,
    partido: best.partidos[0] || null,
    precision: 'interpolada',
    ubicadaPorZona: !entry.localidad,
    motivos: [],
    candidatos: [],
  };
}

/* ----------------------------- Georef (Estado AR) ----------------------------- */

const GEOREF = 'https://apis.datos.gob.ar/georef/api/direcciones';

async function georefQuery(direccion, departamento) {
  const url = new URL(GEOREF);
  url.searchParams.set('direccion', direccion);
  url.searchParams.set('provincia', '06');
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
  throw httpError(502, 'El servicio de mapas gratuito (georef) no responde.');
}

function georefStreetQueries(calle) {
  const toks = streetTokens(calle);
  if (!toks.length) return [normalize(calle)];
  const queries = [toks.join(' ')];
  // Si empieza con ohiggins / delia, Georef suele guardarlo separado ("O HIGGINS" -> buscar "higgins")
  const last = toks[toks.length - 1];
  if (/^[odl](higgins|elia|amicis|alessandro|onofrio)$/i.test(last)) {
    queries.push(last.slice(1));
  } else if (toks.length > 1 && last.length >= 4) {
    // Si dice "Cristobal Colon" o "Sebastian Elcano" y Georef solo guardó el apellido ("COLON", "ELCANO")
    queries.push(last);
  }
  return [...new Set(queries.filter(Boolean))];
}

async function georefGeocode(entry, settings, zoneContext = null) {
  const alt = digits(entry.altura);
  const partidos = entry.localidad
    ? partidosFor(entry.localidad)
    : (zoneContext?.partidos?.length ? zoneContext.partidos : null);

  let dirs = [];
  for (const qStreet of georefStreetQueries(entry.calle)) {
    const direccion = `${qStreet} ${alt}`;
    if (partidos) {
      for (const p of partidos) dirs.push(...(await georefQuery(direccion, p)));
    } else {
      dirs.push(...(await georefQuery(direccion, null)));
    }
    if (dirs.length) break;
  }
  return evaluateGeoref(entry, dirs, settings);
}

function parseGeoref(d) {
  const loc = d.localidad_censal?.nombre || null;
  const dep = d.departamento?.nombre || null;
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

/* ---------- Nominatim (OpenStreetMap). Máximo 1 consulta por segundo ---------- */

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
      headers: { 'User-Agent': 'ruta-entregas-zona-norte/0.2 (app de repartidor)', 'Accept-Language': 'es' },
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

async function nominatimExact(entry, settings, zoneContext = null) {
  const loc = entry.localidad || zoneContext?.localidadPrincipal;
  if (!loc) return fail(['Falta la localidad']);
  let rs;
  try {
    rs = await nominatim({
      street: `${digits(entry.altura)} ${osmStreetName(entry.calle)}`, city: loc,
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
      localityCheck(loc, n.locals, n.partidos) &&
      inZone({ lat, lng }));
  if (!cands.length) return fail(['OpenStreetMap no tiene esa altura exacta']);
  const places = distinctPlaces(cands, settings.ambiguityMeters);
  if (places.length > 1) {
    const picked = pickCandidateByZone(
      places,
      zoneContext?.center,
      settings.zoneRadiusKm || 7,
      Math.max((settings.zoneRadiusKm || 7) + 2, 9),
    );
    if (!picked) return fail(['Localidad ambigua: hay más de un lugar posible'], places);
    return {
      ok: true,
      lat: picked.lat,
      lng: picked.lng,
      direccion: `${titleCase(picked.n.road)} ${digits(entry.altura)}, ${picked.n.locals[0] || loc}`,
      localidad: picked.n.locals[0] || loc,
      partido: picked.n.partidos[0] || null,
      precision: 'exacta',
      ubicadaPorZona: true,
      motivos: [],
      candidatos: [],
    };
  }
  const best = cands[0];
  return {
    ok: true,
    lat: best.lat,
    lng: best.lng,
    direccion: `${titleCase(best.n.road)} ${digits(entry.altura)}, ${best.n.locals[0] || loc}`,
    localidad: best.n.locals[0] || loc,
    partido: best.n.partidos[0] || null,
    precision: 'exacta',
    ubicadaPorZona: !entry.localidad,
    motivos: [],
    candidatos: [],
  };
}

/* ---------- Búsqueda inteligente para direcciones S/N (Sin Número), condominios y rutas ---------- */

export async function findBarrioCandidates(entry, zoneContext = null) {
  const blob = [entry.calle, entry.observaciones, entry.texto_original].filter(Boolean).join(' · ');
  const m = blob.match(/\b(?:barrio(?:\s+cerrado|\s+privado)?|condominio|complejo|country(?:\s+club)?|club\s+de\s+campo)\s+([A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9\s]{3,35}?)(?=\s*(?:$|[·•,|(\-]|\bs\/?n\b|\blote\b|\buf\b|\bentrega\b|\bparada\b))/i);
  if (!m) return [];
  const barrioName = m[1].trim();
  const loc = entry.localidad || zoneContext?.localidadPrincipal || zoneContext?.partidos?.[0] || '';
  const q = `${barrioName}, ${loc ? loc + ', ' : ''}Provincia de Buenos Aires, Argentina`;
  try {
    const url = new URL(ARCGIS_URL);
    url.searchParams.set('f', 'json');
    url.searchParams.set('SingleLine', q);
    url.searchParams.set('countryCode', 'ARG');
    url.searchParams.set('maxLocations', '4');
    url.searchParams.set('outFields', 'Addr_type,Match_addr,PlaceName,City,Subregion,Region');
    url.searchParams.set('searchExtent', `${ZONE.west},${ZONE.south},${ZONE.east},${ZONE.north}`);
    const data = await (await fetch(url)).json();
    const out = [];
    for (const c of data.candidates || []) {
      const a = c.attributes || {};
      const pt = { lat: c.location?.y, lng: c.location?.x };
      if (!inZone(pt) || isCABAText(a.Region)) continue;
      if (a.Addr_type === 'Locality') continue;
      if (zoneContext?.center && haversineKm(pt, zoneContext.center) > 12) continue;
      if (loc && a.Subregion && !localityCheck(loc, [a.City].filter(Boolean), [a.Subregion])) continue;
      const name = a.PlaceName || a.Match_addr || c.address;
      if (!normalize(name).includes(normalize(barrioName).split(' ')[0])) continue;
      out.push({
        lat: pt.lat,
        lng: pt.lng,
        label: `Entrada ${name}${loc ? ` (${loc})` : ''}`,
      });
    }
    return distinctPlaces(out, 100).slice(0, 3);
  } catch {
    return [];
  }
}

// Resuelve direcciones S/N (Sin Número) en zonas de quintas, condominios o rutas provinciales:
// 1) Si menciona un Condominio / Barrio / Complejo, lo ubica ahí.
// 2) Si ya ubicamos paradas numeradas en la misma calle en este reparto, la ubica sobre ese mismo corredor.
// 3) Si no, busca la traza de la calle/ruta (StreetName) en ArcGIS dentro de la localidad/zona.
export async function geocodeSinNumero(rawEntry, settings, zoneContext = null, sameStreetAnchor = null) {
  const entry = {
    ...rawEntry,
    calle: cleanStreetForSearch(rawEntry.calle, rawEntry.localidad || zoneContext?.localidadPrincipal),
  };

  // 1) Condominio / Barrio / Complejo explícito
  const barrioCands = await findBarrioCandidates(entry, zoneContext);
  if (barrioCands.length === 1) {
    const b = barrioCands[0];
    return {
      ok: true,
      lat: b.lat,
      lng: b.lng,
      direccion: b.label,
      localidad: entry.localidad || zoneContext?.localidadPrincipal || '',
      partido: zoneContext?.partidos?.[0] || null,
      precision: 'aproximada_sn',
      aproximadaSN: true,
      notaSN: 'Dirección S/N ubicada en la entrada del complejo/barrio. Al llegar, consultá en portería o activá vista Satélite en Maps.',
      motivos: [],
      candidatos: [],
    };
  }

  // 2) Ya tenemos otra parada numerada en la MISMA calle en este reparto (ej: Las Truchas 1629 / 1145 -> Las Truchas SN)
  if (sameStreetAnchor) {
    return {
      ok: true,
      lat: sameStreetAnchor.geo.lat,
      lng: sameStreetAnchor.geo.lng,
      direccion: `${entry.calle} S/N (mismo corredor que ${sameStreetAnchor.entry.calle} ${sameStreetAnchor.entry.altura})`,
      localidad: entry.localidad || sameStreetAnchor.geo.localidad || zoneContext?.localidadPrincipal || '',
      partido: sameStreetAnchor.geo.partido || zoneContext?.partidos?.[0] || null,
      precision: 'aproximada_sn',
      aproximadaSN: true,
      ubicadaPorZona: true,
      notaSN: `Dirección S/N sobre el mismo corredor que ${sameStreetAnchor.entry.calle} ${sameStreetAnchor.entry.altura}. Revisá el nombre del complejo/lote en la etiqueta o consultá en portería.`,
      motivos: [],
      candidatos: [],
    };
  }

  // 3) Traza de la calle o ruta en ArcGIS (StreetName) dentro de la localidad/partido
  const loc = entry.localidad || zoneContext?.localidadPrincipal || '';
  if (!entry.calle) return fail(['Falta la calle y la altura'], barrioCands);
  try {
    const q = [entry.calle, loc || (zoneContext?.partidos?.[0] ? `Partido de ${zoneContext.partidos[0]}` : ''), 'Provincia de Buenos Aires', 'Argentina']
      .filter(Boolean)
      .join(', ');
    const url = new URL(ARCGIS_URL);
    url.searchParams.set('f', 'json');
    url.searchParams.set('SingleLine', q);
    url.searchParams.set('countryCode', 'ARG');
    url.searchParams.set('maxLocations', '5');
    url.searchParams.set('outFields', 'Addr_type,Match_addr,StPreType,StName,StType,District,City,Subregion,Region');
    url.searchParams.set('searchExtent', `${ZONE.west},${ZONE.south},${ZONE.east},${ZONE.north}`);
    const data = await (await fetch(url)).json();
    const streetHits = (data.candidates || [])
      .map(parseArcgis)
      .filter((p) => p.lat != null && ['StreetName', 'StreetAddress', 'PointAddress'].includes(p.addrType))
      .filter((p) => inZone(p) && !isCABAText(p.region) && streetMatches(entry.calle, p.route || p.label))
      .filter((p) => !entry.localidad || localityCheck(entry.localidad, p.locals, p.partidos));

    if (streetHits.length) {
      const places = distinctPlaces(streetHits, 2000);
      const picked = places.length > 1 && zoneContext?.center
        ? pickCandidateByZone(places, zoneContext.center, settings.zoneRadiusKm || 7, 12)
        : places[0];
      if (picked) {
        return {
          ok: true,
          lat: picked.lat,
          lng: picked.lng,
          direccion: `${picked.route || entry.calle} S/N, ${entry.localidad || picked.locals[0] || ''}`.trim(),
          localidad: entry.localidad || picked.locals[0] || zoneContext?.localidadPrincipal || '',
          partido: picked.partidos[0] || null,
          precision: 'aproximada_sn',
          aproximadaSN: true,
          notaSN: 'Dirección S/N (sin numeración municipal). Te lleva a la traza de la calle/ruta; al llegar activá vista Satélite en Maps o llamá por referencia.',
          motivos: [],
          candidatos: [],
        };
      }
    }
  } catch { /* seguimos */ }

  // 4) Photon (Komoot sobre OpenStreetMap, con sesgo al centro de trabajo y búsqueda difusa de calles de barrio)
  try {
    const pUrl = new URL('https://photon.komoot.io/api/');
    pUrl.searchParams.set('q', [entry.calle, loc || 'Buenos Aires'].filter(Boolean).join(', '));
    pUrl.searchParams.set('limit', '5');
    if (zoneContext?.center) {
      pUrl.searchParams.set('lat', String(zoneContext.center.lat));
      pUrl.searchParams.set('lon', String(zoneContext.center.lng));
    } else {
      pUrl.searchParams.set('lat', '-34.48');
      pUrl.searchParams.set('lon', '-58.75');
    }
    const pData = await (await fetch(pUrl)).json();
    const pHits = (pData.features || [])
      .map((f) => {
        const pr = f.properties || {};
        const lat = f.geometry?.coordinates?.[1];
        const lng = f.geometry?.coordinates?.[0];
        return {
          lat,
          lng,
          route: pr.street || pr.name || '',
          locals: [pr.district, pr.locality, pr.city].filter(Boolean),
          partidos: [pr.county, pr.city].filter(Boolean),
          label: [pr.street || pr.name, pr.city || pr.county].filter(Boolean).join(', '),
        };
      })
      .filter((p) => p.lat != null && inZone(p) && streetMatches(entry.calle, p.route))
      .filter((p) => !entry.localidad || localityCheck(entry.localidad, p.locals, p.partidos));

    if (pHits.length) {
      const best = zoneContext?.center
        ? pHits.sort((a, b) => haversineKm(a, zoneContext.center) - haversineKm(b, zoneContext.center))[0]
        : pHits[0];
      if (!zoneContext?.center || haversineKm(best, zoneContext.center) <= 15) {
        return {
          ok: true,
          lat: best.lat,
          lng: best.lng,
          direccion: `${best.route || entry.calle} ${entry.altura || 'S/N'}, ${entry.localidad || best.locals[0] || ''}`.trim(),
          localidad: entry.localidad || best.locals[0] || zoneContext?.localidadPrincipal || '',
          partido: best.partidos[0] || null,
          precision: 'aproximada_sn',
          aproximadaSN: true,
          ubicadaPorZona: true,
          notaSN: 'Calle ubicada por traza en la zona (altura no indexada exactamente). Te lleva directo a la calle; activá vista Satélite al llegar.',
          motivos: [],
          candidatos: [],
        };
      }
    }
  } catch { /* seguimos */ }

  return fail(['Dirección S/N (sin altura): no pude ubicar el complejo o tramo exacto'], barrioCands);
}

/* ---------- Resolver links cortos o coordenadas pegadas desde Google Maps ---------- */

function extractCoordsFromText(str) {
  const s = String(str || '').trim();
  // 1) Pin exacto de Google Maps (!3dLAT!4dLNG)
  const pin = s.match(/!3d(-?\d{1,2}\.\d{3,})!4d(-?\d{1,3}\.\d{3,})/);
  if (pin) return { lat: Number(pin[1]), lng: Number(pin[2]) };
  // 2) Parámetros q=LAT,LNG / ll=LAT,LNG / destination=LAT,LNG
  const param = s.match(/(?:[?&](?:q|query|ll|destination|center)=)(-?\d{1,2}\.\d{3,})\s*(?:,|%2C)\s*(-?\d{1,3}\.\d{3,})/i);
  if (param) return { lat: Number(param[1]), lng: Number(param[2]) };
  // 3) Centro de vista de Google Maps /@-34.4806,-58.9182
  const at = s.match(/@(-?\d{1,2}\.\d{3,}),(-?\d{1,3}\.\d{3,})/);
  if (at) return { lat: Number(at[1]), lng: Number(at[2]) };
  // 4) Coordenadas sueltas pegadas a mano: "-34.48067, -58.91822"
  const raw = s.match(/^\s*(-?\d{1,2}\.\d{3,})\s*[,;\s]\s*(-?\d{1,3}\.\d{3,})\s*$/);
  if (raw) return { lat: Number(raw[1]), lng: Number(raw[2]) };
  return null;
}

export async function resolveGoogleMapsLink(input) {
  const raw = String(input || '').trim();
  if (!raw) throw httpError(400, 'Pegá un link de Google Maps o las coordenadas.');

  let direct = extractCoordsFromText(raw);
  let resolvedUrl = raw;

  // Si es un link corto (maps.app.goo.gl / goo.gl/maps), seguimos la redirección para sacar las coordenadas reales.
  if (!direct && /^https?:\/\/(?:maps\.app\.goo\.gl|goo\.gl\/maps|(?:www\.)?google\.[a-z.]+\/maps)/i.test(raw)) {
    try {
      const res = await fetch(raw, {
        method: 'GET',
        redirect: 'follow',
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; ruta-entregas-zona-norte/0.2)' },
      });
      resolvedUrl = res.url || raw;
      direct = extractCoordsFromText(resolvedUrl);
      if (!direct) {
        const html = (await res.text()).slice(0, 60000);
        direct = extractCoordsFromText(html);
      }
    } catch {
      throw httpError(502, 'No pude abrir ese link corto de Google Maps. Probá copiar la dirección o las coordenadas.');
    }
  }

  if (direct) {
    if (!inZone(direct)) {
      throw httpError(400, `Esas coordenadas (${direct.lat.toFixed(4)}, ${direct.lng.toFixed(4)}) caen fuera de Zona Norte GBA.`);
    }
    // Intentamos sacar un nombre legible de /maps/place/NOMBRE/
    let label = 'Ubicación tomada de Google Maps';
    const placeMatch = resolvedUrl.match(/\/maps\/place\/([^/@?]+)/);
    if (placeMatch) {
      try {
        label = decodeURIComponent(placeMatch[1].replace(/\+/g, ' ')) + ' (Google Maps)';
      } catch { /* dejamos label por defecto */ }
    }
    return { lat: direct.lat, lng: direct.lng, label };
  }

  // Si pegaron un texto de búsqueda en vez de coordenadas, buscamos candidatos con ArcGIS + OSM
  const cands = await searchPlace(raw);
  if (!cands.length) {
    throw httpError(404, 'No pude extraer coordenadas de ese link o texto. En Google Maps mantené apretado el punto y copiá las coordenadas (ej: -34.4806, -58.9182).');
  }
  return cands[0];
}

/* ======================= Búsqueda del punto de partida / lugares ======================= */

export async function searchPlace(text) {
  const q = String(text || '').trim();
  if (!q) return [];
  const full = /argentina/i.test(q) ? q : `${q}, Provincia de Buenos Aires, Argentina`;
  if (geoProvider() === 'google') {
    try {
      const url = new URL('https://maps.googleapis.com/maps/api/geocode/json');
      url.searchParams.set('address', full);
      url.searchParams.set('components', 'country:AR');
      url.searchParams.set('bounds', `${ZONE.south},${ZONE.west}|${ZONE.north},${ZONE.east}`);
      url.searchParams.set('language', 'es');
      url.searchParams.set('key', process.env.GOOGLE_MAPS_API_KEY);
      const data = await (await fetch(url)).json();
      if (data.status === 'ZERO_RESULTS') return [];
      if (data.status === 'OK') {
        return data.results.slice(0, 5).map((r) => ({
          lat: r.geometry.location.lat, lng: r.geometry.location.lng, label: r.formatted_address,
        }));
      }
      console.warn(`[searchPlace] Google Maps respondió ${data.status}; usando motores gratuitos.`);
    } catch (err) {
      console.warn('[searchPlace] Falló Google Maps, usando motores gratuitos:', err.message);
    }
  }
  const out = [];
  // Primero ArcGIS (rápido y encuentra barrios, calles y comercios)
  try {
    const url = new URL(ARCGIS_URL);
    url.searchParams.set('f', 'json');
    url.searchParams.set('SingleLine', full);
    url.searchParams.set('countryCode', 'ARG');
    url.searchParams.set('maxLocations', '5');
    url.searchParams.set('outFields', 'Match_addr,Region');
    url.searchParams.set('searchExtent', `${ZONE.west},${ZONE.south},${ZONE.east},${ZONE.north}`);
    const data = await (await fetch(url)).json();
    for (const c of data.candidates || []) {
      const pt = { lat: c.location?.y, lng: c.location?.x };
      if (inZone(pt) && !isCABAText(c.attributes?.Region)) {
        out.push({ lat: pt.lat, lng: pt.lng, label: c.attributes?.Match_addr || c.address });
      }
    }
  } catch { /* seguimos con Nominatim */ }
  try {
    const rs = await nominatim({
      q: full, limit: '5', viewbox: `${ZONE.west},${ZONE.north},${ZONE.east},${ZONE.south}`,
    });
    for (const r of rs) {
      const pt = { lat: Number(r.lat), lng: Number(r.lon) };
      if (inZone(pt)) out.push({ lat: pt.lat, lng: pt.lng, label: r.display_name });
    }
  } catch { /* sin resultados */ }
  return distinctPlaces(out, 50).slice(0, 6);
}
