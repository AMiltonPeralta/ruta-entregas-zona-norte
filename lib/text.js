// Utilidades de texto deterministas (sin IA), afinadas para calles argentinas y errores típicos de OCR.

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
  'pte', 'pres', 'presidente', 'gral', 'grl', 'general', 'dr', 'doctor', 'dra', 'doctora',
  'ing', 'ingeniero', 'cnel', 'coronel', 'tte', 'teniente', 'sgto', 'sargento', 'cabo',
  'cap', 'capitan', 'int', 'intendente', 'gdor', 'gobernador', 'prof', 'profesor',
  'almte', 'almirante', 'cmdro', 'comodoro', 'comod', 'mtro', 'maestro', 'cdte', 'comandante',
  'pbro', 'presbitero', 'mons', 'monseñor', 'monsenor', 'fray', 'sta', 'sto',
  'san', 'santa', 'santo', 'de', 'del', 'la', 'las', 'los', 'el', 'y', 'e', 'al',
]);

// Clave fonética rioplatense para tolerar s/z/c, b/v, y/ll/i, h muda y dobles consonantes ("Cortéz" == "Cortés", "Peruzzoti" == "Peruzzotti").
export function phoneticKey(word) {
  return String(word || '')
    .toLowerCase()
    .replace(/^h+/, '')
    .replace(/([a-z])h([aeiou])/g, '$1$2')
    .replace(/ll/g, 'i')
    .replace(/y/g, 'i')
    .replace(/v/g, 'b')
    .replace(/z/g, 's')
    .replace(/c([ei])/g, 's$1')
    .replace(/qu([ei])/g, 'k$1')
    .replace(/([a-z])\1+/g, '$1');
}

function editDistanceAtMost1(a, b) {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
    } else {
      if (++edits > 1) return false;
      if (a.length > b.length) i++;
      else if (b.length > a.length) j++;
      else {
        i++;
        j++;
      }
    }
  }
  if (i < a.length || j < b.length) edits++;
  return edits <= 1;
}

export function streetTokens(s) {
  // Unimos prefijos con apóstrofe separados por espacio: "O'Higgins" -> "o higgins" -> "ohiggins", "D'Elía" -> "delia"
  const joined = normalize(s).replace(/\b([odl])\s+(higgins|elia|amicis|alessandro|onofrio|agostino|auria)\b/g, '$1$2');
  return joined
    .split(' ')
    .filter((t) => t && !STREET_STOP.has(t) && (t.length >= 3 || /^\d+$/.test(t)));
}

export function tokenMatches(t, r) {
  if (t === r) return true;
  if (/^\d+$/.test(t) || /^\d+$/.test(r)) return t === r;
  if ((r.startsWith(t) && t.length >= 3) || (t.startsWith(r) && r.length >= 4)) return true;
  // Apellidos con O' / D' / L' ("ohiggins" vs "higgins", "delia" vs "elia")
  if (t.length >= 5 && /^[odl]/.test(t) && t.slice(1) === r) return true;
  if (r.length >= 5 && /^[odl]/.test(r) && r.slice(1) === t) return true;
  const pt = phoneticKey(t);
  const pr = phoneticKey(r);
  if (pt.length >= 4 && pt === pr) return true;
  // Tolerancia de 1 letra por OCR en palabras largas (>= 6 letras), ej: "sebastlan" vs "sebastian"
  if (pt.length >= 6 && pr.length >= 6 && editDistanceAtMost1(pt, pr)) return true;
  return false;
}

// ¿El nombre de calle que devolvió el mapa corresponde al que leímos?
// Acepta:
//  1) Todas las palabras de lo leído están en el mapa (ej: "Colón" -> "Cristóbal Colón")
//  2) El mapa guarda solo el apellido principal de un prócer (ej: "Doctor Luis Pasteur" -> "Pasteur", "Cristóbal Colón" -> "Colón")
export function streetMatches(inputStreet, resultStreet) {
  const inp = streetTokens(inputStreet);
  if (!inp.length) return true;
  const res = streetTokens(resultStreet);
  if (!res.length) return false;

  const forward = inp.every((t) => res.some((r) => tokenMatches(t, r)));
  if (forward) return true;

  // Caso prócer / nombre completo en el pedido y solo apellido en el mapa:
  const mainToken = inp[inp.length - 1];
  const reverse =
    res.every((r) => inp.some((t) => tokenMatches(t, r))) &&
    res.some((r) => (r.length >= 4 || /^\d+$/.test(r)) && tokenMatches(mainToken, r));
  return reverse;
}

export function cleanPartido(s) {
  return normalize(s).replace(/\bpartido( de| del)?\b/g, '').replace(/\s+/g, ' ').trim();
}

// Hash corto y estable para generar IDs de paradas.
export function shortHash(s) {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
  return h.toString(36);
}
