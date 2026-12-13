// Orquestación del cálculo: valida, detecta zona de trabajo, geocodifica en 2 pasadas,
// mide por ruta real, agrupa y ordena.

import { settingsFrom } from './config.js';
import { missingFieldProblems, httpError } from './extract.js';
import { geocodeEntry, geoProvider, pickCandidateByZone, findBarrioCandidates } from './geocode.js';
import { drivingKmFrom, routingProvider } from './routing.js';
import { buildStops, orderPlan } from './planner.js';
import { inferWorkingZone } from './localidades.js';
import { digits } from './text.js';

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

  for (const entry of entries) {
    if (entry.forced) {
      located.push({
        entry,
        geo: { lat: entry.forced.lat, lng: entry.forced.lng, direccion: entry.forced.label, localidad: entry.localidad },
      });
      continue;
    }
    // Lo que la IA/OCR marcó como dudoso y el repartidor no confirmó, no entra al orden.
    const pre = entry.confirmada ? [] : [...entry.problemas];
    let missing = missingFieldProblems(entry);
    if (!entry.localidad && hasZoneFallback) {
      missing = missing.filter((m) => !m.includes('Falta la localidad'));
    }
    if (!entry.calle || !digits(entry.altura)) {
      const barrioCands = await findBarrioCandidates(entry, zoneContext);
      dudosas.push({ entry, motivos: uniq([...pre, ...missing]), candidatos: barrioCands });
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

  // Pasada 2: para direcciones que quedaron con varios candidatos o sin localidad,
  // chequeamos si exactamente 1 candidato cae dentro del radio de la zona de trabajo (<= 7 km y resto > 9 km).
  const nearKm = settings.zoneRadiusKm || 7;
  const farKm = Math.max(nearKm + 2, 9);

  for (const { entry, pre, res } of pass1Pending) {
    const cands = res.ok ? [{ lat: res.lat, lng: res.lng, label: res.direccion }] : (res.candidatos || []);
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

    dudosas.push({
      entry,
      motivos: uniq([...pre, ...res.motivos]),
      candidatos: cands,
    });
  }

  const stops = buildStops(located, settings);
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
