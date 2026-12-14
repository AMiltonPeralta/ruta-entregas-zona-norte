// Configuración por defecto. Los umbrales de agrupado y "queda lejos" también se pueden
// cambiar desde la app (botón ⚙️), sin tocar código.

export const DEFAULTS = {
  // Pedidos a menos de esta distancia (en línea recta, entre todos ellos) forman un mismo grupo.
  groupKm: 2.5,
  // Si el grupo más lejano está a más de estos km (por ruta), la app avisa que conviene empezar por ahí.
  farKm: 15,
  // Dos resultados del mapa separados por más de esto se consideran lugares distintos (ambigüedad).
  ambiguityMeters: 400,
  // Dos pedidos ubicados a menos de esto y con la misma altura se toman como la misma parada.
  sameStopMeters: 25,
  // Radio (km) alrededor del centro de trabajo para desambiguar direcciones por zona.
  zoneRadiusKm: 7,
};

// Rectángulo que abarca zona norte del GBA (y alrededores que menciona el pedido:
// Pilar, Escobar, Moreno, Villa Rosa, etc.). Todo lo que caiga afuera se marca como dudoso.
export const ZONE = {
  south: -34.67,
  north: -34.15,
  west: -59.25,
  east: -58.40,
};

export function settingsFrom(input = {}) {
  const num = (v, def, min, max) => {
    const n = Number(v);
    return Number.isFinite(n) && n >= min && n <= max ? n : def;
  };
  return {
    groupKm: num(input.groupKm, DEFAULTS.groupKm, 0.2, 20),
    farKm: num(input.farKm, DEFAULTS.farKm, 1, 200),
    ambiguityMeters: DEFAULTS.ambiguityMeters,
    sameStopMeters: DEFAULTS.sameStopMeters,
    zoneRadiusKm: num(input.zoneRadiusKm, DEFAULTS.zoneRadiusKm, 1, 25),
  };
}
