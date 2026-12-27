// Source: Google Maps Platform Code Assist
// App cliente para repartidores de Envíos Extra (Zona Norte GBA).
// Sin frameworks pesados: rápida en 4G y guarda el estado en el celular.

const STORAGE_KEY = 'ruta_entregas_zn_v1';

const ZONE_LABELS = {
  auto: 'Automática (según las capturas)',
  torcuato_tigre: 'Don Torcuato / Tigre / Pacheco',
  malvinas: 'Grand Bourg / Polvorines / Tortuguitas',
  pilar: 'Pilar / Del Viso / Derqui / Villa Rosa',
  escobar: 'Escobar / Garín / Maschwitz',
  san_miguel: 'San Miguel / Bella Vista / José C. Paz',
  san_isidro: 'San Isidro / Martínez / Vicente López',
  san_martin: 'San Martín / Villa Ballester',
  moreno: 'Moreno / Paso del Rey',
};

const ZONE_DEFAULT_LOCALIDAD = {
  torcuato_tigre: 'Don Torcuato',
  malvinas: 'Grand Bourg',
  pilar: 'Pilar',
  escobar: 'Belén de Escobar',
  san_miguel: 'San Miguel',
  san_isidro: 'San Isidro',
  san_martin: 'General San Martín',
  moreno: 'Moreno',
};

const PRESETS = {
  torcuato: {
    lat: -34.4981,
    lng: -58.6287,
    label: 'Depósito Don Torcuato (Ruta 202 y Panamericana, Tigre)',
  },
  pacheco: {
    lat: -34.4587,
    lng: -58.6298,
    label: 'General Pacheco (Ruta 197, Tigre)',
  },
};

// Caso de prueba con direcciones reales de Zona Norte:
// - 10 direcciones válidas (incluye 2 paquetes en la misma dirección en Pilar -> 1 sola parada con 2 paquetes)
// - 2 direcciones dudosas a propósito (una sin altura y otra ambigua) para verificar la Regla de Direcciones Dudosas.
const DEMO_ENTRIES = [
  {
    texto_original: 'Pedido #4011 · Rivadavia 660, Pilar · Timbre 2, portón negro',
    calle: 'Rivadavia',
    altura: '660',
    localidad: 'Pilar',
    piso: null,
    depto: null,
    observaciones: 'Timbre 2, portón negro',
    destinatario: 'Lucía Gómez',
    paquetes: 1,
    problemas: [],
  },
  {
    texto_original: 'Pedido #4012 · Rivadavia 660, Pilar · Mismo domicilio, recibe guardia',
    calle: 'Rivadavia',
    altura: '660',
    localidad: 'Pilar',
    piso: null,
    depto: null,
    observaciones: 'Recibe guardia',
    destinatario: 'Lucía Gómez',
    paquetes: 1,
    problemas: [],
  },
  {
    texto_original: 'Pedido #4013 · Tucumán 450, Pilar · Piso 3 Depto B',
    calle: 'Tucumán',
    altura: '450',
    localidad: 'Pilar',
    piso: '3',
    depto: 'B',
    observaciones: 'Encargado hasta las 17 hs',
    destinatario: 'Martín Sosa',
    paquetes: 1,
    problemas: [],
  },
  {
    texto_original: 'Pedido #4014 · Lorenzo López 500, Pilar · Local comercial a la calle',
    calle: 'Lorenzo López',
    altura: '500',
    localidad: 'Pilar',
    piso: null,
    depto: null,
    observaciones: 'Local comercial a la calle',
    destinatario: 'Ferretería Norte',
    paquetes: 1,
    problemas: [],
  },
  {
    texto_original: 'Pedido #4015 · Eugenia Tapia de Cruz 600, Belén de Escobar',
    calle: 'Tapia de Cruz',
    altura: '600',
    localidad: 'Belén de Escobar',
    piso: null,
    depto: null,
    observaciones: null,
    destinatario: 'Carla Benítez',
    paquetes: 1,
    problemas: [],
  },
  {
    texto_original: 'Pedido #4016 · Colón 600, Belén de Escobar · Casa rejas blancas',
    calle: 'Colón',
    altura: '600',
    localidad: 'Belén de Escobar',
    piso: null,
    depto: null,
    observaciones: 'Casa rejas blancas',
    destinatario: 'Diego Pereyra',
    paquetes: 1,
    problemas: [],
  },
  {
    texto_original: 'Pedido #4017 · Belgrano 1000, Garín · Al lado del kiosco',
    calle: 'Belgrano',
    altura: '1000',
    localidad: 'Garín',
    piso: null,
    depto: null,
    observaciones: 'Al lado del kiosco',
    destinatario: 'Sofía Ruiz',
    paquetes: 1,
    problemas: [],
  },
  {
    texto_original: 'Pedido #4018 · Paunero 1500, San Miguel · Depto PB 1',
    calle: 'Paunero',
    altura: '1500',
    localidad: 'San Miguel',
    piso: 'PB',
    depto: '1',
    observaciones: null,
    destinatario: 'Nicolás Acosta',
    paquetes: 1,
    problemas: [],
  },
  {
    texto_original: 'Pedido #4019 · Av. Cazón 1200, Tigre · Recepción oficina',
    calle: 'Cazón',
    altura: '1200',
    localidad: 'Tigre',
    piso: null,
    depto: null,
    observaciones: 'Recepción oficina',
    destinatario: 'Estudio Delta',
    paquetes: 1,
    problemas: [],
  },
  {
    texto_original: 'Pedido #4020 · Av. Italia 900, Tigre',
    calle: 'Italia',
    altura: '900',
    localidad: 'Tigre',
    piso: null,
    depto: null,
    observaciones: null,
    destinatario: 'Paula Medina',
    paquetes: 1,
    problemas: [],
  },
  {
    texto_original: 'Pedido #4021 · Hipólito Yrigoyen 1000, General Pacheco · Portón verde',
    calle: 'Hipólito Yrigoyen',
    altura: '1000',
    localidad: 'General Pacheco',
    piso: null,
    depto: null,
    observaciones: 'Portón verde',
    destinatario: 'Hernán Díaz',
    paquetes: 1,
    problemas: [],
  },
  {
    texto_original: 'Pedido #4022 · Estrada 800, Don Torcuato · Casa esquina',
    calle: 'Estrada',
    altura: '800',
    localidad: 'Don Torcuato',
    piso: null,
    depto: null,
    observaciones: 'Casa esquina',
    destinatario: 'Valeria Castro',
    paquetes: 1,
    problemas: [],
  },
  // Dos casos dudosos intencionales para comprobar que NO adivina:
  {
    texto_original: 'Pedido #4023 · Sarmiento S/N, Don Torcuato · Portón madera (altura cortada en captura)',
    calle: 'Sarmiento',
    altura: null,
    localidad: 'Don Torcuato',
    piso: null,
    depto: null,
    observaciones: 'Portón madera',
    destinatario: 'Jorge Paz',
    paquetes: 1,
    problemas: ['Altura faltante'],
  },
  {
    texto_original: 'Pedido #4024 · Alvear 1500, Don Torcuato · (puede ser Marcelo T. de Alvear o Ángel T. de Alvear)',
    calle: 'Alvear',
    altura: '1500',
    localidad: 'Don Torcuato',
    piso: null,
    depto: null,
    observaciones: null,
    destinatario: 'Romina Vera',
    paquetes: 1,
    problemas: [],
  },
];

let state = loadState();
let currentStep = state.plan ? 4 : state.entries.length ? 3 : state.origin ? 2 : 1;
let mapInstance = null;
let markersLayer = null;
let serverStatus = null;

function defaultState() {
  return {
    origin: null,
    entries: [],
    plan: null,
    delivered: {},
    workingZone: 'auto',
    settings: { groupKm: 2.5, farKm: 15 },
  };
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultState();
    const parsed = JSON.parse(raw);
    return {
      ...defaultState(),
      ...parsed,
      settings: { ...defaultState().settings, ...(parsed.settings || {}) },
      delivered: parsed.delivered || {},
    };
  } catch {
    return defaultState();
  }
}

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Si el storage está lleno, seguimos en memoria.
  }
}

