// Lector gratuito de capturas en español (sin API key) usando Tesseract.js + parser estricto
// para pedidos de Mercado Libre Envíos Extra / Flex en Zona Norte GBA.
// Regla de oro: jamás inventar calle, altura ni localidad. Ante duda o baja nitidez, marcar duda.

import { createWorker } from 'tesseract.js';
import { normalize } from './text.js';
import { findLocalityInText, inferWorkingZone } from './localidades.js';

let workerPromise = null;

async function getSpanishWorker() {
  if (!workerPromise) {
    workerPromise = createWorker('spa').catch((err) => {
      workerPromise = null;
      throw err;
    });
  }
  return workerPromise;
}

// Líneas típicas de la interfaz del celular o de la app que NO son direcciones.
const UI_NOISE = new Set([
  'envios extra', 'envios flex', 'mercado envios', 'mercado libre', 'mis entregas', 'entregas',
  'pendientes', 'en camino', 'entregados', 'entregado', 'no entregado', 'reprogramado',
  'mapa', 'lista', 'escanear', 'buscar', 'filtrar', 'ordenar', 'iniciar recorrido',
  'continuar', 'ver detalle', 'detalles', 'ir al mapa', 'navegar', 'llamar', 'mensajes',
  'ayuda', 'perfil', 'inicio', 'menu', 'volver', 'atras', 'cerrar', 'etiqueta',
  'ver recorrido', 'hoja de ruta', 'paradas', 'tu recorrido', 'recorrido',
  'estoy llegando', 'disponibles', 'agendados', 'mas', 'inicio disponibles agendados mas',
]);

// Pie de tarjeta típico de Envíos Extra: "Entrega 1 unidad | ETIQUETA", "Entrega 2 unidades"
const FOOTER_PKG_RE = /\bentrega\s+(\d{1,2})\s*(?:unidad(?:es)?|paquetes?|bultos?)\b/i;
const UI_STATUS_RE = /\b(?:etiqueta|escanear|reprogramado|entregado|pendiente|en\s+camino|fallido|cancelado|retiro|devoluci[oó]n|ver\s+en\s+mapa|iniciar\s+recorrido|finalizar\s+recorrido|estoy\s+llegando|cierra\s+a\s+las|abre\s+a\s+las|con\s+porter[ií]a)\b/i;

// Palabras que nunca pueden ser el nombre de una calle cuando vienen seguidas de un número.
const NOT_A_STREET_RE = /^(?:zona|con|abierto|cerrado|cierra|estoy|llegando|porteria|entrega|entregas|unidad|unidades|etiqueta|paquete|paquetes|envio|envios|pedido|pedidos|parada|paradas|recorrido|total|subtotal|hora|horario|telefono|cel|dni|cp|piso|lote|manzana|km|min|timbre|porton|casa|depto|dpto|dto|local|oficina|puerta|uf|torre|block|edificio|barrio|comprador|recibe)\b/;

// Calles que empiezan con número de fecha patria o ruta (no confundir ese número con el globo de parada).
const KEEP_LEADING_NUM_RE = /^\s*(?:25\s+de\s+mayo|9\s+de\s+julio|12\s+de\s+octubre|20\s+de\s+junio|1\s+de\s+mayo|3\s+de\s+febrero|11\s+de\s+septiembre|2\s+de\s+abril|4\s+de\s+noviembre|17\s+de\s+agosto|17\s+de\s+octubre|24\s+de\s+marzo|ruta)\b/i;

