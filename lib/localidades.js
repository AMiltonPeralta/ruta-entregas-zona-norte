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
    'villa maipu', 'villa lynch', 'chilavert', 'loma hermosa',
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

function prettyLocality(s) {
  return s
    .split(' ')
    .map((w) => (['de', 'del', 'la', 'las', 'los'].includes(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(' ')
    .replace(/^belen /i, 'Belén ')
    .replace(/\bfatima\b/i, 'Fátima')
    .replace(/\bjose\b/i, 'José')
    .replace(/\bleon\b/i, 'León')
    .replace(/\bsuarez\b/i, 'Suárez')
    .replace(/\bmarquez\b/i, 'Márquez')
    .replace(/\bmartinez\b/i, 'Martínez')
    .replace(/\bmartin\b/i, 'Martín')
    .replace(/\blopez\b/i, 'López')
    .replace(/\bgarin\b/i, 'Garín')
    .replace(/\bnogues\b/i, 'Nogués')
    .replace(/\bbenavidez\b/i, 'Benavídez')
    .replace(/\brincon\b/i, 'Rincón')
    .replace(/\blujan\b/i, 'Luján')
    .replace(/\brodriguez\b/i, 'Rodríguez')
    .replace(/\bituzaingo\b/i, 'Ituzaingó')
    .replace(/\bexaltacion\b/i, 'Exaltación');
}

export const CP_TO_LOCALIDAD = {
  '1611': 'Don Torcuato',
  '1617': 'General Pacheco',
  '1618': 'El Talar',
  '1648': 'Tigre',
  '1621': 'Benavídez',
  '1624': 'Rincón de Milberg',
  '1613': 'Los Polvorines',
  '1615': 'Grand Bourg',
  '1667': 'Tortuguitas',
  '1614': 'Villa de Mayo',
  '1612': 'Ing. Adolfo Sourdeaux',
  '1665': 'José C. Paz',
  '1629': 'Pilar',
  '1669': 'Del Viso',
  '1635': 'Presidente Derqui',
  '1631': 'Villa Rosa',
  '1633': 'Fátima',
  '1625': 'Belén de Escobar',
  '1619': 'Garín',
  '1623': 'Ingeniero Maschwitz',
  '1620': 'Maquinista Savio',
  '1627': 'Matheu',
  '1663': 'San Miguel',
  '1661': 'Bella Vista',
  '1642': 'San Isidro',
  '1640': 'Martínez',
  '1609': 'Boulogne',
  '1607': 'Villa Adelina',
  '1643': 'Beccar',
  '1641': 'Acassuso',
  '1638': 'Vicente López',
  '1636': 'Olivos',
  '1602': 'Florida',
  '1605': 'Munro',
  '1603': 'Villa Martelli',
  '1637': 'La Lucila',
  '1606': 'Carapachay',
  '1646': 'San Fernando',
  '1644': 'Victoria',
  '1645': 'Virreyes',
  '1650': 'General San Martín',
  '1653': 'Villa Ballester',
  '1655': 'José León Suárez',
  '1657': 'Loma Hermosa',
  '1744': 'Moreno',
  '1742': 'Paso del Rey',
  '1738': 'La Reja',
  '1746': 'Francisco Álvarez',
  '1686': 'Hurlingham',
  '1688': 'Villa Tesei',
  '1714': 'Ituzaingó',
};

export function localityFromPostalCode(text) {
  const s = String(text || '');
  if (!s) return null;
  // Formato explícito argentino B1611 / B1611AAA / CP 1611
  const cpa = s.match(/\b(?:CP\s*)?[AB](\d{4})[A-Z]{0,3}\b/i);
  if (cpa && CP_TO_LOCALIDAD[cpa[1]]) return CP_TO_LOCALIDAD[cpa[1]];
  // 4 dígitos precedidos por CP, coma, guion o entre paréntesis (para no confundir con altura de calle)
  const re = /(?:CP\s*|,\s*|\(\s*|[-·]\s*)(16\d{2}|17\d{2})\b/gi;
  let m;
  while ((m = re.exec(s)) !== null) {
    if (CP_TO_LOCALIDAD[m[1]]) return CP_TO_LOCALIDAD[m[1]];
  }
  return null;
}

const SORTED_LOCALIDADES = [...INDEX.keys()].sort((a, b) => b.length - a.length);

// Busca una localidad conocida de Zona Norte dentro de un texto (palabra completa o código postal).
export function findLocalityInText(text) {
  const n = normalize(text);
  if (n) {
    for (const loc of SORTED_LOCALIDADES) {
      const re = new RegExp(`(^|\\s)${loc}(\\s|$)`);
      if (re.test(n)) return prettyLocality(loc);
    }
  }
  return localityFromPostalCode(text);
}

export const ZONA_CORREDORES = [
  {
    id: 'torcuato_tigre',
    nombre: 'Don Torcuato / Tigre / Pacheco',
    localidadPrincipal: 'Don Torcuato',
    partidos: ['Tigre'],
    center: { lat: -34.470, lng: -58.610 },
  },
  {
    id: 'malvinas',
    nombre: 'Grand Bourg / Polvorines / Tortuguitas',
    localidadPrincipal: 'Grand Bourg',
    partidos: ['Malvinas Argentinas', 'José C. Paz'],
    center: { lat: -34.485, lng: -58.725 },
  },
  {
    id: 'pilar',
    nombre: 'Pilar / Del Viso / Derqui / Villa Rosa',
    localidadPrincipal: 'Pilar',
    partidos: ['Pilar'],
    center: { lat: -34.458, lng: -58.880 },
  },
  {
    id: 'escobar',
    nombre: 'Escobar / Garín / Maschwitz',
    localidadPrincipal: 'Belén de Escobar',
    partidos: ['Escobar'],
    center: { lat: -34.375, lng: -58.765 },
  },
  {
    id: 'san_miguel',
    nombre: 'San Miguel / Bella Vista / José C. Paz',
    localidadPrincipal: 'San Miguel',
    partidos: ['San Miguel', 'José C. Paz'],
    center: { lat: -34.535, lng: -58.730 },
  },
  {
    id: 'san_isidro',
    nombre: 'San Isidro / Martínez / Vicente López',
    localidadPrincipal: 'San Isidro',
    partidos: ['San Isidro', 'Vicente López', 'San Fernando'],
    center: { lat: -34.495, lng: -58.515 },
  },
  {
    id: 'san_martin',
    nombre: 'San Martín / Villa Ballester',
    localidadPrincipal: 'General San Martín',
    partidos: ['General San Martín'],
    center: { lat: -34.558, lng: -58.545 },
  },
  {
    id: 'moreno',
    nombre: 'Moreno / Paso del Rey',
    localidadPrincipal: 'Moreno',
    partidos: ['Moreno'],
    center: { lat: -34.635, lng: -58.795 },
  },
];

// Deduce la zona de trabajo de la jornada a partir de la elección del repartidor o de las localidades
// que aparecen en los pedidos cargados.
export function inferWorkingZone(entries = [], selectedZoneId = 'auto') {
  const locCounts = new Map();
  const partidoCounts = new Map();
  for (const e of entries) {
    const loc = String(e?.localidad || '').trim();
    if (!loc) continue;
    const key = normalize(loc);
    if (!key) continue;
    const prev = locCounts.get(key) || { name: loc, count: 0 };
    prev.count += 1;
    locCounts.set(key, prev);

    const ps = partidosFor(loc) || [];
    for (const p of ps) {
      partidoCounts.set(p, (partidoCounts.get(p) || 0) + 1);
    }
  }
  const localidadesVistas = [...locCounts.values()]
    .sort((a, b) => b.count - a.count)
    .map((x) => x.name);

  if (selectedZoneId && selectedZoneId !== 'auto') {
    const preset = ZONA_CORREDORES.find((z) => z.id === selectedZoneId);
    if (preset) {
      return {
        id: preset.id,
        nombre: preset.nombre,
        localidadPrincipal: preset.localidadPrincipal,
        localidadesVistas,
        partidos: [...preset.partidos],
        center: { ...preset.center },
        manual: true,
      };
    }
  }

  if (!localidadesVistas.length) {
    return {
      id: 'auto',
      nombre: null,
      localidadPrincipal: null,
      localidadesVistas: [],
      partidos: [],
      center: null,
      manual: false,
    };
  }

  const localidadPrincipal = localidadesVistas[0];
  const sortedPartidos = [...partidoCounts.entries()].sort((a, b) => b[1] - a[1]);
  const topCount = sortedPartidos[0]?.[1] || 0;
  // Partidos dominantes (si uno domina o empatan)
  const partidos = sortedPartidos
    .filter(([, c]) => c >= Math.max(1, Math.ceil(topCount * 0.5)))
    .map(([p]) => p);

  // Buscamos si algún corredor conocido coincide con el partido principal para tener un centro de referencia inicial
  const matchedPreset = ZONA_CORREDORES.find((z) =>
    partidos.length ? z.partidos.includes(partidos[0]) : false,
  );
  const nombre =
    localidadesVistas.length > 1 && partidos[0]
      ? `${localidadPrincipal} / ${partidos[0]} y alrededores`
      : localidadPrincipal;

  return {
    id: 'auto',
    nombre,
    localidadPrincipal,
    localidadesVistas,
    partidos: partidos.length ? partidos : (partidosFor(localidadPrincipal) || []),
    center: matchedPreset ? { ...matchedPreset.center } : null,
    manual: false,
  };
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
  // Si el mapa informa explícitamente OTRA localidad conocida (ej: pedí "Tigre" o "Pilar" y el mapa dice "El Talar" o "Del Viso"), NO coincide.
  if (locals.some((n) => isKnownLocality(n))) return false;
  if (partidosRes.some((n) => nameMatches(inputLocalidad, n))) return true;
  const partidos = partidosFor(inputLocalidad);
  if (!partidos) return false;
  return partidosRes.some((n) => partidos.some((p) => nameMatches(p, n)));
}
