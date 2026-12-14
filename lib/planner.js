// Lógica de orden 100% determinista (sin IA): paradas, grupos por zona y orden de entrega.

import { haversineKm } from './geo.js';
import { digits, normalize, shortHash } from './text.js';

export function entryKey(e) {
  return [normalize(e.calle), digits(e.altura), normalize(e.localidad)].join('|');
}

// Junta pedidos con la misma dirección en una sola parada con varios paquetes.
// located: [{ entry, geo: { lat, lng, direccion, localidad, partido } }]
export function buildStops(located, settings) {
  const stops = [];
  for (const { entry, geo } of located) {
    const k = entryKey(entry);
    const alt = digits(entry.altura);
    let stop = stops.find(
      (s) => s.keys.includes(k) || (s.altura === alt && haversineKm(s, geo) * 1000 < settings.sameStopMeters),
    );
    if (!stop) {
      stop = {
        id: `p${shortHash(k)}`,
        keys: [k],
        lat: geo.lat,
        lng: geo.lng,
        altura: alt,
        direccion: geo.direccion,
        localidad: geo.localidad || entry.localidad || '',
        partido: geo.partido || null,
        confirmadaAMano: Boolean(entry.forced),
        ubicadaPorZona: Boolean(geo.ubicadaPorZona),
        aproximadaSN: Boolean(geo.aproximadaSN),
        notaSN: geo.notaSN || null,
        pedidos: [],
        paquetes: 0,
      };
      stops.push(stop);
    } else if (!stop.keys.includes(k)) {
      stop.keys.push(k);
    }
    stop.pedidos.push(entrySummary(entry));
    stop.paquetes += entry.paquetes || 1;
  }
  return stops;
}

function entrySummary(e) {
  return {
    id: e.id,
    calle: e.calle,
    altura: e.altura,
    localidad: e.localidad,
    piso: e.piso || null,
    depto: e.depto || null,
    observaciones: e.observaciones || null,
    destinatario: e.destinatario || null,
    id_envio: e.id_envio || null,
    texto_original: e.texto_original || '',
    paquetes: e.paquetes || 1,
  };
}

// Agrupamiento jerárquico por "enlace completo": dos grupos se unen solo si TODOS sus pedidos
// quedan a menos de `groupKm` entre sí. Así un grupo nunca se estira en cadena.
// Distancias entre paradas en línea recta (sirven para decidir cercanía, no para mostrar km).
export function clusterStops(stops, groupKm) {
  const n = stops.length;
  const d = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => haversineKm(stops[i], stops[j])));
  let clusters = stops.map((_, i) => [i]);
  for (;;) {
    let best = null;
    for (let a = 0; a < clusters.length; a++) {
      for (let b = a + 1; b < clusters.length; b++) {
        let link = 0;
        for (const i of clusters[a]) for (const j of clusters[b]) link = Math.max(link, d[i][j]);
        if (link <= groupKm && (!best || link < best.link)) best = { a, b, link };
      }
    }
    if (!best) break;
    clusters[best.a] = [...clusters[best.a], ...clusters[best.b]];
    clusters = clusters.filter((_, idx) => idx !== best.b);
  }
  return clusters;
}

export function groupName(stops) {
  const count = new Map();
  for (const s of stops) {
    const name = s.localidad || 'Sin localidad';
    count.set(name, (count.get(name) || 0) + 1);
  }
  return [...count.entries()].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0], 'es'))[0][0];
}

// stops: paradas con `km` (por ruta de manejo desde el punto de partida).
export function orderPlan(stops, settings) {
  const clusters = clusterStops(stops, settings.groupKm);
  const grupos = clusters.map((idx) => {
    const paradas = idx.map((i) => stops[i]).sort((a, b) => b.km - a.km || a.id.localeCompare(b.id));
    return {
      nombre: groupName(paradas),
      kmMax: paradas[0].km,
      kmMin: paradas[paradas.length - 1].km,
      paradas,
    };
  });
  grupos.sort((a, b) => b.kmMax - a.kmMax || a.nombre.localeCompare(b.nombre, 'es'));
  let n = 0;
  for (const g of grupos) for (const p of g.paradas) p.orden = ++n;
  const lejos = grupos.length > 0 && grupos[0].kmMax > settings.farKm;
  return {
    grupos,
    avisoLejos: lejos ? { grupo: grupos[0].nombre, km: grupos[0].kmMax, umbralKm: settings.farKm } : null,
    totalParadas: n,
    totalPaquetes: grupos.reduce((acc, g) => acc + g.paradas.reduce((x, p) => x + p.paquetes, 0), 0),
  };
}
