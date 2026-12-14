// Orquestación del cálculo: valida, detecta zona de trabajo, geocodifica en 2 pasadas,
// mide por ruta real, agrupa y ordena.

import { settingsFrom } from './config.js';
import { missingFieldProblems, httpError } from './extract.js';
import { geocodeEntry, geoProvider, pickCandidateByZone, findBarrioCandidates, geocodeSinNumero } from './geocode.js';
import { drivingKmFrom, routingProvider } from './routing.js';
import { buildStops, orderPlan } from './planner.js';
import { inferWorkingZone } from './localidades.js';
import { haversineKm } from './geo.js';
import { digits, streetMatches } from './text.js';

const str = (v, max = 300) => (v === null || v === undefined || v === '' ? null : String(v).trim().slice(0, max) || null);

function sanitizeEntry(e, i) {
  const forced =
    e.forced && Number.isFinite(Number(e.forced.lat)) && Number.isFinite(Number(e.forced.lng))
      ? { lat: Number(e.forced.lat), lng: Number(e.forced.lng), label: str(e.forced.label) || 'Ubicación confirmada a mano' }
      : null;
  return {
    id: str(e.id, 60) || `e${i}`,
    calle: str(e.calle),
    altura: str(e.altura, 20),
    localidad: str(e.localidad),
    piso: str(e.piso, 20),
    depto: str(e.depto, 20),
    observaciones: str(e.observaciones, 500),
    destinatario: str(e.destinatario),
    id_envio: str(e.id_envio, 60),
    texto_original: str(e.texto_original, 2000) || '',
    paquetes: Number.isInteger(e.paquetes) && e.paquetes > 0 && e.paquetes < 100 ? e.paquetes : 1,
    problemas: Array.isArray(e.problemas) ? e.problemas.map((p) => String(p)).slice(0, 20) : [],
    confirmada: Boolean(e.confirmada),
    forced,
  };
}

const uniq = (arr) => [...new Set(arr)];

function medianPoint(points) {
  if (!points.length) return null;
  const med = (arr) => {
    const s = [...arr].sort((a, b) => a - b);
    const mid = Math.floor(s.length / 2);
    return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
  };
  return {
    lat: med(points.map((p) => p.lat)),
    lng: med(points.map((p) => p.lng)),
  };
}

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i], i);
      }
    }),
  );
  return out;
}