function uid() {
  return 'p_' + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
}

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmtKm(n) {
  return Number(n).toLocaleString('es-AR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

const $ = (id) => document.getElementById(id);

function showError(msg) {
  const el = $('global-alert');
  if (!msg) {
    el.hidden = true;
    el.textContent = '';
    return;
  }
  el.textContent = msg;
  el.hidden = false;
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

/* =========================== Navegación de pasos =========================== */

function goStep(step) {
  showError(null);
  currentStep = step;
  for (let i = 1; i <= 4; i++) {
    $(`step-${i}`).hidden = i !== step;
  }
  document.querySelectorAll('.step-pill').forEach((btn) => {
    const s = Number(btn.dataset.step);
    btn.classList.toggle('active', s === step);
    const done =
      (s === 1 && Boolean(state.origin)) ||
      (s === 2 && state.entries.length > 0) ||
      (s === 3 && Boolean(state.plan)) ||
      (s === 4 && Boolean(state.plan));
    btn.classList.toggle('done', done);
  });
  $('count-entries').textContent = String(state.entries.length);

  if (step === 1) renderOrigin();
  if (step === 3) renderEntries();
  if (step === 4) {
    renderPlan();
    setTimeout(() => {
      if (mapInstance) mapInstance.invalidateSize();
    }, 80);
  }
}

document.querySelectorAll('.step-pill').forEach((btn) => {
  btn.addEventListener('click', () => {
    const target = Number(btn.dataset.step);
    if (target >= 2 && !state.origin) {
      showError('Primero elegí tu punto de partida en el Paso 1.');
      return goStep(1);
    }
    if (target === 4 && !state.plan) {
      showError('Todavía no calculaste el recorrido. Revisá las direcciones y tocá "Confirmar y armar orden".');
      return goStep(state.entries.length ? 3 : 2);
    }
    goStep(target);
  });
});

/* =========================== Estado del servidor y Ajustes =========================== */

async function initServerStatus() {
  try {
    const res = await fetch('/api/estado');
    serverStatus = await res.json();
    const strip = $('provider-strip');
    const tags = [];
    if (serverStatus.modoLectura === 'gemini') {
      tags.push(`<span class="provider-tag">Lectura: IA Gemini</span>`);
    } else {
      tags.push(`<span class="provider-tag">Lectura: OCR español integrado</span>`);
    }
    tags.push(
      `<span class="provider-tag">Mapa: ${serverStatus.mapa === 'google' ? 'Google Maps' : '5 motores (ArcGIS + USIG + Georef + Photon + OSM)'}</span>`,
    );
    tags.push(
      `<span class="provider-tag">Rutas: ${serverStatus.rutas === 'google' ? 'Google Routes' : 'OSRM manejo real'}</span>`,
    );
    if ($('inp-gmaps-key')) {
      $('inp-gmaps-key').placeholder = serverStatus.mapsJsKey
        ? 'Clave activa (dejá vacío si no querés cambiarla)'
        : 'Pegá tu GOOGLE_MAPS_API_KEY o Demo Key (AIza...)';
    }
    strip.innerHTML = tags.join('');
    strip.hidden = false;
  } catch {
    // silencioso
  }
}

$('inp-group-km').value = state.settings.groupKm;
$('inp-far-km').value = state.settings.farKm;
$('select-working-zone').value = state.workingZone || 'auto';

$('select-working-zone').addEventListener('change', () => {
  state.workingZone = $('select-working-zone').value || 'auto';
  state.plan = null;
  applyWorkingZoneToEntries();
  saveState();
  if (currentStep === 3) renderEntries();
});

function dominantLocalityFromEntries(entries) {
  const counts = new Map();
  for (const e of entries) {
    const loc = String(e.localidad || '').trim();
    if (!loc || e.localidad_inferida) continue;
    const key = loc.toLowerCase();
    const cur = counts.get(key) || { name: loc, count: 0 };
    cur.count += 1;
    counts.set(key, cur);
  }
  const sorted = [...counts.values()].sort((a, b) => b.count - a.count);
  return sorted[0]?.name || null;
}

function applyWorkingZoneToEntries() {
  const manualLoc = state.workingZone && state.workingZone !== 'auto' ? ZONE_DEFAULT_LOCALIDAD[state.workingZone] : null;
  const fallbackLoc = manualLoc || dominantLocalityFromEntries(state.entries);
  for (const e of state.entries) {
    if (!e.localidad || e.localidad_inferida) {
      // Si ya hay otro pedido en la misma calle con localidad confirmada, heredamos esa localidad primero.
      const normCalle = String(e.calle || '').toLowerCase().replace(/[^a-z0-9]/g, '');
      const sameStreet = normCalle.length >= 4
        ? state.entries.find(
            (other) =>
              other.id !== e.id &&
              other.localidad &&
              !other.localidad_inferida &&
              String(other.calle || '').toLowerCase().replace(/[^a-z0-9]/g, '').includes(normCalle),
          )
        : null;
      const chosenLoc = sameStreet?.localidad || fallbackLoc;
      if (!chosenLoc) continue;
      e.localidad = chosenLoc;
      e.localidad_inferida = true;
      e.problemas = (e.problemas || []).filter(
        (p) => !p.includes('identificar la localidad') && !p.includes('Falta la localidad'),
      );
      if (e.calle && e.altura && e.localidad && e.problemas.length === 0) {
        e.confirmada = true;
      }
    }
  }
}

$('btn-settings').addEventListener('click', () => {
  const panel = $('settings-panel');
  const open = panel.hidden;
  panel.hidden = !open;
  $('btn-settings').setAttribute('aria-expanded', String(open));
});

$('btn-close-settings').addEventListener('click', () => {
  $('settings-panel').hidden = true;
  $('btn-settings').setAttribute('aria-expanded', 'false');
});

$('btn-apply-settings').addEventListener('click', async () => {
  const g = Number($('inp-group-km').value);
  const f = Number($('inp-far-km').value);
  if (Number.isFinite(g) && g >= 0.2 && g <= 20) state.settings.groupKm = g;
  if (Number.isFinite(f) && f >= 1 && f <= 200) state.settings.farKm = f;
  saveState();

  const typedKey = $('inp-gmaps-key')?.value.trim();
  if (typedKey) {
    const res = await fetch('/api/guardar-clave-maps', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: typedKey }),
    });
    if (res.ok) {
      $('inp-gmaps-key').value = '';
      await initServerStatus();
    }
  }

  $('settings-panel').hidden = true;
  if (state.plan && state.origin && state.entries.length) {
    await calculateRoute();
  }
});

$('btn-reset-all').addEventListener('click', () => {
  if (!confirm('¿Seguro que querés borrar todos los pedidos y empezar un reparto nuevo?')) return;
  const keepSettings = state.settings;
  state = { ...defaultState(), settings: keepSettings };
  $('select-working-zone').value = 'auto';
  saveState();
  $('upload-queue').innerHTML = '';
  $('upload-queue').hidden = true;
  $('settings-panel').hidden = true;
  goStep(1);
});

/* =========================== Paso 1: Punto de partida =========================== */

function setOrigin(origin) {
  state.origin = origin;
  state.plan = null;
  saveState();
  $('origin-candidates').hidden = true;
  renderOrigin();
}

function renderOrigin() {
  const box = $('origin-saved');
  if (!state.origin) {
    box.hidden = true;
    return;
  }
  $('origin-label').textContent = state.origin.label;
  $('origin-coords').textContent = `Coordenadas: ${state.origin.lat.toFixed(5)}, ${state.origin.lng.toFixed(5)}`;
  box.hidden = false;
}

$('btn-gps').addEventListener('click', () => {
  const status = $('gps-status');
  if (!navigator.geolocation) {
    status.textContent = 'Tu navegador no permite usar el GPS. Escribí la dirección de salida abajo.';
    status.hidden = false;
    return;
  }
  status.textContent = 'Buscando tu ubicación por GPS...';
  status.hidden = false;
  $('btn-gps').disabled = true;

  navigator.geolocation.getCurrentPosition(
    (pos) => {
      $('btn-gps').disabled = false;
      status.hidden = true;
      setOrigin({
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        label: `Mi ubicación GPS (${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)})`,
      });
    },
    (err) => {
      $('btn-gps').disabled = false;
      const msg =
        err.code === 1
          ? 'No diste permiso de ubicación. Habilitalo en el navegador o escribí la dirección a mano.'
          : 'No pude tomar señal de GPS. Probá de nuevo o escribí la dirección a mano.';
      status.textContent = msg;
      status.hidden = false;
    },
    { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 },
  );
});

$('form-origin').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const texto = $('inp-origin').value.trim();
  if (!texto) return;
  const btn = $('btn-search-origin');
  const list = $('origin-candidates');
  btn.disabled = true;
  btn.textContent = 'Buscando...';
  showError(null);
  try {
    const res = await fetch('/api/buscar-lugar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ texto }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'No pude buscar esa dirección.');
    const cands = data.candidatos || [];
    if (!cands.length) {
      list.innerHTML = `<div class="status-msg">No encontré esa dirección. Probá agregando la localidad (ej: "Don Torcuato" o "Pilar").</div>`;
      list.hidden = false;
      return;
    }
    if (cands.length === 1) {
      setOrigin(cands[0]);
      return;
    }
    list.innerHTML = cands
      .map(
        (c, idx) =>
          `<button type="button" class="candidate-btn" data-cidx="${idx}">📍 ${esc(c.label)}</button>`,
      )
      .join('');
    list.hidden = false;
    list.querySelectorAll('.candidate-btn').forEach((b) => {
      b.addEventListener('click', () => setOrigin(cands[Number(b.dataset.cidx)]));
    });
  } catch (e) {
    showError(e.message);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Buscar';
  }
});

document.querySelectorAll('[data-preset]').forEach((chip) => {
  chip.addEventListener('click', () => {
    const p = PRESETS[chip.dataset.preset];
    if (p) setOrigin({ ...p });
  });
});

$('btn-to-step-2').addEventListener('click', () => goStep(2));

/* =========================== Paso 2: Subir capturas =========================== */

// Achica capturas enormes en el celular para que suban rápido y se lean perfecto.
function fileToCompressedDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('No pude abrir la imagen.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => resolve(reader.result);
      img.onload = () => {
        const maxSide = 2200;
        let { width, height } = img;
        if (width <= maxSide && height <= maxSide && file.size < 2_500_000) {
          return resolve(reader.result);
        }
        const scale = Math.min(maxSide / width, maxSide / height, 1);
        width = Math.round(width * scale);
        height = Math.round(height * scale);
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.94));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

const BATCH_SIZE = 3;
const batchState = {
  active: false,
  plannedTotal: 3,
  totalBatches: 1,
  currentBatch: 1,
  processedBefore: 0,
  items: [], // { id, name, thumbUrl, status: 'loading'|'ok'|'issue'|'resolved', message, found: string[], errorDetail }
  reuploadTargetId: null,
};

function remainingInCurrentBatch() {
  const remainingTotal = Math.max(1, batchState.plannedTotal - batchState.processedBefore);
  return Math.min(BATCH_SIZE, remainingTotal);
}

function startBatchSession(qty) {
  const n = Math.max(1, Math.min(60, parseInt(qty, 10) || 3));
  batchState.active = true;
  batchState.plannedTotal = n;
  batchState.totalBatches = Math.ceil(n / BATCH_SIZE);
  batchState.currentBatch = 1;
  batchState.processedBefore = 0;
  batchState.items = [];
  batchState.reuploadTargetId = null;
  $('inp-batch-total').value = String(n);
  $('batch-setup-box').hidden = true;
  $('batch-active-box').hidden = false;
  renderBatchUi();
}

