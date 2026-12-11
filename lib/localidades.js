// Localidades / barrios de zona norte y el partido al que pertenecen.
// Se usa para (1) acotar la búsqueda en el mapa al partido correcto y
// (2) verificar que el resultado del mapa esté en la localidad que dice el pedido.
// Si una localidad está repartida entre varios partidos, se listan todos.

import { normalize, cleanPartido } from './text.js';

const PARTIDOS = {
  'Tigre': [
    'tigre', 'don torcuato', 'torcuato', 'general pacheco', 'pacheco', 'el talar', 'talar', 'benavidez',
    'rincon de milberg', 'ricardo rojas', 'troncos del talar', 'dique lujan', 'nordelta', 'villa la ñata',
    'el talar de pacheco', 'tigre centro', 'delta',
  ],
  'San Fernando': ['san fernando', 'victoria', 'virreyes'],
  'San Isidro': ['san isidro', 'martinez', 'acassuso', 'beccar', 'boulogne', 'boulogne sur mer', 'villa adelina'],
  'Vicente López': [
    'vicente lopez', 'olivos', 'florida', 'florida oeste', 'munro', 'carapachay', 'villa martelli', 'la lucila',
  ],
  'General San Martín': [
    'san martin', 'general san martin', 'villa ballester', 'jose leon suarez', 'billinghurst', 'san andres',
    'villa maipu', 'villa lynch', 'chilavert',
  ],
  'Malvinas Argentinas': [
    'malvinas argentinas', 'grand bourg', 'los polvorines', 'polvorines', 'pablo nogues', 'nogues',
    'villa de mayo', 'ingeniero adolfo sourdeaux', 'adolfo sourdeaux', 'sourdeaux', 'tierras altas',
    'tortuguitas',
  ],
  'José C. Paz': ['jose c paz', 'jose clemente paz', 'tortuguitas'],
  'Pilar': [
    'pilar', 'del viso', 'presidente derqui', 'derqui', 'villa rosa', 'manzanares', 'fatima', 'la lonja',
    'manuel alberti', 'villa astolfi', 'astolfi', 'zelaya', 'lagomarsino', 'tortuguitas', 'pilar centro',
    'manuel alberti', 'champagnat',
  ],
  'Escobar': [
    'escobar', 'belen de escobar', 'garin', 'ingeniero maschwitz', 'maschwitz', 'maquinista savio',
    'matheu', 'loma verde', 'el cazador',
  ],
  'San Miguel': ['san miguel', 'bella vista', 'muñiz', 'muniz', 'santa maria'],
  'Moreno': ['moreno', 'paso del rey', 'francisco alvarez', 'la reja', 'trujui', 'cuartel v'],
  'Hurlingham': ['hurlingham', 'william morris', 'villa tesei'],
  'Ituzaingó': ['ituzaingo'],
  'Campana': ['campana'],
  'Exaltación de la Cruz': ['capilla del señor', 'los cardales', 'exaltacion de la cruz'],
  'General Rodríguez': ['general rodriguez'],
};

const INDEX = new Map();
for (const [partido, locs] of Object.entries(PARTIDOS)) {
  for (const l of locs) {
    const k = normalize(l);
    if (!INDEX.has(k)) INDEX.set(k, new Set());
    INDEX.get(k).add(partido);
  }
}

// Devuelve los partidos posibles para una localidad, o null si no la conocemos.
export function partidosFor(localidad) {
  const k = normalize(localidad);
  if (!k) return null;
  if (INDEX.has(k)) return [...INDEX.get(k)];
  // Si escribieron el nombre del partido directamente ("Partido de Tigre").
  const cp = cleanPartido(localidad);
  for (const partido of Object.keys(PARTIDOS)) {
    if (normalize(partido) === cp) return [partido];
  }
  return null;
}

export function nameMatches(a, b) {
  const x = cleanPartido(a);
  const y = cleanPartido(b);
  if (!x || !y) return false;
  if (x === y) return true;
  return x.length >= 4 && y.length >= 4 && (x.includes(y) || y.includes(x));
}

export function isKnownLocality(name) {
  return INDEX.has(normalize(name));
}

// ¿El resultado del mapa está en la localidad que dice el pedido?
//  localNames: nombres a nivel localidad/barrio que dio el mapa.
//  partidoNames: nombres a nivel partido que dio el mapa.
// Regla: coincide si el nombre de localidad coincide; o si coincide el partido y el mapa no
// nombra OTRA localidad conocida (ej: pedido "Don Torcuato" y mapa "General Pacheco" => no coincide).
export function localityCheck(inputLocalidad, localNames = [], partidoNames = []) {
  if (!normalize(inputLocalidad)) return true;
  const locals = localNames.filter(Boolean);
  const partidosRes = partidoNames.filter(Boolean);
  if (locals.some((n) => nameMatches(inputLocalidad, n))) return true;
  if (partidosRes.some((n) => nameMatches(inputLocalidad, n))) return true; // escribieron el partido
  const partidos = partidosFor(inputLocalidad);
  if (!partidos) return false;
  const samePartido = partidosRes.some((n) => partidos.some((p) => nameMatches(p, n)));
  if (!samePartido) return false;
  return !locals.some((n) => isKnownLocality(n));
}
