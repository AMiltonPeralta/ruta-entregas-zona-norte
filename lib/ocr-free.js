// Lector gratuito de capturas en español (sin API key) usando Tesseract.js + parser estricto
// para pedidos de Mercado Libre Envíos Extra / Flex en Zona Norte GBA.
// Regla de oro: jamás inventar calle, altura ni localidad. Ante duda o baja nitidez, marcar duda.

import { createWorker } from 'tesseract.js';
import { normalize } from './text.js';
import { findLocalityInText } from './localidades.js';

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
  'ayuda', 'perfil', 'inicio', 'menu', 'volver', 'atras', 'cerrar',
]);

function isNoiseLine(raw) {
  const t = raw.trim();
  if (!t || t.length < 3) return true;
  const n = normalize(t);
  if (!n || UI_NOISE.has(n)) return true;
  // Hora / batería / señal de barra superior del celular ("09:41", "4G 88%", "14:00 - 18:00 hs")
  if (/^\d{1,2}:\d{2}(\s*(hs|am|pm))?(\s*[-a]\s*\d{1,2}:\d{2}(\s*(hs|am|pm))?)?$/i.test(t)) return true;
  if (/^(\d{1,3}%|\dG|LTE|5G|4G|VoLTE|\s|[|•·])+$/i.test(t)) return true;
  // Solo número suelto o contador ("1/12", "#4", "Parada 3")
  if (/^(parada|orden|entrega|ruta)?\s*#?\d{1,3}(\s*\/\s*\d{1,3})?$/i.test(t)) return true;
  return false;
}

// Detecta piso / depto / observaciones comunes dentro de una línea
function extractExtras(text) {
  let rest = text;
  let piso = null;
  let depto = null;
  let codigo_postal = null;

  // Código postal argentino: B1611, CP 1629, (1648), B1629AAA
  const cpMatch = rest.match(/\b(?:CP\s*)?([AB]?\d{4}[A-Z]{0,3})\b/i);
  if (cpMatch) {
    // Evitar confundir una altura de 4 dígitos pegada a la calle con un CP:
    // solo tomamos CP si tiene letra (B1629), dice "CP", está entre paréntesis, o va antes de una localidad.
    const full = cpMatch[0];
    const hasHint = /^[AB]\d{4}/i.test(cpMatch[1]) || /^CP/i.test(full) || new RegExp(`\\(${cpMatch[1]}\\)`).test(rest);
    if (hasHint) {
      codigo_postal = cpMatch[1].toUpperCase();
      rest = rest.replace(cpMatch[0], ' ');
    }
  }

  // Piso y depto: "Piso 3 Dto B", "3° B", "PB 2", "Depto 4"
  const pisoMatch = rest.match(/\b(?:piso\s*(\d{1,2}|pb)|(\d{1,2})\s*[°º]\s*(?:piso)?)\b/i);
  if (pisoMatch) {
    piso = (pisoMatch[1] || pisoMatch[2]).toUpperCase();
    rest = rest.replace(pisoMatch[0], ' ');
  }
  const dptoMatch = rest.match(/\b(?:depto\.?|dpto\.?|dto\.?|uf|unidad)\s*([a-z0-9]{1,4})\b/i);
  if (dptoMatch) {
    depto = dptoMatch[1].toUpperCase();
    rest = rest.replace(dptoMatch[0], ' ');
  }

  return { rest: rest.replace(/\s+/g, ' ').trim(), piso, depto, codigo_postal };
}

function cleanPunct(s) {
  return String(s || '')
    .replace(/^[\s,.;:·•\-–—#]+|[\s,.;:·•\-–—]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

// Intenta extraer { calle, altura, sinNumero, tail } de una línea con formato de dirección argentina.
function matchStreetLine(line) {
  // Limpiamos prefijos de viñeta o numeración de lista ("1. ", "• ", "#3 - ", "Pedido #4011 · ")
  let s = line
    .replace(/^\s*(?:pedido|env[ií]o|parada)?\s*#?\d{1,8}\s*[·•\-–—:.)]\s*/i, '')
    .replace(/^\s*[\d]{1,2}[.)\-]\s+/, '')
    .replace(/^\s*[•·►▸>\-]\s+/, '')
    .trim();

  if (!s) return null;

  // Caso 1: Calle + S/N (sin número explícito)
  const sn = s.match(/^([A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9.'°º\s]{3,55}?)\s+(?:s\/n|sin\s+n[uú]mero)\b(.*)$/i);
  if (sn && /[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]{3}/.test(sn[1])) {
    return { calle: cleanPunct(sn[1]), altura: null, sinNumero: true, tail: cleanPunct(sn[2]) };
  }

  // Caso 2: Calle + Altura (1 a 5 dígitos, ej: "Rivadavia 660", "Av. del Libertador 13000", "Ruta 202 1500", "25 de Mayo 800")
  // Cuidamos que calles con número en el nombre ("25 de Mayo 800", "9 de Julio 1200", "Ruta 8 1400") tomen el ÚLTIMO número de puerta antes de coma/fin/localidad.
  const m = s.match(
    /^((?:25\s+de\s+mayo|9\s+de\s+julio|12\s+de\s+octubre|20\s+de\s+junio|1\s+de\s+mayo|3\s+de\s+febrero|11\s+de\s+septiembre|ruta\s+(?:nacional|provincial|nac\.?|prov\.?)?\s*\d{1,4}|[A-Za-zÁÉÍÓÚÜÑáéíóúüñ][A-Za-zÁÉÍÓÚÜÑáéíóúüñ.'°º\s]{2,52}?))\s+(\d{1,5}(?:[.,]\d{3})?)(?=\s*(?:$|[,;·•\-–—(/]|\b(?:piso|dpto|depto|dto|pb|casa|lote|timbre|entre|esq|esquina|cp|b\d{4})\b|[A-ZÁÉÍÓÚÑ]))(.*)$/i,
  );
  if (!m) return null;

  const calle = cleanPunct(m[1]);
  const alturaRaw = m[2].replace(/[.,]/g, '');
  const tail = cleanPunct(m[3]);

  // Descartamos falsos positivos obvios ("Paquetes 2", "Envío 49231", "Total 1500", "Km 12")
  if (/^(paquetes?|env[ií]os?|pedidos?|paradas?|total|subtotal|hora|horario|tel[eé]fono|cel|dni|cp|piso|lote|manzana|km|timbre|port[oó]n|casa|depto|dpto|dto|local|oficina|puerta|unidad|uf|torre|block|edificio)$/i.test(calle)) {
    return null;
  }
  if (calle.length < 3) return null;

  return { calle, altura: alturaRaw, sinNumero: false, tail };
}

// Pura y testeable: recibe líneas [{ text, confidence }] del OCR y devuelve pedidos estructurados.
export function parseOcrLines(rawLines) {
  const lines = rawLines
    .map((l) => ({
      text: String(typeof l === 'string' ? l : l.text || '').replace(/\s+/g, ' ').trim(),
      confidence: typeof l === 'object' && Number.isFinite(l.confidence) ? l.confidence : 90,
    }))
    .filter((l) => !isNoiseLine(l.text));

  const pedidos = [];
  let i = 0;

  while (i < lines.length) {
    const cur = lines[i];
    const parsed = matchStreetLine(cur.text);

    if (!parsed) {
      i++;
      continue;
    }

    const usedLines = [cur.text];
    let minConf = cur.confidence;
    let { rest: tailClean, piso, depto, codigo_postal } = extractExtras(parsed.tail);
    let localidad = findLocalityInText(tailClean);
    const obsParts = [];

    if (tailClean) {
      // Si en la misma línea después de la coma estaba la localidad y algo más, separamos observaciones
      let rem = tailClean
        .replace(/\b(?:buenos\s+aires|provincia\s+de\s+buenos\s+aires|gba|argentina)\b/gi, ' ')
        .trim();
      if (localidad) {
        rem = rem.replace(new RegExp(localidad.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'), ' ');
      }
      rem = cleanPunct(rem);
      if (rem && rem.length >= 2) obsParts.push(rem);
    }

    let paquetes = null;
    let id_envio = null;
    const idMatch = cur.text.match(/(?:pedido|env[ií]o)\s*#?(\d{4,14})/i);
    if (idMatch) id_envio = idMatch[1];

    // Miramos hasta 2 líneas siguientes por si son la localidad, piso/depto, paquetes u observaciones
    // (siempre que la línea siguiente NO sea el comienzo de otra calle con altura).
    let look = 1;
    while (look <= 2 && i + look < lines.length) {
      const nxt = lines[i + look];
      if (matchStreetLine(nxt.text)) break;

      const pkgMatch = nxt.text.match(/\b(\d{1,2})\s*paquetes?\b/i);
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

      if (pkgMatch || extNext.piso || extNext.depto || looksLikeRef) {
        usedLines.push(nxt.text);
        minConf = Math.min(minConf, nxt.confidence);
        if (pkgMatch) paquetes = Number(pkgMatch[1]);
        if (!piso && extNext.piso) piso = extNext.piso;
        if (!depto && extNext.depto) depto = extNext.depto;
        if (!codigo_postal && extNext.codigo_postal) codigo_postal = extNext.codigo_postal;
        const cleanObs = cleanPunct(extNext.rest.replace(/\b\d{1,2}\s*paquetes?\b/gi, ''));
        if (cleanObs) obsParts.push(cleanObs);
        look++;
        continue;
      }

      break;
    }

    const dudas = [];
    let legible = true;
    if (minConf < 68) {
      legible = false;
      dudas.push('Texto con baja nitidez en la captura: verificá calle y altura');
    }
    if (parsed.sinNumero || !parsed.altura) {
      dudas.push('No aparece número de puerta (S/N o cortado)');
    }
    if (!localidad) {
      dudas.push('No pude identificar la localidad en la captura');
    }

    pedidos.push({
      texto_original: usedLines.join(' · '),
      calle: parsed.calle,
      altura: parsed.altura,
      localidad: localidad || null,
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

  return pedidos;
}

export async function extractWithFreeOcr({ base64, mimeType }) {
  const buf = Buffer.from(base64, 'base64');
  const worker = await getSpanishWorker();
  const { data } = await worker.recognize(buf);

  const rawLines =
    Array.isArray(data.lines) && data.lines.length
      ? data.lines.map((l) => ({ text: l.text, confidence: l.confidence }))
      : String(data.text || '')
          .split(/\r?\n/)
          .map((t) => ({ text: t, confidence: Number.isFinite(data.confidence) ? data.confidence : 85 }));

  const pedidos = parseOcrLines(rawLines);
  const notas =
    pedidos.length === 0
      ? 'El lector OCR no encontró direcciones claras con calle y altura en esta imagen. Revisá que la captura sea nítida o cargala a mano.'
      : null;

  return { pedidos, notas, rawText: data.text || '' };
}