function renderBatchUi() {
  const cap = remainingInCurrentBatch();
  const doneCount = batchState.processedBefore + batchState.items.filter((it) => it.status !== 'loading').length;
  const pct = batchState.plannedTotal ? Math.min(100, Math.round((doneCount / batchState.plannedTotal) * 100)) : 0;

  $('batch-progress-title').textContent =
    batchState.totalBatches > 1
      ? `Tanda ${batchState.currentBatch} de ${batchState.totalBatches}`
      : 'Tanda única (hasta 3 capturas)';
  $('batch-progress-sub').textContent =
    `${Math.min(doneCount, batchState.plannedTotal)} de ${batchState.plannedTotal} capturas · ${state.entries.length} ${state.entries.length === 1 ? 'pedido listo' : 'pedidos listos'}`;
  $('batch-progress-fill').style.width = `${pct}%`;

  const hasItems = batchState.items.length > 0;
  const loadingAny = batchState.items.some((it) => it.status === 'loading');
  const issues = batchState.items.filter((it) => it.status === 'issue');

  $('upload-dropzone').hidden = hasItems && !loadingAny && batchState.items.length >= cap;
  $('upload-dropzone-title').textContent = `Subir Tanda ${batchState.currentBatch} (hasta ${cap} ${cap === 1 ? 'captura' : 'capturas'})`;
  $('upload-dropzone-hint').textContent =
    batchState.totalBatches > 1
      ? `Elegí ${cap === 1 ? '1 foto' : `hasta ${cap} fotos`}. Te mostramos en vivo si se leyó bien antes de la próxima tanda.`
      : 'Elegí tus fotos y mirá en vivo las direcciones leídas.';

  const queue = $('upload-queue');
  queue.hidden = !hasItems;
  queue.innerHTML = batchState.items
    .map((it) => {
      const cls = it.status === 'issue' ? 'has-issue' : it.status === 'ok' || it.status === 'resolved' ? 'is-ok' : '';
      const stCls = it.status === 'issue' ? 'err' : it.status === 'ok' || it.status === 'resolved' ? 'ok' : '';
      const foundHtml =
        it.found && it.found.length
          ? `<ul class="upload-item-found">${it.found.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>`
          : '';
      const actionsHtml =
        it.status === 'issue'
          ? `<div class="upload-item-actions">
              <button type="button" class="btn btn-primary btn-sm btn-batch-manual" data-bid="${esc(it.id)}">✏️ Cargar a mano</button>
              <button type="button" class="btn btn-secondary btn-sm btn-batch-reupload" data-bid="${esc(it.id)}">🔄 Resubir esta foto</button>
              <button type="button" class="btn btn-outline btn-sm btn-batch-skip" data-bid="${esc(it.id)}">Omitir</button>
            </div>
            <div class="upload-inline-form" data-inline-for="${esc(it.id)}" hidden>
              <div class="entry-grid">
                <div class="mini-field">
                  <label>Calle</label>
                  <input type="text" class="bf-calle" placeholder="Ej: Directorio" />
                </div>
                <div class="mini-field">
                  <label>Altura</label>
                  <input type="text" class="bf-altura" placeholder="Ej: 689" inputmode="numeric" />
                </div>
              </div>
              <div class="mini-field" style="margin-bottom:8px;">
                <label>Localidad</label>
                <input type="text" class="bf-loc" placeholder="Ej: Tortuguitas, Pilar..." value="${esc(state.workingZone && state.workingZone !== 'auto' ? ZONE_DEFAULT_LOCALIDAD[state.workingZone] || '' : dominantLocalityFromEntries(state.entries) || '')}" />
              </div>
              <button type="button" class="btn btn-primary btn-sm btn-block btn-bf-save" data-bid="${esc(it.id)}">Guardar dirección y marcar resuelta</button>
            </div>`
          : '';
      return `
        <div class="upload-item ${cls}" data-bid="${esc(it.id)}">
          <div class="upload-item-top">
            <img class="upload-thumb" src="${it.thumbUrl}" alt="" />
            <div class="upload-item-info">
              <div class="upload-item-name">${esc(it.name)}</div>
              <div class="upload-item-state ${stCls}">${esc(it.message)}</div>
              ${foundHtml}
            </div>
          </div>
          ${actionsHtml}
        </div>`;
    })
    .join('');

  queue.querySelectorAll('.btn-batch-manual').forEach((btn) => {
    btn.addEventListener('click', () => {
      const box = queue.querySelector(`[data-inline-for="${btn.dataset.bid}"]`);
      if (box) {
        box.hidden = !box.hidden;
        if (!box.hidden) box.querySelector('.bf-calle')?.focus();
      }
    });
  });

  queue.querySelectorAll('.btn-bf-save').forEach((btn) => {
    btn.addEventListener('click', () => {
      const box = queue.querySelector(`[data-inline-for="${btn.dataset.bid}"]`);
      const item = batchState.items.find((x) => x.id === btn.dataset.bid);
      if (!box || !item) return;
      const calle = box.querySelector('.bf-calle')?.value.trim();
      const altura = box.querySelector('.bf-altura')?.value.trim();
      const loc = box.querySelector('.bf-loc')?.value.trim();
      if (!calle) {
        showError('Escribí al menos el nombre de la calle para guardarla.');
        return;
      }
      showError(null);
      state.entries.push({
        id: uid(),
        texto_original: `(Cargada a mano desde ${item.name})`,
        calle,
        altura: altura || null,
        localidad: loc || null,
        piso: null,
        depto: null,
        observaciones: null,
        destinatario: null,
        paquetes: 1,
        problemas: [],
        confirmada: true,
        forced: null,
      });
      applyWorkingZoneToEntries();
      state.plan = null;
      saveState();
      $('count-entries').textContent = String(state.entries.length);
      item.status = 'resolved';
      item.message = '✅ Cargada a mano y resuelta';
      item.found = [`${calle}${altura ? ' ' + altura : ''}${loc ? ' · ' + loc : ''}`];
      renderBatchUi();
    });
  });

  queue.querySelectorAll('.btn-batch-reupload').forEach((btn) => {
    btn.addEventListener('click', () => {
      batchState.reuploadTargetId = btn.dataset.bid;
      $('inp-reupload-single').click();
    });
  });

  queue.querySelectorAll('.btn-batch-skip').forEach((btn) => {
    btn.addEventListener('click', () => {
      const item = batchState.items.find((x) => x.id === btn.dataset.bid);
      if (!item) return;
      item.status = 'resolved';
      item.message = 'Omitida por el repartidor';
      renderBatchUi();
    });
  });

  const footer = $('batch-footer');
  footer.hidden = !hasItems || loadingAny;
  if (!footer.hidden) {
    const verdict = $('batch-verdict');
    const btnNext = $('btn-next-batch');
    const btnFinish = $('btn-finish-batches');
    const isLast = batchState.currentBatch >= batchState.totalBatches;

    if (issues.length > 0) {
      verdict.className = 'batch-verdict warn';
      verdict.textContent = `⚠️ Atención en Tanda ${batchState.currentBatch}: ${issues.length} ${issues.length === 1 ? 'captura tuvo problema' : 'capturas tuvieron problemas'}. Corregila, resubila u omitila arriba antes de seguir.`;
      btnNext.textContent = isLast
        ? `Seguir igual y revisar los ${state.entries.length} pedidos`
        : `Seguir igual a la Tanda ${batchState.currentBatch + 1}`;
      btnNext.className = 'btn btn-secondary btn-block';
    } else {
      verdict.className = 'batch-verdict ok';
      verdict.textContent = `✅ ¡Tanda ${batchState.currentBatch} leída perfecto! Llevás ${state.entries.length} ${state.entries.length === 1 ? 'pedido listo' : 'pedidos listos'}.`;
      btnNext.textContent = isLast
        ? `✅ Listo · Revisar los ${state.entries.length} pedidos y armar mapa`
        : `➡️ Subir Tanda ${batchState.currentBatch + 1} (hasta ${Math.min(BATCH_SIZE, Math.max(1, batchState.plannedTotal - doneCount))} capturas)`;
      btnNext.className = 'btn btn-primary btn-block';
    }
    btnFinish.hidden = isLast || state.entries.length === 0;
    btnFinish.textContent = `Terminar acá y armar ruta con ${state.entries.length} pedidos`;
  }
}

async function processSingleBatchFile(file, item) {
  try {
    const dataUrl = await fileToCompressedDataUrl(file);
    const zonaHint = state.workingZone && state.workingZone !== 'auto' ? ZONE_DEFAULT_LOCALIDAD[state.workingZone] : null;
    const res = await fetch('/api/leer-captura', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ image: dataUrl, zonaHint }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Error al leer la captura.');
    const pedidos = data.pedidos || [];
    let addedFromFile = 0;
    const foundLabels = [];
    let hasDoubt = false;

    for (const p of pedidos) {
      const label = `${p.calle || '(sin calle)'}${p.altura ? ' ' + p.altura : ''}${p.localidad ? ' · ' + p.localidad : ''}${p.paquetes > 1 ? ` (${p.paquetes} paq.)` : ''}`;
      foundLabels.push(label);
      if (p.problemas?.length) hasDoubt = true;

      const sig = [p.calle, p.altura, p.localidad, p.texto_original].map((x) => String(x || '').trim().toLowerCase()).join('|');
      const already = state.entries.some(
        (ex) => [ex.calle, ex.altura, ex.localidad, ex.texto_original].map((x) => String(x || '').trim().toLowerCase()).join('|') === sig,
      );
      if (already) continue;
      const cleanAuto = p.calle && p.altura && p.localidad && (!p.problemas || p.problemas.length === 0);
      state.entries.push({ ...p, id: uid(), confirmada: Boolean(cleanAuto), forced: null });
      addedFromFile++;
    }

    if (pedidos.length === 0) {
      item.status = 'issue';
      item.message = `No pude leer direcciones claras en esta foto${data.notas ? ` (${data.notas})` : ''}`;
      item.found = [];
    } else if (hasDoubt) {
      item.status = 'issue';
      item.message = `Leí ${pedidos.length} pedido(s), pero alguno tiene duda de lectura:`;
      item.found = foundLabels;
    } else {
      item.status = 'ok';
      item.message = addedFromFile
        ? `✅ Listo: ${addedFromFile} ${addedFromFile === 1 ? 'pedido leído' : 'pedidos leídos'}`
        : '✅ Ya estaban cargados (sin duplicados)';
      item.found = foundLabels;
    }
  } catch (e) {
    item.status = 'issue';
    item.message = e.message || 'Error al procesar esta foto.';
    item.found = [];
  }
  applyWorkingZoneToEntries();
  state.plan = null;
  saveState();
  $('count-entries').textContent = String(state.entries.length);
  renderBatchUi();
}

document.querySelectorAll('[data-batch-qty]').forEach((chip) => {
  chip.addEventListener('click', () => startBatchSession(chip.dataset.batchQty));
});