function isNoiseLine(raw) {
  const t = raw.trim();
  if (!t || t.length < 3) return true;
  const n = normalize(t);
  if (!n || UI_NOISE.has(n)) return true;
  // Encabezados de zona/franja de Envíos Extra ("ZONA 1 | 12:00 a 16:30 hs", "12:00hs a 16:30hs", "#D-34...")
  if (/^zona\s+\d+/i.test(t)) return true;
  if (/^\d{1,2}:\d{2}\s*hs?\s*(?:a|-)\s*\d{1,2}:\d{2}\s*hs?/i.test(t)) return true;
  if (/^#?[A-Z]-\d{1,4}/i.test(t)) return true;
  if (/^(?:abierto|cerrado)\s*[·•\-]/i.test(t)) return true;
  // Hora / batería / señal de barra superior del celular ("09:41", "4G 88%", "14:00 - 18:00 hs")
  if (/^\d{1,2}:\d{2}(\s*(hs|am|pm))?(\s*[-a]\s*\d{1,2}:\d{2}(\s*(hs|am|pm))?)?$/i.test(t)) return true;
  if (/^(\d{1,3}%|\dG|LTE|5G|4G|VoLTE|\s|[|•·])+$/i.test(t)) return true;
  // Solo número suelto o contador ("1/12", "#4", "Parada 3") — OJO: NO descartar alturas de 3-5 dígitos solas (ej: "1680" en línea envuelta)
  if (/^(parada|orden|entrega|ruta)?\s*#?\d{1,2}(\s*\/\s*\d{1,3})?$/i.test(t)) return true;
  return false;
}

// Detecta piso / depto / código postal dentro de una línea
function extractExtras(text) {
  let rest = text;
  let piso = null;
  let depto = null;
  let codigo_postal = null;

  const cpMatch = rest.match(/\b(?:CP\s*)?([AB]\d{4}[A-Z]{0,3})\b|\bCP\s*(\d{4})\b|\((\d{4})\)/i);
  if (cpMatch) {
    codigo_postal = (cpMatch[1] || cpMatch[2] || cpMatch[3]).toUpperCase();
    rest = rest.replace(cpMatch[0], ' ');
  }

  // Piso y depto: "Piso 3 Dto B", "3° B", "PB 2", "Depto 4"
  const pisoMatch = rest.match(/\b(?:piso\s*(\d{1,2}|pb)|(\d{1,2})\s*[°º]\s*(?:piso)?)\b/i);
  if (pisoMatch) {
    piso = (pisoMatch[1] || pisoMatch[2]).toUpperCase();
    rest = rest.replace(pisoMatch[0], ' ');
  }
  const dptoMatch = rest.match(/\b(?:depto\.?|dpto\.?|dto\.?|uf)\s*([a-z0-9]{1,4})\b/i);
  if (dptoMatch) {
    depto = dptoMatch[1].toUpperCase();
    rest = rest.replace(dptoMatch[0], ' ');
  }

  return { rest: rest.replace(/\s+/g, ' ').trim(), piso, depto, codigo_postal };
}

function cleanPunct(s) {
  return String(s || '')
    .replace(/^[\s,.;:·•\-–—#|]+|[\s,.;:·•\-–—|]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripLeadingBadge(line) {
  let s = line
    .replace(/^\s*(?:pedido|env[ií]o|parada)\s*#?\d{1,8}\s*[·•\-–—:.)]?\s*/i, '')
    // Cuadrito verde de número de parada que Tesseract a veces lee como "[6]", "[e]", "Le)", "(8)", "|7|"
    .replace(/^\s*[\[\(\{«|]?\s*[A-Za-z0-9]{1,3}\s*[\]\)\}»|]\s+/, '')
    .replace(/^\s*[O©@®|•·►▸>\-«»]+\s+/i, '')
    .trim();
  if (!KEEP_LEADING_NUM_RE.test(s)) {
    s = s.replace(/^\s*[\(\[\{]?\d{1,2}[\)\]\}.:\-]?\s+/, '').trim();
  }
  // Letra suelta de un ícono mal leído antes de Calle / Av. / Ruta (ej: "E Calle Cañonera Tortuga 1978")
  s = s.replace(/^\s*[A-Za-z]\s+(?=(?:calle|av\.?|avda\.?|avenida|ruta|pje\.?|pasaje|bv\.?|boulevard|diag\.?|diagonal)\b)/i, '').trim();
  return s;
}

function cleanObsNoise(s) {
  const c = cleanPunct(s)
    // Sacamos basura corta de íconos OCR como "17)", "e?)", "Y", "SN" sueltos
    .replace(/^(?:\d{1,2}[)\]]|[a-zA-Z]\?[)\]]|[Yy]|S\/?N)\s*(?:[·•\-|]\s*)?/, '')
    .replace(/\s*(?:[·•\-|]\s*)?(?:\d{1,2}[)\]]|[a-zA-Z]\?[)\]]|[Yy])$/, '')
    .trim();
  if (!c || /^(\d{1,2}[)\]]|[a-zA-Z]\??[)\]]?|[Yy])$/.test(c)) return '';
  return c;
}