export async function makePlan(body) {
  const settings = settingsFrom(body?.settings);
  const o = body?.origin;
  if (!o || !Number.isFinite(Number(o.lat)) || !Number.isFinite(Number(o.lng))) {
    throw httpError(400, 'Falta el punto de partida.');
  }
  const origin = { lat: Number(o.lat), lng: Number(o.lng), label: str(o.label) || 'Punto de partida' };
  const entries = (Array.isArray(body.entries) ? body.entries : []).slice(0, 300).map(sanitizeEntry);

  // Pasada 1: inferimos la zona de trabajo a partir de las localidades presentes o elegida por el repartidor.
  let zoneContext = inferWorkingZone(entries, str(body?.workingZone, 50) || 'auto');
  const hasZoneFallback = Boolean(zoneContext.localidadPrincipal || zoneContext.partidos.length);

  const dudosas = [];
  const located = [];
  const toGeocode = [];
  const sinNumeroQueue = [];

  for (const entry of entries) {
    if (entry.forced) {
      located.push({
        entry,
        geo: { lat: entry.forced.lat, lng: entry.forced.lng, direccion: entry.forced.label, localidad: entry.localidad },
      });
      continue;
    }
    // Lo que la IA/OCR marcó como dudoso y el repartidor no confirmó, no entra al orden.
    let pre = entry.confirmada ? [] : [...entry.problemas];
    let missing = missingFieldProblems(entry);
    if (!entry.localidad && hasZoneFallback) {
      missing = missing.filter((m) => !m.includes('Falta la localidad'));
      pre = pre.filter((m) => !m.includes('identificar la localidad') && !m.includes('Falta la localidad'));
    }
    if (!entry.calle) {
      const barrioCands = await findBarrioCandidates(entry, zoneContext);
      dudosas.push({ entry, motivos: uniq([...pre, ...missing]), candidatos: barrioCands });
      continue;
    }
    if (!digits(entry.altura)) {
      // Dirección S/N (Sin Número): la resolvemos en Pasada 2 usando paradas de la misma calle, condominios o traza de ruta.
      const preSinAlt = pre.filter((m) => !m.includes('Altura faltante') && !m.includes('S/N'));
      sinNumeroQueue.push({ entry, pre: preSinAlt });
      continue;
    }
    toGeocode.push({ entry, pre: uniq([...pre, ...missing]) });
  }

  const results = await mapLimit(toGeocode, 4, ({ entry }) => geocodeEntry(entry, settings, zoneContext));
  const pass1Pending = [];

  toGeocode.forEach(({ entry, pre }, i) => {
    const r = results[i];
    if (r.ok && !pre.length) {
      located.push({ entry, geo: r });
    } else {
      pass1Pending.push({ entry, pre, res: r });
    }
  });

  // Calculamos el centro geográfico real (mediana) de todas las paradas ubicadas en la Pasada 1.
  const clusterCenter = located.length ? medianPoint(located.map((x) => x.geo)) : null;
  if (clusterCenter) {
    zoneContext = { ...zoneContext, center: clusterCenter };
  }

  // Pasada 2: para direcciones que quedaron con varios candidatos o sin localidad:
  // 1) Si ya ubicamos otra parada en la MISMA CALLE en este reparto, usamos esa parada como ancla.
  // 2) Si no, chequeamos si exactamente 1 candidato cae dentro del radio de la zona de trabajo (<= 7 km y resto > 9 km).
  const nearKm = settings.zoneRadiusKm || 7;
  const farKm = Math.max(nearKm + 2, 9);

  for (const { entry, pre, res } of pass1Pending) {
    const cands = res.ok ? [{ lat: res.lat, lng: res.lng, label: res.direccion }] : (res.candidatos || []);
    const sameStreetAnchor = located.find(
      (x) => streetMatches(entry.calle, x.entry.calle) || streetMatches(entry.calle, x.geo.direccion),
    );

    if (!pre.length && sameStreetAnchor) {
      if (cands.length > 1) {
        const pickedByStreet = pickCandidateByZone(cands, sameStreetAnchor.geo, 4, 6);
        if (pickedByStreet) {
          located.push({
            entry,
            geo: {
              lat: pickedByStreet.lat,
              lng: pickedByStreet.lng,
              direccion: pickedByStreet.label,
              localidad: entry.localidad || sameStreetAnchor.geo.localidad || zoneContext.localidadPrincipal || '',
              partido: sameStreetAnchor.geo.partido || zoneContext.partidos?.[0] || null,
              precision: 'interpolada',
              ubicadaPorZona: true,
            },
          });
          continue;
        }
      }
      if (!entry.localidad && (sameStreetAnchor.geo.localidad || sameStreetAnchor.entry.localidad)) {
        const retryStreet = await geocodeEntry(
          { ...entry, localidad: sameStreetAnchor.geo.localidad || sameStreetAnchor.entry.localidad },
          settings,
          { ...zoneContext, center: { lat: sameStreetAnchor.geo.lat, lng: sameStreetAnchor.geo.lng } },
        );
        if (retryStreet.ok) {
          located.push({ entry, geo: { ...retryStreet, ubicadaPorZona: true } });
          continue;
        }
      }
    }

    if (!pre.length && zoneContext.center && cands.length > 1) {
      const picked = pickCandidateByZone(cands, zoneContext.center, nearKm, farKm);
      if (picked) {
        located.push({
          entry,
          geo: {
            lat: picked.lat,
            lng: picked.lng,
            direccion: picked.label,
            localidad: entry.localidad || zoneContext.localidadPrincipal || '',
            partido: zoneContext.partidos?.[0] || null,
            precision: 'interpolada',
            ubicadaPorZona: true,
          },
        });
        continue;
      }
      // Si el centro recién se calculó en Pasada 1, probamos una segunda geocodificación con ese centro real
      const retry = await geocodeEntry(entry, settings, zoneContext);
      if (retry.ok) {
        located.push({ entry, geo: retry });
        continue;
      }
      dudosas.push({
        entry,
        motivos: uniq([...pre, ...retry.motivos]),
        candidatos: retry.candidatos || cands,
      });
      continue;
    }

    // Si tiene calle y localidad pero el mapa no tiene esa altura específica indexada en esa localidad
    // (ej: calle de tierra/quintas como Las Truchas 1145 o Directorio 689 en Tortuguitas),
    // intentamos ubicarla por Condominio/Barrio o traza de la calle (StreetName) en la localidad correcta.
    if (
      !pre.length &&
      entry.calle &&
      (!cands.length || res.motivos?.some((m) => m.includes('altura exacta') || m.includes('localidad no coincide')))
    ) {
      const approx = await geocodeSinNumero(entry, settings, zoneContext, sameStreetAnchor || null);
      if (approx.ok) {
        located.push({
          entry,
          geo: {
            ...approx,
            direccion: `${entry.calle} ${entry.altura} (traza aproximada en ${approx.localidad || entry.localidad || ''})`.trim(),
            notaSN: `La altura ${entry.altura} no está indexada exactamente en el mapa; te lleva a la traza de ${entry.calle} en esa zona.`,
          },
        });
        continue;
      }
    }

    dudosas.push({
      entry,
      motivos: uniq([...pre, ...res.motivos]),
      candidatos: cands,
    });
  }

  // Pasada 2B: resolver direcciones S/N (Sin Número) usando complejos, paradas en la misma calle o traza en el mapa.
  for (const { entry, pre } of sinNumeroQueue) {
    if (pre.length) {
      const barrioCands = await findBarrioCandidates(entry, zoneContext);
      dudosas.push({ entry, motivos: uniq([...pre, 'Altura faltante (S/N)']), candidatos: barrioCands });
      continue;
    }
    const sameStreetAnchor = located.find(
      (x) => streetMatches(entry.calle, x.entry.calle) || streetMatches(entry.calle, x.geo.direccion),
    );
    const snRes = await geocodeSinNumero(entry, settings, zoneContext, sameStreetAnchor || null);
    if (snRes.ok) {
      located.push({ entry, geo: snRes });
    } else {
      dudosas.push({ entry, motivos: snRes.motivos, candidatos: snRes.candidatos });
    }
  }

  // Candado anti-desvío: si hay >= 3 paradas ubicadas en una misma zona, ninguna parada automática
  // puede quedar a más de 15 km del centro del reparto (evita que un error de mapa te mande a otro partido).
  let finalLocated = located;
  if (located.length >= 3) {
    const finalCenter = medianPoint(located.map((x) => x.geo));
    const kept = [];
    for (const item of located) {
      const dist = haversineKm(item.geo, finalCenter);
      if (!item.entry.forced && dist > 15) {
        dudosas.push({
          entry: item.entry,
          motivos: [`El mapa la ubicó muy lejos de tu zona de reparto (${Math.round(dist)} km del resto de los pedidos). Revisala antes de ir.`],
          candidatos: [{ lat: item.geo.lat, lng: item.geo.lng, label: item.geo.direccion }],
        });
      } else {
        kept.push(item);
      }
    }
    finalLocated = kept;
  }

  const stops = buildStops(finalLocated, settings);
  const kms = await drivingKmFrom(origin, stops);
  const routable = [];
  stops.forEach((s, i) => {
    if (kms[i] == null) {
      for (const p of s.pedidos) {
        const entry = entries.find((e) => e.id === p.id);
        dudosas.push({
          entry,
          motivos: ['No pude calcular la ruta de manejo hasta esta dirección'],
          candidatos: [{ lat: s.lat, lng: s.lng, label: s.direccion }],
        });
      }
    } else {
      s.km = Math.round(kms[i] * 10) / 10;
      routable.push(s);
    }
  });

  const plan = orderPlan(routable, settings);
  return {
    origin,
    settings: { groupKm: settings.groupKm, farKm: settings.farKm, zoneRadiusKm: nearKm },
    proveedores: { mapa: geoProvider(), rutas: routingProvider() },
    zonaDetectada: zoneContext.nombre || zoneContext.localidadPrincipal
      ? {
          id: zoneContext.id,
          nombre: zoneContext.nombre,
          localidadPrincipal: zoneContext.localidadPrincipal,
          partidos: zoneContext.partidos,
          center: zoneContext.center,
          manual: zoneContext.manual,
        }
      : null,
    ...plan,
    dudosas: dudosas.map((d) => ({ id: d.entry.id, entry: d.entry, motivos: d.motivos, candidatos: d.candidatos })),
    generado: new Date().toISOString(),
  };
}
