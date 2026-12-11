// Utilidades de texto deterministas (sin IA).

export function normalize(s) {
  return String(s ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9ñ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function digits(s) {
  return String(s ?? '').replace(/\D+/g, '');
}

// Palabras que no sirven para comparar nombres de calles (tipos de vía, títulos, artículos).
const STREET_STOP = new Set([
  'av', 'avda', 'avenida', 'calle', 'pje', 'pasaje', 'psje', 'bv', 'bvd', 'boulevard', 'bulevar',
  'diag', 'diagonal', 'ruta', 'rn', 'rp', 'pcial', 'provincial', 'nacional', 'nac', 'cno', 'camino',
  'colectora', 'acceso', 'autopista', 'au',
  'pte', 'pres', 'presidente', 'gral', 'general', 'dr', 'doctor', 'ing', 'ingeniero', 'cnel', 'coronel',
  'tte', 'teniente', 'sgto', 'sargento', 'cabo', 'cap', 'capitan', 'int', 'intendente', 'gdor',
  'gobernador', 'prof', 'profesor', 'almte', 'almirante', 'cmdro', 'comodoro', 'mtro', 'maestro',
  'cdte', 'comandante', 'pbro', 'presbitero', 'mons', 'monseñor', 'monsenor', 'fray', 'sta', 'sto',
  'san', 'santa', 'santo', 'de', 'del', 'la', 'las', 'los', 'el', 'y', 'e', 'al',
]);

export function streetTokens(s) {
  return normalize(s)
    .split(' ')
    .filter((t) => t && !STREET_STOP.has(t) && (t.length >= 3 || /^\d+$/.test(t)));
}

// ¿El nombre de calle que devolvió el mapa corresponde al que leímos?
// Cada palabra significativa de lo leído tiene que aparecer (o ser prefijo/abreviatura) en el resultado.
export function streetMatches(inputStreet, resultStreet) {
  const inp = streetTokens(inputStreet);
  if (!inp.length) return true;
  const res = streetTokens(resultStreet);
  if (!res.length) return false;
  return inp.every((t) =>
    res.some((r) => r === t || (r.startsWith(t) && t.length >= 3) || (t.startsWith(r) && r.length >= 4)),
  );
}

export function cleanPartido(s) {
  return normalize(s).replace(/\bpartido( de)?\b/g, '').replace(/\s+/g, ' ').trim();
}

// Hash corto y estable para generar IDs de paradas.
export function shortHash(s) {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
  return h.toString(36);
}