$('btn-start-batches').addEventListener('click', () => {
  startBatchSession($('inp-batch-total').value);
});

$('btn-change-batch-qty').addEventListener('click', () => {
  $('batch-setup-box').hidden = false;
  $('batch-active-box').hidden = true;
});

$('btn-next-batch').addEventListener('click', () => {
  if (batchState.currentBatch >= batchState.totalBatches) {
    if (state.entries.length > 0) goStep(3);
    else showError('Todavía no hay pedidos cargados para revisar.');
    return;
  }
  batchState.processedBefore += batchState.items.length;
  batchState.currentBatch++;
  batchState.items = [];
  renderBatchUi();
});

$('btn-finish-batches').addEventListener('click', () => {
  if (state.entries.length > 0) goStep(3);
});

$('inp-reupload-single').addEventListener('change', async (ev) => {
  const file = ev.target.files?.[0];
  ev.target.value = '';
  if (!file || !batchState.reuploadTargetId) return;
  const item = batchState.items.find((x) => x.id === batchState.reuploadTargetId);
  batchState.reuploadTargetId = null;
  if (!item) return;
  item.name = file.name;
  item.thumbUrl = URL.createObjectURL(file);
  item.status = 'loading';
  item.message = '⏳ Leyendo la captura nueva...';
  item.found = [];
  renderBatchUi();
  await processSingleBatchFile(file, item);
});

$('inp-screenshots').addEventListener('change', async (ev) => {
  const allFiles = Array.from(ev.target.files || []);
  ev.target.value = '';
  if (!allFiles.length) return;
  showError(null);

  if (!batchState.active) {
    startBatchSession(Math.max(3, allFiles.length));
  }

  const maxThisBatch = remainingInCurrentBatch();
  const files = allFiles.slice(0, maxThisBatch);
  if (allFiles.length > maxThisBatch) {
    showError(
      `Elegiste ${allFiles.length} fotos: proceso las primeras ${maxThisBatch} en esta Tanda ${batchState.currentBatch} para revisarlas en vivo. Las otras ${allFiles.length - maxThisBatch} subilas en la tanda siguiente.`,
    );
  }

  const newItems = files.map((file) => ({
    id: uid(),
    name: file.name,
    thumbUrl: URL.createObjectURL(file),
    status: 'loading',
    message: '⏳ Leyendo direcciones...',
    found: [],
  }));
  batchState.items.push(...newItems);
  renderBatchUi();

  for (let i = 0; i < files.length; i++) {
    await processSingleBatchFile(files[i], newItems[i]);
  }
});

$('btn-load-demo').addEventListener('click', () => {
  if (!state.origin) {
    state.origin = { ...PRESETS.torcuato };
  }
  state.entries = DEMO_ENTRIES.map((e) => ({
    ...e,
    problemas: [...(e.problemas || [])],
    id: uid(),
    confirmada: false,
    forced: null,
  }));
  state.plan = null;
  state.delivered = {};
  saveState();
  goStep(3);
});

$('btn-manual-from-2').addEventListener('click', () => {
  addBlankEntry();
  goStep(3);
});

$('btn-clear-from-2').addEventListener('click', () => {
  if (!confirm('¿Limpiar todos los pedidos cargados para empezar de cero?')) return;
  state.entries = [];
  state.plan = null;
  state.delivered = {};
  saveState();
  batchState.active = false;
  batchState.items = [];
  batchState.processedBefore = 0;
  batchState.currentBatch = 1;
  $('batch-setup-box').hidden = false;
  $('batch-active-box').hidden = true;
  $('upload-queue').innerHTML = '';
  $('upload-queue').hidden = true;
  $('count-entries').textContent = '0';
});

/* =========================== Paso 3: Revisar direcciones leídas =========================== */

function addBlankEntry() {
  state.entries.push({
    id: uid(),
    texto_original: '(Agregado a mano por el repartidor)',
    calle: '',
    altura: '',
    localidad: '',
    piso: '',
    depto: '',
    observaciones: '',
    destinatario: '',
    paquetes: 1,
    problemas: [],
    confirmada: true,
    forced: null,
  });
  state.plan = null;
  saveState();
}

function renderEntries() {
  $('count-entries').textContent = String(state.entries.length);
  const sum = $('review-summary');
  const list = $('entries-list');

  if (!state.entries.length) {
    sum.textContent = 'Todavía no hay pedidos cargados. Subí capturas o agregá uno a mano.';
    list.innerHTML = '';
    $('btn-calculate').disabled = true;
    return;
  }

  const zoneBar = $('zone-banner-step3');
  const domLoc = dominantLocalityFromEntries(state.entries);
  const activeZoneLabel =
    state.workingZone && state.workingZone !== 'auto'
      ? ZONE_LABELS[state.workingZone]
      : domLoc
        ? `${domLoc} y alrededores (detectada)`
        : null;
  if (activeZoneLabel && state.entries.length) {
    zoneBar.innerHTML = `<span>🎯 Zona de trabajo: <strong>${esc(activeZoneLabel)}</strong></span><button type="button" class="text-btn" id="btn-change-zone-3">Cambiar</button>`;
    zoneBar.hidden = false;
    $('btn-change-zone-3').addEventListener('click', () => goStep(2));
  } else {
    zoneBar.hidden = true;
  }

  $('btn-calculate').disabled = false;
  const withIssues = state.entries.filter((e) => e.problemas?.length && !e.confirmada).length;
  sum.textContent =
    withIssues > 0
      ? `${state.entries.length} pedidos leídos · ${withIssues} con dudas de lectura (revisalos abajo; si no los corregís, irán a "Direcciones que no pude interpretar bien").`
      : `${state.entries.length} pedidos listos para ubicar en el mapa.`;

  list.innerHTML = state.entries
    .map((e, idx) => {
      const hasProb = e.problemas && e.problemas.length > 0;
      return `
      <article class="entry-card ${hasProb && !e.confirmada ? 'has-problem' : ''}" data-eid="${esc(e.id)}">
        <div class="entry-top">
          <span class="entry-num">Pedido ${idx + 1}</span>
          ${e.localidad_inferida ? `<span class="zone-pill-tag">localidad por zona</span>` : ''}
          <button type="button" class="text-btn btn-del-entry" data-eid="${esc(e.id)}">Quitar</button>
        </div>
        ${
          e.texto_original
            ? `<div class="raw-box"><strong>Leído de la captura:</strong> ${esc(e.texto_original)}</div>`
            : ''
        }
        ${
          hasProb
            ? `<ul class="problem-list">${e.problemas.map((p) => `<li>⚠️ ${esc(p)}</li>`).join('')}</ul>`
            : ''
        }
        <div class="entry-grid">
          <div class="mini-field">
            <label>Calle</label>
            <input type="text" data-field="calle" value="${esc(e.calle || '')}" placeholder="Ej: Rivadavia" />
          </div>
          <div class="mini-field">
            <label>Altura</label>
            <input type="text" data-field="altura" value="${esc(e.altura || '')}" placeholder="Ej: 660" inputmode="numeric" />
          </div>
        </div>
        <div class="entry-grid-3">
          <div class="mini-field">
            <label>Localidad / Barrio</label>
            <input type="text" data-field="localidad" value="${esc(e.localidad || '')}" placeholder="Ej: Pilar, Don Torcuato" />
          </div>
          <div class="mini-field">
            <label>Piso/Dpto</label>
            <input type="text" data-field="depto_full" value="${esc([e.piso, e.depto].filter(Boolean).join(' '))}" placeholder="3 B" />
          </div>
          <div class="mini-field">
            <label>Paquetes</label>
            <input type="number" min="1" max="50" data-field="paquetes" value="${Number(e.paquetes) || 1}" inputmode="numeric" />
          </div>
        </div>
        <div class="mini-field">
          <label>Observaciones / Referencias</label>
          <input type="text" data-field="observaciones" value="${esc(e.observaciones || '')}" placeholder="Timbre, portón, horario..." />
        </div>
        ${
          hasProb
            ? `<label class="confirm-problem-row">
                <input type="checkbox" class="chk-confirm-entry" ${e.confirmada ? 'checked' : ''} />
                <span>Ya revisé y corregí estos datos (incluir en el cálculo)</span>
              </label>`
            : ''
        }
      </article>`;
    })
    .join('');

  list.querySelectorAll('.entry-card').forEach((card) => {
    const entry = state.entries.find((x) => x.id === card.dataset.eid);
    if (!entry) return;

    card.querySelectorAll('input[data-field]').forEach((inp) => {
      inp.addEventListener('input', () => {
        const f = inp.dataset.field;
        if (f === 'paquetes') {
          entry.paquetes = Math.max(1, parseInt(inp.value, 10) || 1);
        } else if (f === 'depto_full') {
          entry.piso = null;
          entry.depto = inp.value.trim() || null;
        } else {
          entry[f] = inp.value.trim() || null;
        }
        // Si el repartidor edita calle/altura/localidad, limpiamos cualquier ubicación forzada anterior
        // y si completó calle + altura + localidad, damos por revisadas las dudas de lectura.
        if (['calle', 'altura', 'localidad'].includes(f)) {
          entry.forced = null;
          if (f === 'localidad') entry.localidad_inferida = false;
          if (entry.calle && entry.altura && entry.localidad) {
            entry.confirmada = true;
            card.classList.remove('has-problem');
            const chk = card.querySelector('.chk-confirm-entry');
            if (chk) chk.checked = true;
          }
        }
        state.plan = null;
        saveState();
      });
    });

    const chk = card.querySelector('.chk-confirm-entry');
    if (chk) {
      chk.addEventListener('change', () => {
        entry.confirmada = chk.checked;
        card.classList.toggle('has-problem', !chk.checked);
        state.plan = null;
        saveState();
      });
    }
  });

  list.querySelectorAll('.btn-del-entry').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.entries = state.entries.filter((x) => x.id !== btn.dataset.eid);
      state.plan = null;
      saveState();
      renderEntries();
    });
  });
}

$('btn-add-entry').addEventListener('click', () => {
  addBlankEntry();
  renderEntries();
});

$('btn-more-screenshots').addEventListener('click', () => goStep(2));

/* =========================== Cálculo de ruta =========================== */

