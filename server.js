// Servidor sin dependencias: sirve la app (carpeta public/) y la API.
//   GET  /api/estado          -> qué servicios están configurados
//   POST /api/leer-captura    -> { image: dataURL } => pedidos leídos por la IA
//   POST /api/buscar-lugar    -> { texto } => candidatos para el punto de partida
//   POST /api/calcular        -> { origin, entries, settings } => orden de entrega

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
loadEnv(path.join(ROOT, '.env'));

const { DEFAULTS } = await import('./lib/config.js');
const { extractFromImage, visionAvailable, visionProvider } = await import('./lib/extract.js');
const { searchPlace, geoProvider, resolveGoogleMapsLink } = await import('./lib/geocode.js');
const { routingProvider, getGuidedRoute } = await import('./lib/routing.js');
const { makePlan } = await import('./lib/plan.js');

const PUBLIC = path.join(ROOT, 'public');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function loadEnv(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
    if (!m || line.trim().startsWith('#')) continue;
    const val = m[2].replace(/^["']|["']$/g, '');
    if (process.env[m[1]] === undefined) process.env[m[1]] = val;
  }
}

function send(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}

function readJson(req, limitBytes) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limitBytes) {
        reject(Object.assign(new Error('La imagen o el pedido es demasiado grande.'), { status: 413 }));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
      } catch {
        reject(Object.assign(new Error('JSON inválido.'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

async function api(req, res, url) {
  if (req.method === 'GET' && url.pathname === '/api/estado') {
    return send(res, 200, {
      ia: visionAvailable(),
      modoLectura: visionProvider(),
      modelo: visionProvider() === 'gemini' ? (process.env.GEMINI_MODEL || 'gemini-flash-latest') : 'tesseract-spa',
      mapa: geoProvider(),
      mapsJsKey: process.env.GOOGLE_MAPS_API_KEY || null,
      rutas: routingProvider(),
      defaults: { groupKm: DEFAULTS.groupKm, farKm: DEFAULTS.farKm },
    });
  }
  if (req.method !== 'POST') return send(res, 405, { error: 'Método no permitido' });

  if (url.pathname === '/api/leer-captura') {
    const body = await readJson(req, 15 * 1024 * 1024);
    const m = String(body.image || '').match(/^data:(image\/(?:png|jpeg|webp|heic|heif));base64,(.+)$/);
    if (!m) return send(res, 400, { error: 'La captura no es una imagen válida (PNG, JPG o WEBP).' });
    const out = await extractFromImage({
      mimeType: m[1],
      base64: m[2],
      zonaHint: body.zonaHint ? String(body.zonaHint).trim() : null,
    });
    return send(res, 200, out);
  }
  if (url.pathname === '/api/buscar-lugar') {
    const body = await readJson(req, 64 * 1024);
    return send(res, 200, { candidatos: await searchPlace(body.texto) });
  }
  if (url.pathname === '/api/resolver-link-maps') {
    const body = await readJson(req, 64 * 1024);
    return send(res, 200, { ubicacion: await resolveGoogleMapsLink(body.input) });
  }
  if (url.pathname === '/api/guardar-clave-maps') {
    if (req.headers['cf-connecting-ip'] || req.headers['x-forwarded-for']) {
      return send(res, 403, { error: 'Por seguridad, la clave solo se puede guardar entrando desde http://localhost:3050 en tu PC.' });
    }
    const body = await readJson(req, 16 * 1024);
    const key = String(body.key || '').trim();
    const envPath = path.join(ROOT, '.env');
    let lines = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf8').split(/\r?\n/) : [];
    lines = lines.filter((l) => !/^\s*GOOGLE_MAPS_API_KEY\s*=/.test(l));
    if (key) {
      lines.push(`GOOGLE_MAPS_API_KEY=${key}`);
      process.env.GOOGLE_MAPS_API_KEY = key;
    } else {
      delete process.env.GOOGLE_MAPS_API_KEY;
    }
    fs.writeFileSync(envPath, lines.filter((l, i, a) => l !== '' || i < a.length - 1).join('\n') + '\n', 'utf8');
    return send(res, 200, { ok: true, mapa: geoProvider(), rutas: routingProvider(), mapsJsKey: process.env.GOOGLE_MAPS_API_KEY || null });
  }
  if (url.pathname === '/api/calcular') {
    const body = await readJson(req, 2 * 1024 * 1024);
    return send(res, 200, await makePlan(body));
  }
  if (url.pathname === '/api/ruta-guiada') {
    const body = await readJson(req, 32 * 1024);
    if (!body?.from || !body?.to) return send(res, 400, { error: 'Faltan coordenadas de origen y destino.' });
    return send(res, 200, await getGuidedRoute(body.from, body.to));
  }
  return send(res, 404, { error: 'No existe' });
}

function serveStatic(req, res, url) {
  let rel = decodeURIComponent(url.pathname);
  if (rel === '/') rel = '/index.html';
  const file = path.normalize(path.join(PUBLIC, rel));
  if (!file.startsWith(PUBLIC)) {
    res.writeHead(403);
    return res.end();
  }
  fs.readFile(file, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('No encontrado');
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(data);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    return serveStatic(req, res, url);
  } catch (err) {
    console.error(err);
    if (!res.headersSent) send(res, err.status || 500, { error: err.message || 'Error inesperado' });
  }
});

const PORT = Number(process.env.PORT) || 3000;
server.listen(PORT, '0.0.0.0', () => {
  console.log(`\n  App de ruta de entregas lista en http://localhost:${PORT}`);
  console.log(`  Lectura de capturas: ${visionProvider() === 'gemini' ? 'Gemini (' + (process.env.GEMINI_MODEL || 'gemini-flash-latest') + ')' : 'OCR español integrado (sin API key)'}`);
  console.log(`  Mapa: ${geoProvider() === 'google' ? 'Google Geocoding' : 'Georef + OpenStreetMap (sin API key)'} | Rutas: ${routingProvider() === 'google' ? 'Google Routes' : 'OSRM (sin API key)'}\n`);
});
