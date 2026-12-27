// Lectura de capturas con un modelo de IA con visión (Gemini).
// La IA SOLO transcribe. Todo lo demás (validar, ubicar, medir, ordenar) lo hace código.

import { digits, normalize, streetTokens } from './text.js';
import { extractWithFreeOcr } from './ocr-free.js';

const PROMPT = `Sos un asistente que transcribe pedidos de entrega de capturas de pantalla de la app de repartidores de Mercado Libre (Envíos Extra / Flex) en zona norte del Gran Buenos Aires, Argentina.

Tu única tarea es LEER y TRANSCRIBIR. Reglas estrictas:
1. Extraé TODOS los pedidos/paradas visibles en la imagen, en el orden en que aparecen.
2. En "texto_original" copiá textualmente, carácter por carácter, todo el texto de ese pedido tal como se ve (dirección, localidad, referencias). No corrijas nada.
3. Completá calle, altura, localidad, codigo_postal, piso, depto, observaciones, destinatario, id_envio y paquetes SOLO con lo que se ve escrito en la imagen. Si un dato no aparece, poné null. NUNCA inventes ni deduzcas una calle, una altura o una localidad que no esté escrita.
4. "altura" es el número de puerta. No uses como altura un código postal, un número de piso, de lote, de manzana ni un número de pedido. Si dice "S/N" o no hay número, poné null.
5. Si la dirección viene en formato de barrio cerrado o lote (ej: "Lote 123, Barrio X") ponelo en observaciones y dejá calle/altura como se vean (o null).
6. Si un texto está cortado, borroso o tenés cualquier duda sobre una letra o número, poné legible=false o agregá la duda concreta en "dudas" (ej: "la altura puede ser 1250 o 1259", "la localidad está cortada"). Ante la duda, marcá la duda: es mucho mejor marcar una duda que adivinar.
7. Si un pedido aparece cortado en el borde de la captura, incluilo igual y aclaralo en "dudas".
8. "paquetes": solo si la captura muestra explícitamente una cantidad de paquetes para ese pedido; si no, null.
9. Si la imagen no tiene pedidos, devolvé una lista vacía y explicalo en "notas".`;

const NULLABLE_STRING = { type: 'STRING', nullable: true };

const SCHEMA = {
  type: 'OBJECT',
  properties: {
    pedidos: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          texto_original: { type: 'STRING', description: 'Transcripción literal del texto del pedido.' },
          calle: NULLABLE_STRING,
          altura: NULLABLE_STRING,
          localidad: NULLABLE_STRING,
          codigo_postal: NULLABLE_STRING,
          piso: NULLABLE_STRING,
          depto: NULLABLE_STRING,
          observaciones: NULLABLE_STRING,
          destinatario: NULLABLE_STRING,
          id_envio: NULLABLE_STRING,
          paquetes: { type: 'INTEGER', nullable: true },
          legible: { type: 'BOOLEAN' },
          dudas: { type: 'ARRAY', items: { type: 'STRING' } },
        },
        required: ['texto_original', 'calle', 'altura', 'localidad', 'legible', 'dudas'],
        propertyOrdering: [
          'texto_original', 'calle', 'altura', 'localidad', 'codigo_postal', 'piso', 'depto',
          'observaciones', 'destinatario', 'id_envio', 'paquetes', 'legible', 'dudas',
        ],
      },
    },
    notas: NULLABLE_STRING,
  },
  required: ['pedidos'],
};

export function visionProvider() {
  return process.env.GEMINI_API_KEY ? 'gemini' : 'ocr';
}

export function visionAvailable() {
  return true;
}