async function calculateRoute() {
  if (!state.origin) {
    showError('Falta elegir el punto de partida.');
    return goStep(1);
  }
  if (!state.entries.length) {
    showError('No hay pedidos cargados para ordenar.');
    return goStep(2);
  }

  const btn = $('btn-calculate');
  const prevText = btn.textContent;
  btn.disabled = true;
  btn.textContent = 'Ubicando en el mapa y calculando rutas reales...';
  showError(null);

  try {
    const res = await fetch('/api/calcular', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        origin: state.origin,
        entries: state.entries,
        settings: state.settings,
        workingZone: state.workingZone || 'auto',
      }),
    });
    const plan = await res.json();
    if (!res.ok) throw new Error(plan.error || 'No pude calcular el recorrido.');
    state.plan = plan;
    saveState();
    goStep(4);
  } catch (e) {
    showError(e.message);
  } finally {
    btn.disabled = false;
    btn.textContent = prevText;
  }
}

$('btn-calculate').addEventListener('click', calculateRoute);
$('btn-edit-entries').addEventListener('click', () => goStep(3));
$('btn-recalc-all').addEventListener('click', async () => {
  const btn = $('btn-recalc-all');
  btn.disabled = true;
  btn.textContent = 'Recalculando...';
  try {
    await calculateRoute();
  } finally {
    btn.disabled = false;
    btn.textContent = '🔄 Recalcular';
  }
});

/* =========================== Paso 4: Resultado, Mapa y Dudosas =========================== */

function renderPlan() {
  const plan = state.plan;
  if (!plan) return;

  renderProgress(plan);
  renderDoubtful(plan);
  renderFarWarning(plan);
  renderZoneBanner4(plan);
  renderRouteList(plan);
  renderMap(plan);
}

function renderZoneBanner4(plan) {
  const box = $('zone-banner-step4');
  if (!plan.zonaDetectada?.nombre) {
    box.hidden = true;
    return;
  }
  const tag = plan.zonaDetectada.manual ? 'zona elegida' : 'detectada automáticamente';
  box.innerHTML = `<span>🎯 Zona de reparto: <strong>${esc(plan.zonaDetectada.nombre)}</strong></span><span class="zone-pill-tag">${tag}</span>`;
  box.hidden = false;
}

function renderProgress(plan) {
  const card = $('delivery-progress-card');
  const allStops = plan.grupos.flatMap((g) => g.paradas);
  const doneCount = allStops.filter((s) => state.delivered[s.id]).length;
  card.hidden = false;
  $('progress-title').textContent = `${doneCount} de ${plan.totalParadas} paradas entregadas`;
  const dudCount = plan.dudosas.length;
  $('progress-sub').textContent =
    `${plan.totalPaquetes} ${plan.totalPaquetes === 1 ? 'paquete' : 'paquetes'} en ruta` +
    (dudCount ? ` · ⚠️ ${dudCount} sin ubicar` : ' · Todas las direcciones verificadas');
  const pct = plan.totalParadas ? Math.round((doneCount / plan.totalParadas) * 100) : 0;
  $('progress-bar-fill').style.width = `${pct}%`;
}

function renderFarWarning(plan) {
  const box = $('far-warning');
  if (!plan.avisoLejos) {
    box.hidden = true;
    return;
  }
  $('far-warning-text').textContent =
    `Che, este grupo (${plan.avisoLejos.grupo}, a ${fmtKm(plan.avisoLejos.km)} km) queda lejos, empezá por acá porque conviene ir primero y volver acercándote.`;
  box.hidden = false;
}

function renderDoubtful(plan) {
  const sec = $('doubtful-section');
  const list = $('doubtful-list');
  if (!plan.dudosas || !plan.dudosas.length) {
    sec.hidden = true;
    list.innerHTML = '';
    return;
  }
  sec.hidden = false;
  list.innerHTML = plan.dudosas
    .map((d) => {
      const e = d.entry;
      const candsHtml =
        d.candidatos && d.candidatos.length
          ? `<div class="doubtful-candidates">
              <span class="doubtful-candidates-title">Lugares posibles encontrados en el mapa (tocá solo si estás seguro):</span>
              ${d.candidatos
                .map(
                  (c, ci) =>
                    `<button type="button" class="candidate-btn btn-pick-cand" data-eid="${esc(e.id)}" data-ci="${ci}">
                      📍 Usar: ${esc(c.label)}
                    </button>`,
                )
                .join('')}
            </div>`
          : '';

      return `
      <div class="doubtful-item" data-eid="${esc(e.id)}">
        ${
          e.texto_original
            ? `<div class="raw-box"><strong>Lo que decía la captura:</strong> ${esc(e.texto_original)}</div>`
            : ''
        }
        <ul class="doubtful-reasons">
          ${d.motivos.map((m) => `<li>${esc(m)}</li>`).join('')}
        </ul>
        ${candsHtml}
        <div class="entry-grid">
          <div class="mini-field">
            <label>Calle corregida</label>
            <input type="text" class="d-calle" value="${esc(e.calle || '')}" placeholder="Calle" />
          </div>
          <div class="mini-field">
            <label>Altura</label>
            <input type="text" class="d-altura" value="${esc(e.altura || '')}" placeholder="Altura" inputmode="numeric" />
          </div>
        </div>
        <div class="mini-field" style="margin-bottom: 10px;">
          <label>Localidad</label>
          <input type="text" class="d-localidad" value="${esc(e.localidad || '')}" placeholder="Ej: Don Torcuato, Pilar, Tigre..." />
        </div>
        <button type="button" class="btn btn-primary btn-block btn-regeocode" data-eid="${esc(e.id)}">
          Corregir y volver a ubicar
        </button>
        <div class="gmaps-helper-box">
          <a
            class="btn btn-outline btn-sm btn-block"
            href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([e.calle, e.altura, e.observaciones, e.localidad, 'Provincia de Buenos Aires, Argentina'].filter(Boolean).join(', '))}"
            target="_blank"
            rel="noopener"
          >
            🔎 Buscar esta dirección en Google Maps
          </a>
          <div class="gmaps-paste-row">
            <input type="text" class="d-gmaps-link" placeholder="Pegá acá el link o coordenadas de Google Maps" />
            <button type="button" class="btn btn-secondary btn-sm btn-apply-gmaps" data-eid="${esc(e.id)}">
              Usar link
            </button>
          </div>
        </div>
      </div>`;
    })
    .join('');

  // Elegir un candidato sugerido explícitamente por el repartidor
  list.querySelectorAll('.btn-pick-cand').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const dud = plan.dudosas.find((x) => x.entry.id === btn.dataset.eid);
      const cand = dud?.candidatos?.[Number(btn.dataset.ci)];
      const target = state.entries.find((x) => x.id === btn.dataset.eid);
      if (!cand || !target) return;
      target.forced = { lat: cand.lat, lng: cand.lng, label: cand.label };
      target.confirmada = true;
      saveState();
      await calculateRoute();
    });
  });

  // Corregir texto a mano y volver a geocodificar
  list.querySelectorAll('.btn-regeocode').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const box = btn.closest('.doubtful-item');
      const target = state.entries.find((x) => x.id === btn.dataset.eid);
      if (!box || !target) return;
      target.calle = box.querySelector('.d-calle').value.trim() || null;
      target.altura = box.querySelector('.d-altura').value.trim() || null;
      target.localidad = box.querySelector('.d-localidad').value.trim() || null;
      target.forced = null;
      target.confirmada = true;
      saveState();
      btn.disabled = true;
      btn.textContent = 'Volviendo a ubicar...';
      await calculateRoute();
    });
  });

  // Pegar link corto o coordenadas directamente desde Google Maps
  list.querySelectorAll('.btn-apply-gmaps').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const box = btn.closest('.doubtful-item');
      const target = state.entries.find((x) => x.id === btn.dataset.eid);
      const inp = box?.querySelector('.d-gmaps-link');
      const val = inp?.value.trim();
      if (!val || !target) return;
      btn.disabled = true;
      btn.textContent = 'Leyendo...';
      showError(null);
      try {
        const res = await fetch('/api/resolver-link-maps', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ input: val }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'No pude leer ese link de Google Maps.');
        target.forced = {
          lat: data.ubicacion.lat,
          lng: data.ubicacion.lng,
          label: data.ubicacion.label,
        };
        target.confirmada = true;
        saveState();
        await calculateRoute();
      } catch (err) {
        showError(err.message);
        btn.disabled = false;
        btn.textContent = 'Usar link';
      }
    });
  });
}

function googleMapsNavUrl(stop) {
  return `https://www.google.com/maps/dir/?api=1&destination=${stop.lat},${stop.lng}&travelmode=driving`;
}