// Si el nombre de la calle quedó pegado con la localidad al final (ej: "cortéz pilar" en "cortéz pilar 2100"), lo separamos.
function splitTrailingLocalityFromStreet(calle) {
  const loc = findLocalityInText(calle);
  if (!loc) return { calle, extraLoc: null };
  const normCalle = normalize(calle);
  const normLoc = normalize(loc);
  if (normCalle.endsWith(' ' + normLoc)) {
    const idx = calle.toLowerCase().lastIndexOf(loc.toLowerCase());
    if (idx > 2) {
      const trimmed = cleanPunct(calle.slice(0, idx));
      if (trimmed.length >= 3 && !/^(?:av|avda|avenida|calle|ruta|pasaje|pje)$/i.test(normalize(trimmed))) {
        return { calle: trimmed, extraLoc: loc };
      }
    }
  }
  return { calle, extraLoc: null };
}

// Intenta extraer { calle, altura, sinNumero, tail, extraLoc } de una línea con formato de dirección argentina.
function matchStreetLine(line) {
  if (FOOTER_PKG_RE.test(line) || UI_STATUS_RE.test(line)) return null;

  const s = stripLeadingBadge(line);
  if (!s) return null;

  // Caso 0: Ruta con número + S/N o SN (ej: "Calle Ruta Provincial 25 SN - Barrio Boca Ratón")
  const routeSn = s.match(/^((?:calle\s+)?(?:ex\s+)?ruta\s+(?:nacional|provincial|nac\.?|prov\.?)?\s*\d{1,4})\s+(?:s\/?n|sin\s+n[uú]mero)\b(.*)$/i);
  if (routeSn) {
    const calleR = cleanPunct(routeSn[1].replace(/^calle\s+/i, ''));
    return { calle: calleR, altura: null, sinNumero: true, tail: cleanPunct(routeSn[2]), extraLoc: null };
  }

  // Caso 1: Calle + S/N o SN (sin número de puerta antes de SN)
  const sn = s.match(/^([A-Za-zÁÉÍÓÚÜÑáéíóúüñ.'°º/\-\s]{3,55}?)\s+(?:s\/?n|sin\s+n[uú]mero)\b(.*)$/i);
  if (sn && /[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]{3}/.test(sn[1])) {
    const { calle: calleSn, extraLoc } = splitTrailingLocalityFromStreet(cleanPunct(sn[1]));
    if (NOT_A_STREET_RE.test(normalize(calleSn))) return null;
    return { calle: calleSn, altura: null, sinNumero: true, tail: cleanPunct(sn[2]), extraLoc };
  }

  // Caso 2: Calle + [,/N°/#] + Altura (1 a 5 dígitos)
  const m = s.match(
    /^((?:25\s+de\s+mayo|9\s+de\s+julio|12\s+de\s+octubre|20\s+de\s+junio|1\s+de\s+mayo|3\s+de\s+febrero|11\s+de\s+septiembre|2\s+de\s+abril|4\s+de\s+noviembre|17\s+de\s+agosto|17\s+de\s+octubre|24\s+de\s+marzo|(?:calle\s+)?(?:ex\s+)?ruta\s+(?:nacional|provincial|nac\.?|prov\.?)?\s*\d{1,4}|(?:calle|diag\.?|diagonal|av\.?|avda\.?)\s+\d{1,4}|[A-Za-zÁÉÍÓÚÜÑáéíóúüñ][A-Za-zÁÉÍÓÚÜÑáéíóúüñ.'°º/\-\s]{2,52}?))\s*(?:[,]\s*|\s+)(?:n[°º]?\s*|#\s*)?(\d{1,5}(?:[.,]\d{3})?)(?=\s*(?:$|[,;·•\-–—(/|]|\b(?:s\/?n|piso|dpto|depto|dto|pb|casa|lote|timbre|entre|esq|esquina|cp|[ab]\d{4})\b|[A-ZÁÉÍÓÚÑ]))(.*)$/i,
  );
  if (!m) return null;

  const { calle, extraLoc } = splitTrailingLocalityFromStreet(cleanPunct(m[1]));
  const alturaRaw = m[2].replace(/[.,]/g, '');
  const tail = cleanPunct(m[3]);

  const normCalle = normalize(calle);
  if (!normCalle || calle.length < 3) return null;
  if (NOT_A_STREET_RE.test(normCalle)) return null;
  if (/^ruta\s*$/.test(normCalle)) return null;

  return { calle, altura: alturaRaw, sinNumero: false, tail, extraLoc };
}

// Pura y testeable: recibe líneas [{ text, confidence }] del OCR y devuelve pedidos estructurados.
export function parseOcrLines(rawLines, zonaHint = null) {
  const cleanedLines = rawLines
    .map((l) => ({
      text: String(typeof l === 'string' ? l : l.text || '').replace(/\s+/g, ' ').trim(),
      confidence: typeof l === 'object' && Number.isFinite(l.confidence) ? l.confidence : 90,
    }))
    .filter((l) => !isNoiseLine(l.text));

  // Unimos líneas partidas de calles largas cuya altura quedó en la línea siguiente
  // (ej: "34 Calle Bergantin Republica" + "\n1680 @" -> "34 Calle Bergantin Republica 1680")
  const lines = [];
  for (let k = 0; k < cleanedLines.length; k++) {
    const cur = cleanedLines[k];
    const next = cleanedLines[k + 1];
    if (
      next &&
      !matchStreetLine(cur.text) &&
      !FOOTER_PKG_RE.test(cur.text) &&
      !UI_STATUS_RE.test(cur.text) &&
      /^(?:\d{1,5}(?:[.,]\d{3})?|s\/?n)\b/i.test(next.text) &&
      !findLocalityInText(cur.text)
    ) {
      const merged = `${cur.text} ${next.text}`;
      if (matchStreetLine(merged)) {
        lines.push({ text: merged, confidence: Math.max(cur.confidence, next.confidence) });
        k++;
        continue;
      }
    }
    lines.push(cur);
  }

  const pedidos = [];
  let i = 0;

  while (i < lines.length) {
    const cur = lines[i];

    // Pie de tarjeta suelto justo después de un pedido: adjuntar cantidad de paquetes, nunca tomarlo como calle.
    const footerCur = cur.text.match(FOOTER_PKG_RE);
    if (footerCur) {
      if (pedidos.length > 0 && pedidos[pedidos.length - 1].paquetes == null) {
        pedidos[pedidos.length - 1].paquetes = Number(footerCur[1]);
      }
      i++;
      continue;
    }

    const parsed = matchStreetLine(cur.text);
    if (!parsed) {
      i++;
      continue;
    }

    const usedLines = [cur.text];
    let minConf = cur.confidence;
    let { rest: tailClean, piso, depto, codigo_postal } = extractExtras(parsed.tail);
    let localidad = parsed.extraLoc || findLocalityInText(cur.text) || findLocalityInText(tailClean);
    const obsParts = [];

    if (tailClean) {
      let rem = tailClean
        .replace(/\b(?:buenos\s+aires|provincia\s+de\s+buenos\s+aires|gba|argentina)\b/gi, ' ')
        .trim();
      if (localidad) {
        rem = rem.replace(new RegExp(localidad.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'), ' ');
      }
      rem = cleanObsNoise(rem);
      if (rem && rem.length >= 2) obsParts.push(rem);
    }

    let paquetes = null;
    let id_envio = null;
    const idMatch = cur.text.match(/(?:pedido|env[ií]o)\s*#?(\d{4,14})/i);
    if (idMatch) id_envio = idMatch[1];

    // Miramos hasta 3 líneas siguientes de la misma tarjeta hasta toparnos con otra dirección o con el pie "Entrega X unidad"
    let look = 1;
    while (look <= 3 && i + look < lines.length) {
      const nxt = lines[i + look];

      const footerNext = nxt.text.match(FOOTER_PKG_RE);
      if (footerNext) {
        paquetes = Number(footerNext[1]);
        usedLines.push(nxt.text);
        look++;
        break;
      }
      if (UI_STATUS_RE.test(nxt.text)) {
        look++;
        break;
      }
      if (matchStreetLine(nxt.text)) break;

      const pkgMatch = nxt.text.match(/\b(\d{1,2})\s*(?:paquetes?|unidades|bultos?)\b/i);
      const locInNext = findLocalityInText(nxt.text);
      const extNext = extractExtras(nxt.text);
      const looksLikeRef =
        /\b(timbre|port[oó]n|rejas?|casa|esquina|entre|piso|depto|dpto|dto|recibe|guardia|oficina|local|lote|barrio)\b/i.test(
          nxt.text,
        );

      if (!localidad && locInNext) {
        localidad = locInNext;
        usedLines.push(nxt.text);
        minConf = Math.min(minConf, nxt.confidence);
        if (!piso && extNext.piso) piso = extNext.piso;
        if (!depto && extNext.depto) depto = extNext.depto;
        if (!codigo_postal && extNext.codigo_postal) codigo_postal = extNext.codigo_postal;
        if (pkgMatch) paquetes = Number(pkgMatch[1]);
        look++;
        continue;
      }

      if (pkgMatch || extNext.piso || extNext.depto || extNext.codigo_postal || looksLikeRef) {
        usedLines.push(nxt.text);
        minConf = Math.min(minConf, nxt.confidence);
        if (pkgMatch) paquetes = Number(pkgMatch[1]);
        if (!piso && extNext.piso) piso = extNext.piso;
        if (!depto && extNext.depto) depto = extNext.depto;
        if (!codigo_postal && extNext.codigo_postal) codigo_postal = extNext.codigo_postal;
        const cleanObs = cleanPunct(extNext.rest.replace(/\b\d{1,2}\s*(?:paquetes?|unidades|bultos?)\b/gi, ''));
        if (cleanObs) obsParts.push(cleanObs);
        look++;
        continue;
      }

      // Si es una línea corta (ej: nombre del comprador o localidad con typo parcial), la avanzamos solo si no estamos ya en la 3ra línea.
      if (look === 1 && nxt.text.length <= 40) {
        const cleanedShort = cleanObsNoise(nxt.text);
        usedLines.push(nxt.text);
        if (cleanedShort) obsParts.push(cleanedShort);
        look++;
        continue;
      }

      break;
    }

    const dudas = [];
    let legible = true;
    if (minConf < 45) {
      legible = false;
      dudas.push('Texto con baja nitidez en la captura: verificá calle y altura');
    }
    if (parsed.sinNumero || !parsed.altura) {
      dudas.push('No aparece número de puerta (S/N o cortado)');
    }

    pedidos.push({
      texto_original: usedLines.join(' · '),
      calle: parsed.calle,
      altura: parsed.altura,
      localidad: localidad || null,
      localidad_inferida: false,
      codigo_postal,
      piso,
      depto,
      observaciones: obsParts.length ? obsParts.join(' · ') : null,
      destinatario: null,
      id_envio,
      paquetes,
      legible,
      dudas,
    });

    i += look;
  }

  // Inteligencia de zona dentro de la captura: si algunos pedidos tienen localidad y otros no,
  // completamos los faltantes con la localidad dominante (o con el hint de zona elegido).
  const batchZone = inferWorkingZone(pedidos);
  const fallbackLocalidad = batchZone.localidadPrincipal || (zonaHint ? String(zonaHint).trim() : null);

  for (const p of pedidos) {
    if (!p.localidad && fallbackLocalidad) {
      p.localidad = fallbackLocalidad;
      p.localidad_inferida = true;
    } else if (!p.localidad) {
      p.dudas.push('No pude identificar la localidad en la captura');
    }
  }

  return pedidos;
}

export async function extractWithFreeOcr({ base64, zonaHint = null }) {
  const buf = Buffer.from(base64, 'base64');
  const worker = await getSpanishWorker();
  const { data } = await worker.recognize(buf, {}, { blocks: true });

  const rawLines = [];
  for (const block of data.blocks || []) {
    for (const para of block.paragraphs || []) {
      for (const line of para.lines || []) {
        rawLines.push({ text: line.text, confidence: line.confidence });
      }
    }
  }
  if (!rawLines.length) {
    for (const t of String(data.text || '').split(/\r?\n/)) {
      rawLines.push({ text: t, confidence: Number.isFinite(data.confidence) ? data.confidence : 85 });
    }
  }

  const pedidos = parseOcrLines(rawLines, zonaHint);
  const notas =
    pedidos.length === 0
      ? 'El lector OCR no encontró direcciones claras con calle y altura en esta imagen. Revisá que la captura sea nítida o cargala a mano.'
      : null;

  return { pedidos, notas, rawText: data.text || '' };
}
