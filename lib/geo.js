// Cálculos geográficos puros.

import { ZONE } from './config.js';

export function haversineKm(a, b) {
  const R = 6371.0088;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const s =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}

export function inZone(p, zone = ZONE) {
  return (
    Number.isFinite(p.lat) && Number.isFinite(p.lng) &&
    p.lat >= zone.south && p.lat <= zone.north && p.lng >= zone.west && p.lng <= zone.east
  );
}

// Junta puntos que están a menos de `meters` entre sí (se queda con el primero de cada lugar).
export function distinctPlaces(points, meters) {
  const out = [];
  for (const p of points) {
    if (!out.some((q) => haversineKm(p, q) * 1000 < meters)) out.push(p);
  }
  return out;
}