function renderRouteList(plan) {
  const container = $('route-container');
  if (!plan.grupos.length) {
    container.innerHTML = `
      <div class="card">
        <p class="step-desc" style="margin:0;">No quedó ninguna parada confirmada para ordenar. Revisá arriba las direcciones que no pude interpretar bien.</p>
      </div>`;
    return;
  }

  let html = `<div class="route-marker-banner start">🚀 Empezá por acá (lo más lejano a tu salida)</div>`;

  for (const grupo of plan.grupos) {
    const count = grupo.paradas.length;
    const rangeTxt =
      grupo.kmMax === grupo.kmMin
        ? `${fmtKm(grupo.kmMax)} km`
        : `${fmtKm(grupo.kmMax)} a ${fmtKm(grupo.kmMin)} km`;

    html += `
      <section class="zone-group">
        <div class="zone-header">
          <h3 class="zone-title">📍 Zona ${esc(grupo.nombre)}</h3>
          <span class="zone-meta">${count} ${count === 1 ? 'parada' : 'paradas'} · ${rangeTxt}</span>
        </div>
    `;

    for (const stop of grupo.paradas) {
      const isDone = Boolean(state.delivered[stop.id]);
      const mainPedido = stop.pedidos[0] || {};
      const displayAddr =
        mainPedido.calle && mainPedido.altura
          ? `${mainPedido.calle} ${mainPedido.altura}`
          : stop.direccion;

      const multiPkg =
        stop.paquetes > 1 || stop.pedidos.length > 1
          ? `<div class="multi-pkg-badge">📦 ${stop.paquetes} paquetes en esta misma dirección (${stop.pedidos.length} ${stop.pedidos.length === 1 ? 'pedido' : 'pedidos'})</div>`
          : '';

      const extras = stop.pedidos
        .map((p, idx) => {
          const bits = [];
          if (p.piso || p.depto) bits.push(`Piso/Dpto: ${[p.piso, p.depto].filter(Boolean).join(' ')}`);
          if (p.destinatario) bits.push(`Recibe: ${p.destinatario}`);
          if (p.observaciones) bits.push(`Obs: ${p.observaciones}`);
          if (!bits.length) return '';
          const prefix = stop.pedidos.length > 1 ? `<strong>Paquete ${idx + 1}:</strong> ` : '';
          return `<div class="stop-extra-item">${prefix}${esc(bits.join(' · '))}</div>`;
        })
        .filter(Boolean)
        .join('');

      const raws = stop.pedidos
        .map((p) => p.texto_original)
        .filter(Boolean)
        .map((t) => `<div>• ${esc(t)}</div>`)
        .join('');

      html += `
        <article class="stop-card ${isDone ? 'delivered' : ''}" data-sid="${esc(stop.id)}">
          <div class="stop-top">
            <div class="stop-number">${stop.orden}</div>
            <div class="stop-main">
              <h4 class="stop-address">${esc(displayAddr)}</h4>
              <div class="stop-sub">
                <span>${esc(stop.localidad)}</span>
                <span class="km-pill">${fmtKm(stop.km)} km desde salida</span>
                ${stop.ubicadaPorZona ? `<span class="zone-pill-tag">ubicada por zona</span>` : ''}
                ${stop.aproximadaSN ? `<span class="zone-pill-tag" style="background:var(--amber-bg);color:var(--amber);border-color:var(--amber-border);">S/N · aprox.</span>` : ''}
              </div>
              ${stop.notaSN ? `<div class="stop-extra-item" style="margin-top:6px;background:var(--amber-bg);color:#5C2E00;">💡 ${esc(stop.notaSN)}</div>` : ''}
            </div>
          </div>
          ${multiPkg}
          ${extras ? `<div class="stop-extras">${extras}</div>` : ''}
          ${
            raws
              ? `<details class="stop-raw-toggle">
                  <summary>Ver texto leído por la IA</summary>
                  <div style="margin-top:4px;">${raws}</div>
                </details>`
              : ''
          }
          <div class="stop-actions">
            <button type="button" class="btn btn-primary btn-nav-inapp" data-go-sid="${esc(stop.id)}">
              ▶️ Ir (GPS)
            </button>
            <button type="button" class="btn btn-deliver ${isDone ? 'is-done' : ''}" data-toggle-sid="${esc(stop.id)}">
              ${isDone ? '✓ Entregada' : 'Marcar entregada'}
            </button>
          </div>
          <div style="margin-top:6px;">
            <a class="btn btn-outline btn-sm btn-block" href="${googleMapsNavUrl(stop)}" target="_blank" rel="noopener">
              🗺️ Abrir en Google Maps externo
            </a>
          </div>
        </article>
      `;
    }

    html += `</section>`;
  }

  html += `<div class="route-marker-banner end">🏁 Terminás acá (lo más cercano a tu punto de partida)</div>`;
  container.innerHTML = html;

  container.querySelectorAll('[data-toggle-sid]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const sid = btn.dataset.toggleSid;
      if (state.delivered[sid]) delete state.delivered[sid];
      else state.delivered[sid] = true;
      saveState();
      renderPlan();
    });
  });

  container.querySelectorAll('[data-go-sid]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const allStops = plan.grupos.flatMap((g) => g.paradas);
      const stop = allStops.find((s) => s.id === btn.dataset.goSid);
      if (stop) openFullscreenNav(stop, true);
    });
  });
}

/* =========================== Mapa interactivo (Google Maps JS API o Leaflet) =========================== */

let gmapInstance = null;
let gmapOverlays = [];
let gmapInfoWindow = null;
let gmapLoadedKey = null;

function loadGoogleMapsBootstrap(apiKey) {
  if (window.google?.maps?.importLibrary && gmapLoadedKey === apiKey) return Promise.resolve();
  gmapLoadedKey = apiKey;
  ((g) => {
    var h, a, k, p = 'The Google Maps JavaScript API', c = 'google', l = 'importLibrary', q = '__ib__', m = document, b = window;
    b = b[c] || (b[c] = {});
    var d = b.maps || (b.maps = {}), r = new Set(), e = new URLSearchParams(),
      u = () => h || (h = new Promise(async (f, n) => {
        await (a = m.createElement('script'));
        e.set('libraries', [...r] + '');
        for (k in g) e.set(k.replace(/[A-Z]/g, (t) => '_' + t[0].toLowerCase()), g[k]);
        e.set('callback', c + '.maps.' + q);
        a.src = `https://maps.${c}apis.com/maps/api/js?` + e;
        d[q] = f;
        a.onerror = () => (h = n(Error(p + ' could not load.')));
        m.head.append(a);
      }));
    if (!d[l]) d[l] = (f, ...n) => r.add(f) && u().then(() => d[l](f, ...n));
  })({ key: apiKey, v: 'weekly', language: 'es', region: 'AR' });
  return Promise.resolve();
}

async function renderGoogleMap(plan, apiKey) {
  if (mapInstance) {
    mapInstance.remove();
    mapInstance = null;
    markersLayer = null;
    $('map').innerHTML = '';
  }
  await loadGoogleMapsBootstrap(apiKey);
  const { Map, InfoWindow, Polyline } = await window.google.maps.importLibrary('maps');
  const { LatLngBounds } = await window.google.maps.importLibrary('core');
  const { AdvancedMarkerElement } = await window.google.maps.importLibrary('marker');

  if (!gmapInstance) {
    gmapInstance = new Map($('map'), {
      center: { lat: plan.origin.lat, lng: plan.origin.lng },
      zoom: 12,
      mapId: 'DEMO_MAP_ID',
      internalUsageAttributionIds: ['gmp_git_agentskills_v1'],
      streetViewControl: false,
      mapTypeControl: false,
    });
    gmapInfoWindow = new InfoWindow();
  }

  for (const ov of gmapOverlays) ov.map = null;
  gmapOverlays = [];

  const bounds = new LatLngBounds();
  const makePinEl = (txt, cls) => {
    const d = document.createElement('div');
    d.className = `map-pin ${cls || ''}`.trim();
    d.textContent = txt;
    return d;
  };

  const originMarker = new AdvancedMarkerElement({
    map: gmapInstance,
    position: { lat: plan.origin.lat, lng: plan.origin.lng },
    title: 'Punto de partida',
  });
  originMarker.append(makePinEl('🏠', 'origin'));
  originMarker.addListener('click', () => {
    gmapInfoWindow.setContent(`<strong>Punto de partida</strong><br>${esc(plan.origin.label)}`);
    gmapInfoWindow.open({ anchor: originMarker, map: gmapInstance });
  });
  gmapOverlays.push(originMarker);
  bounds.extend({ lat: plan.origin.lat, lng: plan.origin.lng });

  const pathPts = [];
  for (const g of plan.grupos) {
    for (const s of g.paradas) {
      const done = Boolean(state.delivered[s.id]);
      const main = s.pedidos[0] || {};
      const title = main.calle && main.altura ? `${main.calle} ${main.altura}` : s.direccion;
      const m = new AdvancedMarkerElement({
        map: gmapInstance,
        position: { lat: s.lat, lng: s.lng },
        title: `#${s.orden} · ${title}`,
      });
      m.append(makePinEl(String(s.orden), done ? 'done' : ''));
      m.addListener('click', () => {
        gmapInfoWindow.setContent(
          `<strong>#${s.orden} · ${esc(title)}</strong><br>${esc(s.localidad)} (${fmtKm(s.km)} km)<br>` +
            `<a href="${googleMapsNavUrl(s)}" target="_blank" rel="noopener">Navegar en Google Maps</a>`,
        );
        gmapInfoWindow.open({ anchor: m, map: gmapInstance });
      });
      gmapOverlays.push(m);
      bounds.extend({ lat: s.lat, lng: s.lng });
      pathPts.push({ lat: s.lat, lng: s.lng });
    }
  }

  if (pathPts.length) {
    pathPts.push({ lat: plan.origin.lat, lng: plan.origin.lng });
    const poly = new Polyline({
      path: pathPts,
      strokeColor: '#2D3277',
      strokeOpacity: 0.65,
      strokeWeight: 3,
      map: gmapInstance,
    });
    gmapOverlays.push(poly);
    gmapInstance.fitBounds(bounds, 28);
  } else {
    gmapInstance.setCenter({ lat: plan.origin.lat, lng: plan.origin.lng });
    gmapInstance.setZoom(14);
  }
}

function ensureMap() {
  if (mapInstance || typeof window.L === 'undefined') return;
  const initPt = state.plan?.origin || { lat: -34.475, lng: -58.78 };
  mapInstance = window.L.map('map', {
    zoomControl: true,
    center: [initPt.lat, initPt.lng],
    zoom: 12,
  });
  window.L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; OpenStreetMap',
  }).addTo(mapInstance);
  markersLayer = window.L.layerGroup().addTo(mapInstance);
}

