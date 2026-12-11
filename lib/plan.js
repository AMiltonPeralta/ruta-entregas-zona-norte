// Orquestación del cálculo: valida, geocodifica, mide por ruta, agrupa y ordena.

import { settingsFrom } from './config.js';
import { missingFieldProblems, httpError } from './extract.js';
import { geocodeEntry, geoProvider } from './geocode.js';
import { drivingKmFrom, routingProvider } from './routing.js';
import { buildStops, orderPlan } from './planner.js';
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
    // Lo que la IA marcó como dudoso y el repartidor no confirmó, no entra al orden.
    const pre = entry.confirmada ? [] : [...entry.problemas];
    const missing = missingFieldProblems(entry);
    if (!entry.calle || !digits(entry.altura)) {
      dudosas.push({ entry, motivos: uniq([...pre, ...missing]), candidatos: [] });
      continue;
    }
    toGeocode.push({ entry, pre: uniq([...pre, ...missing]) });
  }

  const results = await mapLimit(toGeocode, 4, ({ entry }) => geocodeEntry(entry, settings));
  toGeocode.forEach(({ entry, pre }, i) => {
    const r = results[i];
    if (r.ok && !pre.length) {
      located.push({ entry, geo: r });
    } else {
      dudosas.push({
        entry,
        motivos: uniq([...pre, ...r.motivos]),
        candidatos: r.ok ? [{ lat: r.lat, lng: r.lng, label: r.direccion }] : r.candidatos,
      });
    }
  });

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
    settings: { groupKm: settings.groupKm, farKm: settings.farKm },
    proveedores: { mapa: geoProvider(), rutas: routingProvider() },
    ...plan,
    dudosas: dudosas.map((d) => ({ id: d.entry.id, entry: d.entry, motivos: d.motivos, candidatos: d.candidatos })),
    generado: new Date().toISOString(),
  };
}