export async function extractFromImage({ base64, mimeType, zonaHint = null }) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) {
    const free = await extractWithFreeOcr({ base64, mimeType, zonaHint });
    return {
      pedidos: (free.pedidos || []).map(validateExtracted),
      notas: free.notas || null,
      modo: 'ocr',
    };
  }

  // Usamos gemini-2.5-flash-lite por defecto (más rápido y estable en nivel gratuito) con timeout estricto de 5 s.
  // Si Gemini devuelve 503 / 429 / timeout o falla, caemos AL INSTANTE al lector OCR local (~0.4 s) sin mostrar error 503.
  const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash-lite';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const body = {
    contents: [
      {
        role: 'user',
        parts: [{ inline_data: { mime_type: mimeType, data: base64 } }, { text: PROMPT }],
      },
    ],
    generationConfig: {
      responseMimeType: 'application/json',
      responseSchema: SCHEMA,
    },
  };

  try {
    const res = await fetch(url, {
      method: 'POST',
      signal: AbortSignal.timeout(5500),
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify(body),
    });
    if (res.ok) {
      const data = await res.json();
      const text = (data.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('');
      if (text) {
        const parsed = JSON.parse(text);
        if (Array.isArray(parsed.pedidos) && parsed.pedidos.length > 0) {
          return {
            pedidos: parsed.pedidos.map(validateExtracted),
            notas: parsed.notas || null,
            modo: 'gemini',
          };
        }
      }
    } else {
      console.warn(`[extract] Gemini (${model}) respondió HTTP ${res.status}; usando OCR local rápido.`);
    }
  } catch (err) {
    console.warn(`[extract] Gemini (${model}) falló o tardó demasiado (${err.message}); usando OCR local rápido.`);
  }

  const free = await extractWithFreeOcr({ base64, mimeType, zonaHint });
  return {
    pedidos: (free.pedidos || []).map(validateExtracted),
    notas: free.notas || null,
    modo: 'ocr-respaldo',
  };
}

function clean(v) {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  if (!s || /^(null|n\/a|-|ninguno|no visible)$/i.test(s)) return null;
  return s;
}

// Validación determinista de lo que leyó la IA. Agrega "problemas" legibles para el repartidor.
export function validateExtracted(p) {
  const out = {
    texto_original: clean(p.texto_original) || '',
    calle: clean(p.calle),
    altura: clean(p.altura),
    localidad: clean(p.localidad),
    localidad_inferida: Boolean(p.localidad_inferida),
    codigo_postal: clean(p.codigo_postal),
    piso: clean(p.piso),
    depto: clean(p.depto),
    observaciones: clean(p.observaciones),
    destinatario: clean(p.destinatario),
    id_envio: clean(p.id_envio),
    paquetes: Number.isInteger(p.paquetes) && p.paquetes > 0 ? p.paquetes : 1,
    problemas: [],
  };
  const probs = out.problemas;
  if (p.legible === false) probs.push('Texto ilegible o cortado en la captura');
  for (const d of p.dudas || []) {
    const s = clean(d);
    if (s) probs.push(`La IA tuvo una duda: ${s}`);
  }
  probs.push(...missingFieldProblems(out));

  // Anti-invención: la altura y la calle tienen que estar en el texto transcripto.
  const raw = normalize(out.texto_original);
  const rawNums = normalize(out.texto_original.replace(/(\d)[.,](\d{3})(?!\d)/g, '$1$2'));
  const alt = digits(out.altura);
  if (alt && !new RegExp(`(^|\\D)${alt}(\\D|$)`).test(rawNums)) {
    probs.push('La altura no aparece en el texto de la captura');
  }
  if (out.calle) {
    const toks = streetTokens(out.calle);
    const rawToks = new Set([...raw.split(' '), ...streetTokens(out.texto_original)]);
    const missing = toks.filter((t) => !rawToks.has(t) && ![...rawToks].some((r) => r.startsWith(t)));
    if (toks.length && missing.length === toks.length) probs.push('La calle no aparece en el texto de la captura');
  }
  return out;
}

// Problemas por datos faltantes (se usa en la lectura y al calcular la ruta).
export function missingFieldProblems(e) {
  const probs = [];
  if (!e.calle) probs.push('Falta la calle');
  if (!e.altura) probs.push('Altura faltante');
  else if (!digits(e.altura)) probs.push(`Altura no válida ("${e.altura}")`);
  if (!e.localidad) probs.push('Falta la localidad (hay calles repetidas en zona norte)');
  return probs;
}

export function httpError(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}