function renderMap(plan) {
  // Cumplimiento ToS de Google Maps Platform: si los datos provienen de Google, renderizamos sobre Google Maps JS API.
  if (plan.proveedores?.mapa === 'google' && serverStatus?.mapsJsKey) {
    renderGoogleMap(plan, serverStatus.mapsJsKey).catch((err) => console.error(err));
    return;
  }
  ensureMap();
  if (!mapInstance || !markersLayer) return;
  mapInstance.invalidateSize({ pan: false });
  markersLayer.clearLayers();

  const bounds = [];

  // Pin del punto de partida
  const originIcon = window.L.divIcon({
    className: '',
    html: `<div class="map-pin origin" title="Punto de partida">🏠</div>`,
    iconSize: [30, 30],
    iconAnchor: [15, 15],
  });
  window.L.marker([plan.origin.lat, plan.origin.lng], { icon: originIcon })
    .bindPopup(`<strong>Punto de partida</strong><br>${esc(plan.origin.label)}`)
    .addTo(markersLayer);
  bounds.push([plan.origin.lat, plan.origin.lng]);

  // Pines numerados de cada parada
  const linePts = [];
  for (const g of plan.grupos) {
    for (const s of g.paradas) {
      const done = Boolean(state.delivered[s.id]);
      const icon = window.L.divIcon({
        className: '',
        html: `<div class="map-pin ${done ? 'done' : ''}">${s.orden}</div>`,
        iconSize: [30, 30],
        iconAnchor: [15, 15],
      });
      const main = s.pedidos[0] || {};
      const title = main.calle && main.altura ? `${main.calle} ${main.altura}` : s.direccion;
      window.L.marker([s.lat, s.lng], { icon })
        .bindPopup(
          `<strong>#${s.orden} · ${esc(title)}</strong><br>${esc(s.localidad)} (${fmtKm(s.km)} km)<br>` +
            `<a href="${googleMapsNavUrl(s)}" target="_blank" rel="noopener">Navegar en Google Maps</a>`,
        )
        .addTo(markersLayer);
      bounds.push([s.lat, s.lng]);
      linePts.push([s.lat, s.lng]);
    }
  }
  if (linePts.length) {
    linePts.push([plan.origin.lat, plan.origin.lng]);
    window.L.polyline(linePts, { color: '#2D3277', weight: 3, opacity: 0.55, dashArray: '6 6' }).addTo(markersLayer);
  }

  if (bounds.length === 1) {
    mapInstance.setView(bounds[0], 14);
  } else if (bounds.length > 1) {
    mapInstance.fitBounds(bounds, { padding: [26, 26] });
  }
}

$('btn-fit-map').addEventListener('click', () => {
  if (state.plan) renderMap(state.plan);
});

/* =========================== Modo GPS Pantalla Completa + Camino Azul + Voz Guía =========================== */

let navMap = null;
let navMarkersLayer = null;
let navRouteLayer = null;
let navGpsMarker = null;
let navWatchId = null;
let navSelectedStop = null;
let navCurrentPos = null;
let navLastDeliveredStop = null;
let navFollowGps = false;
let navReqSeq = 0;
let navResizeObsAttached = false;
let navSteps = [];
let navStepIdx = 0;
let navVoiceOn = true;
let navLastSpoken = '';

function speakEs(text) {
  if (!navVoiceOn || !('speechSynthesis' in window) || !text) return;
  if (text === navLastSpoken) return;
  navLastSpoken = text;
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'es-AR';
    u.rate = 1.05;
    window.speechSynthesis.speak(u);
  } catch { /* ignorar si el navegador bloquea audio */ }
}

function distMeters(a, b) {
  const R = 6371000;
  const toR = (d) => (d * Math.PI) / 180;
  const dLat = toR(b.lat - a.lat);
  const dLng = toR(b.lng - a.lng);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(toR(a.lat)) * Math.cos(toR(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}

function isReliableZonaNorteGps(coords) {
  if (!coords || !Number.isFinite(coords.latitude) || !Number.isFinite(coords.longitude)) return false;
  // Descartamos geolocalización por IP de escritorio (> 1800 m de error) o fuera de AMBA Norte
  if (Number.isFinite(coords.accuracy) && coords.accuracy > 1800) return false;
  return (
    coords.latitude >= -34.70 &&
    coords.latitude <= -34.10 &&
    coords.longitude >= -59.30 &&
    coords.longitude <= -58.35
  );
}

function allPlanStops() {
  return state.plan ? state.plan.grupos.flatMap((g) => g.paradas) : [];
}

function nextPendingAfter(currentStop = null) {
  const all = allPlanStops();
  if (!all.length) return null;
  if (currentStop) {
    const idx = all.findIndex((s) => s.id === currentStop.id);
    if (idx >= 0) {
      for (let i = idx + 1; i < all.length; i++) {
        if (!state.delivered[all[i].id]) return all[i];
      }
    }
  }
  return all.find((s) => !state.delivered[s.id]) || null;
}

function stopDisplayTitle(s) {
  const m = s.pedidos?.[0] || {};
  return m.calle && m.altura ? `${m.calle} ${m.altura}` : s.direccion;
}

function stopExtraSummary(s) {
  const bits = [];
  if (s.paquetes > 1) bits.push(`📦 ${s.paquetes} paquetes`);
  for (const p of s.pedidos || []) {
    if (p.piso || p.depto) bits.push(`Piso/Dpto: ${[p.piso, p.depto].filter(Boolean).join(' ')}`);
    if (p.destinatario) bits.push(`Recibe: ${p.destinatario}`);
    if (p.observaciones) bits.push(p.observaciones);
  }
  if (s.notaSN) bits.push(s.notaSN);
  return [...new Set(bits)].join(' · ');
}

function refreshNavMapSize() {
  if (!navMap || $('nav-fullscreen').hidden) return;
  navMap.invalidateSize({ pan: false });
}

function ensureNavMap() {
  if (typeof window.L === 'undefined') return;
  if (!navMap) {
    const initPt = state.plan?.origin || { lat: -34.475, lng: -58.78 };
    navMap = window.L.map('nav-map', {
      zoomControl: true,
      center: [initPt.lat, initPt.lng],
      zoom: 13,
    });
    window.L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap',
    }).addTo(navMap);
    navRouteLayer = window.L.layerGroup().addTo(navMap);
    navMarkersLayer = window.L.layerGroup().addTo(navMap);
    navMap.on('dragstart', () => {
      navFollowGps = false;
    });
  }
  if (!navResizeObsAttached && 'ResizeObserver' in window) {
    const el = $('nav-map');
    if (el) {
      navResizeObsAttached = true;
      new ResizeObserver(() => refreshNavMapSize()).observe(el);
    }
  }
}

function renderNavMarkers() {
  if (!navMap || !navMarkersLayer || !state.plan) return [];
  navMarkersLayer.clearLayers();
  const bounds = [];

  const oIcon = window.L.divIcon({
    className: '',
    html: `<div class="map-pin origin" title="Punto de partida">🏠</div>`,
    iconSize: [30, 30],
    iconAnchor: [15, 15],
  });
  window.L.marker([state.plan.origin.lat, state.plan.origin.lng], { icon: oIcon })
    .bindPopup(`<strong>Punto de partida</strong><br>${esc(state.plan.origin.label)}`)
    .addTo(navMarkersLayer);
  bounds.push([state.plan.origin.lat, state.plan.origin.lng]);

  for (const s of allPlanStops()) {
    const done = Boolean(state.delivered[s.id]);
    const active = navSelectedStop && navSelectedStop.id === s.id;
    const cls = active ? 'active-target' : done ? 'done' : '';
    const icon = window.L.divIcon({
      className: '',
      html: `<div class="map-pin ${cls}">${s.orden}</div>`,
      iconSize: [30, 30],
      iconAnchor: [15, 15],
    });
    const mk = window.L.marker([s.lat, s.lng], { icon, zIndexOffset: active ? 600 : 0 }).addTo(navMarkersLayer);
    mk.on('click', () => selectNavStop(s, false));
    bounds.push([s.lat, s.lng]);
  }
  return bounds;
}

function resolveRouteOrigin(stop, explicitFromStop = null) {
  if (navCurrentPos) {
    return { pt: navCurrentPos, label: 'tu GPS' };
  }
  const prev = explicitFromStop || navLastDeliveredStop;
  if (prev && prev.id !== stop.id) {
    return { pt: { lat: prev.lat, lng: prev.lng }, label: `parada #${prev.orden}` };
  }
  return { pt: state.plan.origin, label: 'salida' };
}

function updateNavBottomButtons(stop) {
  const all = allPlanStops();
  const pendingCount = all.filter((s) => !state.delivered[s.id]).length;
  const isDone = stop ? Boolean(state.delivered[stop.id]) : false;
  const badge = $('nav-stop-badge');
  badge.classList.toggle('is-done-badge', isDone);

  const doneBtn = $('btn-nav-done-next');
  if (pendingCount === 0) {
    doneBtn.textContent = '🎉 Todas entregadas';
  } else if (isDone) {
    doneBtn.textContent = '⏭️ Ir a siguiente pendiente';
  } else if (pendingCount === 1) {
    doneBtn.textContent = '✓ Marcar última entrega';
  } else {
    doneBtn.textContent = '✓ Entregada → Siguiente';
  }
}

function selectNavStop(stop, autoGo = false, fromStop = null) {
  if (!stop || !state.plan) return;
  navReqSeq++;
  navSelectedStop = stop;
  navSteps = [];
  navStepIdx = 0;

  $('nav-stop-badge').textContent = String(stop.orden);
  $('nav-stop-title').textContent = stopDisplayTitle(stop);
  $('nav-stop-meta').textContent = `${stop.localidad} · ${fmtKm(stop.km)} km desde salida${stop.paquetes > 1 ? ` · ${stop.paquetes} paquetes` : ''}`;

  const notes = stopExtraSummary(stop);
  const notesBox = $('nav-stop-notes');
  if (notesBox) {
    notesBox.textContent = notes;
    notesBox.hidden = !notes;
  }

  const gmapsLink = $('btn-nav-gmaps');
  if (gmapsLink) gmapsLink.href = googleMapsNavUrl(stop);

  updateNavBottomButtons(stop);

  if (navRouteLayer) navRouteLayer.clearLayers();
  renderNavMarkers();
  refreshNavMapSize();

  if (autoGo) {
    const { pt: fromPt } = resolveRouteOrigin(stop, fromStop);
    if (navMap) {
      // Vista previa inmediata (0 ms) para que el mapa y los pines siempre se vean nítidos mientras llega el camino por calles
      window.L.polyline(
        [
          [fromPt.lat, fromPt.lng],
          [stop.lat, stop.lng],
        ],
        { color: '#1A73E8', weight: 4, opacity: 0.45, dashArray: '8 8' },
      ).addTo(navRouteLayer);
      navMap.fitBounds(
        [
          [fromPt.lat, fromPt.lng],
          [stop.lat, stop.lng],
        ],
        { padding: [52, 52], maxZoom: 16 },
      );
    }
    startBlueRoute(stop, fromStop);
  } else {
    $('nav-turn-icon').textContent = '📍';
    $('nav-turn-text').textContent = `Parada #${stop.orden}: ${stopDisplayTitle(stop)}`;
    $('nav-turn-sub').textContent = 'Apretá "▶️ Ir (camino azul)" para trazar la ruta calle por calle';
    refreshNavMapSize();
    if (navMap) {
      navMap.setView([stop.lat, stop.lng], 15);
    }
  }
}

function updateTurnBanner() {
  if (!navSteps.length) return;
  const st = navSteps[Math.min(navStepIdx, navSteps.length - 1)];
  $('nav-turn-icon').textContent = st.icono || '⬆️';
  $('nav-turn-text').textContent = st.texto;
  const distTxt = st.distanciaM >= 1000 ? `${(st.distanciaM / 1000).toFixed(1)} km` : `${st.distanciaM} m`;
  $('nav-turn-sub').textContent =
    st.distanciaM > 0
      ? `Tramo: ${distTxt}${navSelectedStop ? ` · Hacia #${navSelectedStop.orden} ${stopDisplayTitle(navSelectedStop)}` : ''}`
      : 'Destino alcanzado';
  refreshNavMapSize();
}

function startGpsWatch() {
  if (navWatchId != null || !navigator.geolocation) return;
  navWatchId = navigator.geolocation.watchPosition(
    (pos) => {
      if (!isReliableZonaNorteGps(pos.coords)) return;
      const nextPos = { lat: pos.coords.latitude, lng: pos.coords.longitude };
      const movedEnough = !navCurrentPos || distMeters(navCurrentPos, nextPos) >= 8;
      navCurrentPos = nextPos;
      if (navMap) {
        if (!navGpsMarker) {
          const gpsIcon = window.L.divIcon({
            className: '',
            html: `<div class="map-pin gps-dot"></div>`,
            iconSize: [20, 20],
            iconAnchor: [10, 10],
          });
          navGpsMarker = window.L.marker([navCurrentPos.lat, navCurrentPos.lng], { icon: gpsIcon, zIndexOffset: 1000 }).addTo(navMap);
        } else {
          navGpsMarker.setLatLng([navCurrentPos.lat, navCurrentPos.lng]);
        }
        if (navFollowGps && movedEnough) {
          navMap.panTo([navCurrentPos.lat, navCurrentPos.lng], { animate: true });
        }
      }
      // Avanza al siguiente paso de voz cuando te acercás a menos de 45 metros de la maniobra actual
      if (navSteps.length && navStepIdx < navSteps.length - 1) {
        const nextSt = navSteps[navStepIdx + 1];
        if (nextSt.lat != null && distMeters(navCurrentPos, nextSt) < 45) {
          navStepIdx++;
          updateTurnBanner();
          speakEs(navSteps[navStepIdx].texto);
        }
      }
    },
    () => {},
    { enableHighAccuracy: true, maximumAge: 5000, timeout: 10000 },
  );
}

async function fetchGuidedRouteWithRetry(from, to) {
  let lastErr = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 14000);
      try {
        const res = await fetch('/api/ruta-guiada', {
          method: 'POST',
          signal: ctrl.signal,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ from, to }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'No pude trazar el camino azul.');
        return data;
      } finally {
        clearTimeout(timer);
      }
    } catch (err) {
      lastErr = err;
      if (attempt === 0) await new Promise((r) => setTimeout(r, 500));
    }
  }
  throw lastErr || new Error('No pude conectar con el servidor de rutas.');
}

async function startBlueRoute(stop, fromStop = null) {
  if (!stop || !state.plan) return;
  const seq = ++navReqSeq;
  ensureNavMap();
  refreshNavMapSize();

  const { pt: from, label: fromLabel } = resolveRouteOrigin(stop, fromStop);
  $('nav-turn-icon').textContent = '⏳';
  $('nav-turn-text').textContent = `Trazando camino azul a parada #${stop.orden}...`;
  $('nav-turn-sub').textContent = `${stopDisplayTitle(stop)} (desde ${fromLabel})`;
  refreshNavMapSize();

  startGpsWatch();

  try {
    const data = await fetchGuidedRouteWithRetry(from, { lat: stop.lat, lng: stop.lng });
    if (seq !== navReqSeq) return; // El usuario ya cambió a otra parada

    navRouteLayer.clearLayers();
    if (Array.isArray(data.path) && data.path.length >= 2) {
      // Borde blanco + camino azul grueso estilo GPS
      window.L.polyline(data.path, { color: '#FFFFFF', weight: 10, opacity: 0.92 }).addTo(navRouteLayer);
      const blueLine = window.L.polyline(data.path, {
        color: '#1A73E8',
        weight: 6,
        opacity: 1,
        dashArray: data.aproximada ? '10 8' : null,
      }).addTo(navRouteLayer);
      refreshNavMapSize();
      navMap.fitBounds(blueLine.getBounds(), { padding: [50, 50], maxZoom: 17 });
    } else if (navMap) {
      navMap.setView([stop.lat, stop.lng], 16);
    }

    navSteps = data.steps || [];
    navStepIdx = navSteps.length > 1 ? 1 : 0;
    navLastSpoken = '';
    updateTurnBanner();
    $('nav-stop-meta').textContent = `A ${fmtKm(data.distanciaKm)} km (~${data.duracionMin} min desde ${fromLabel}) · ${stop.localidad}`;

    const firstSpeech = `Parada ${stop.orden}, ${stopDisplayTitle(stop)}. ${navSteps[navStepIdx]?.texto || ''}`;
    speakEs(firstSpeech);
  } catch (err) {
    if (seq !== navReqSeq) return;
    $('nav-turn-icon').textContent = '🧭';
    $('nav-turn-text').textContent = `Parada #${stop.orden}: ${stopDisplayTitle(stop)}`;
    $('nav-turn-sub').textContent = 'Sin conexión temporal de calles · Podés tocar "↗ Google Maps" arriba';
    refreshNavMapSize();
    if (navMap) {
      navMap.fitBounds(
        [
          [from.lat, from.lng],
          [stop.lat, stop.lng],
        ],
        { padding: [52, 52], maxZoom: 16 },
      );
    }
  }
}

function openFullscreenNav(stop = null, autoGo = false) {
  if (!state.plan) return;
  navLastDeliveredStop = null;
  $('nav-fullscreen').hidden = false;
  document.body.style.overflow = 'hidden';
  ensureNavMap();
  refreshNavMapSize();

  const target = stop || nextPendingAfter(null) || allPlanStops()[0] || null;
  const bounds = renderNavMarkers();
  if (target) {
    selectNavStop(target, autoGo);
    if (!autoGo && bounds.length > 1 && navMap) {
      navMap.fitBounds(bounds, { padding: [36, 36] });
    }
  }

  requestAnimationFrame(() => {
    refreshNavMapSize();
    setTimeout(refreshNavMapSize, 140);
  });
}

function closeFullscreenNav() {
  navReqSeq++;
  $('nav-fullscreen').hidden = true;
  document.body.style.overflow = '';
  navFollowGps = false;
  if (navWatchId != null && navigator.geolocation) {
    navigator.geolocation.clearWatch(navWatchId);
    navWatchId = null;
  }
  if ('speechSynthesis' in window) window.speechSynthesis.cancel();
  if (state.plan) renderMap(state.plan);
}

function stepNavRelative(delta) {
  const all = allPlanStops();
  if (!all.length) return;
  const curIdx = navSelectedStop ? all.findIndex((s) => s.id === navSelectedStop.id) : 0;
  const nextIdx = ((curIdx < 0 ? 0 : curIdx) + delta + all.length) % all.length;
  selectNavStop(all[nextIdx], false);
}

$('btn-open-fullscreen').addEventListener('click', () => openFullscreenNav(null, false));
$('btn-nav-close').addEventListener('click', closeFullscreenNav);
$('btn-nav-go').addEventListener('click', () => {
  if (navSelectedStop) startBlueRoute(navSelectedStop);
});
$('btn-nav-prev').addEventListener('click', () => stepNavRelative(-1));
$('btn-nav-next').addEventListener('click', () => stepNavRelative(1));
$('btn-nav-fit-all').addEventListener('click', () => {
  if (!navMap || !state.plan) return;
  navFollowGps = false;
  const bounds = renderNavMarkers();
  if (bounds.length > 1) navMap.fitBounds(bounds, { padding: [36, 36] });
});
$('btn-nav-voice').addEventListener('click', () => {
  navVoiceOn = !navVoiceOn;
  $('btn-nav-voice').textContent = navVoiceOn ? '🔊 Voz: ON' : '🔇 Voz: OFF';
  if (!navVoiceOn && 'speechSynthesis' in window) window.speechSynthesis.cancel();
});
$('btn-nav-center').addEventListener('click', () => {
  if (!navMap) return;
  if (navCurrentPos) {
    navFollowGps = true;
    navMap.setView([navCurrentPos.lat, navCurrentPos.lng], 16);
  } else if (navSelectedStop) {
    navMap.setView([navSelectedStop.lat, navSelectedStop.lng], 15);
  }
});
$('btn-nav-done-next').addEventListener('click', () => {
  if (!navSelectedStop || !state.plan) return;
  const completed = navSelectedStop;
  const wasAlreadyDone = Boolean(state.delivered[completed.id]);
  if (!wasAlreadyDone) {
    state.delivered[completed.id] = true;
    saveState();
    renderProgress(state.plan);
    renderRouteList(state.plan);
  }
  navLastDeliveredStop = completed;

  const next = nextPendingAfter(completed);
  if (next) {
    selectNavStop(next, true, completed);
  } else {
    navReqSeq++;
    if (navRouteLayer) navRouteLayer.clearLayers();
    const bounds = renderNavMarkers();
    updateNavBottomButtons(completed);
    if (navMap && bounds.length > 1) {
      navMap.fitBounds(bounds, { padding: [40, 40] });
    }
    speakEs('¡Terminaste todas las entregas del recorrido!');
    $('nav-turn-icon').textContent = '🎉';
    $('nav-turn-text').textContent = '¡Terminaste todas las entregas!';
    $('nav-turn-sub').textContent = `Las ${allPlanStops().length} paradas están marcadas como entregadas`;
    refreshNavMapSize();
  }
});

/* =========================== Arranque =========================== */

initServerStatus();
goStep(currentStep);
