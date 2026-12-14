import { test } from 'node:test';
import assert from 'node:assert/strict';

import { settingsFrom } from '../lib/config.js';
import { buildStops, clusterStops, orderPlan } from '../lib/planner.js';
import { validateExtracted, missingFieldProblems } from '../lib/extract.js';
import { evaluateGoogle, evaluateGeoref, evaluateArcgis, pickCandidateByZone, cleanStreetForSearch } from '../lib/geocode.js';
import { streetMatches } from '../lib/text.js';
import { localityCheck, partidosFor, findLocalityInText, inferWorkingZone } from '../lib/localidades.js';
import { parseOcrLines } from '../lib/ocr-free.js';
import { decodePolyline6, maneuverTextEs, buildFallbackGuidedRoute, getGuidedRoute } from '../lib/routing.js';

const S = settingsFrom({});

const stop = (id, lat, lng, km, localidad) => ({ id, lat, lng, km, localidad, paquetes: 1, pedidos: [] });

test('agrupa por cercanía con enlace completo (sin cadenas largas)', () => {
  // Tres puntos en fila separados 2 km: A-B y B-C están cerca, pero A-C a 4 km.
  const a = stop('a', -34.40, -58.90, 30, 'Pilar');
  const b = stop('b', -34.40, -58.90 + 0.0218, 28, 'Pilar'); // ~2 km
  const c = stop('c', -34.40, -58.90 + 0.0436, 26, 'Pilar'); // ~4 km de A
  const clusters = clusterStops([a, b, c], 2.5);
  assert.equal(clusters.length, 2);
});

test('ordena grupos del más lejano al más cercano y dentro del grupo también', () => {
  const stops = [
    stop('t1', -34.4930, -58.6200, 1.5, 'Don Torcuato'),
    stop('p1', -34.4580, -58.9130, 31.2, 'Pilar'),
    stop('t2', -34.4950, -58.6250, 2.1, 'Don Torcuato'),
    stop('p2', -34.4600, -58.9100, 30.4, 'Pilar'),
    stop('e1', -34.3480, -58.7950, 28.0, 'Belén de Escobar'),
  ];
  const plan = orderPlan(stops, S);
  assert.deepEqual(plan.grupos.map((g) => g.nombre), ['Pilar', 'Belén de Escobar', 'Don Torcuato']);
  assert.deepEqual(plan.grupos[0].paradas.map((p) => p.id), ['p1', 'p2']);
  assert.deepEqual(plan.grupos[2].paradas.map((p) => p.id), ['t2', 't1']);
  assert.deepEqual(plan.grupos.flatMap((g) => g.paradas.map((p) => p.orden)), [1, 2, 3, 4, 5]);
});

test('avisa "queda lejos" solo si supera el umbral', () => {
  const far = orderPlan([stop('a', -34.45, -58.91, 31, 'Pilar')], S);
  assert.ok(far.avisoLejos);
  assert.equal(far.avisoLejos.grupo, 'Pilar');
  const near = orderPlan([stop('a', -34.49, -58.62, 8, 'Don Torcuato')], S);
  assert.equal(near.avisoLejos, null);
  const custom = orderPlan([stop('a', -34.49, -58.62, 8, 'Don Torcuato')], settingsFrom({ farKm: 5 }));
  assert.ok(custom.avisoLejos);
});

test('dos pedidos con la misma dirección son una sola parada con varios paquetes', () => {
  const geo = { lat: -34.49, lng: -58.62, direccion: 'X 100', localidad: 'Don Torcuato' };
  const e = (id, extra = {}) => ({ id, calle: 'Av. Pres. Perón', altura: '1500', localidad: 'Don Torcuato', paquetes: 1, ...extra });
  const stops = buildStops(
    [
      { entry: e('1'), geo },
      { entry: e('2', { calle: 'AV PRES PERON', depto: 'B' }), geo },
      { entry: e('3', { altura: '1600' }), geo: { ...geo, lat: -34.50 } },
    ],
    S,
  );
  assert.equal(stops.length, 2);
  assert.equal(stops[0].paquetes, 2);
  assert.equal(stops[0].pedidos.length, 2);
});

test('valida lo que leyó la IA: faltantes, ilegibles e invenciones', () => {
  const ok = validateExtracted({
    texto_original: 'Av. Pres. Perón 1.500, Don Torcuato - Casa', calle: 'Av. Pres. Perón', altura: '1500',
    localidad: 'Don Torcuato', legible: true, dudas: [],
  });
  assert.deepEqual(ok.problemas, []);

  const inventada = validateExtracted({
    texto_original: 'Sarmiento, Don Torcuato', calle: 'Sarmiento', altura: '1200', localidad: 'Don Torcuato',
    legible: true, dudas: [],
  });
  assert.ok(inventada.problemas.some((p) => p.includes('altura no aparece')));

  const sinAltura = validateExtracted({
    texto_original: 'Belgrano S/N, Pilar', calle: 'Belgrano', altura: null, localidad: 'Pilar', legible: true, dudas: [],
  });
  assert.ok(sinAltura.problemas.includes('Altura faltante'));

  const borrosa = validateExtracted({
    texto_original: 'Mitre 12?5', calle: 'Mitre', altura: '1205', localidad: null, legible: false,
    dudas: ['la altura puede ser 1205 o 1255'],
  });
  assert.ok(borrosa.problemas.some((p) => p.includes('ilegible')));
  assert.ok(borrosa.problemas.some((p) => p.includes('1205 o 1255')));
  assert.ok(borrosa.problemas.some((p) => p.includes('Falta la localidad')));
  assert.deepEqual(missingFieldProblems({ calle: 'A', altura: '1', localidad: 'B' }), []);
});

test('compara nombres de calles con abreviaturas', () => {
  assert.ok(streetMatches('Av. Pres. Perón', 'Avenida Presidente Juan Domingo Perón'));
  assert.ok(streetMatches('Gral. Paz', 'General Paz'));
  assert.ok(streetMatches('Libertador', 'Avenida del Libertador'));
  assert.ok(!streetMatches('Lavalle', 'Belgrano'));
  assert.ok(streetMatches('Ruta 8', 'Ruta Nacional 8'));
  assert.ok(!streetMatches('Ruta 8', 'Ruta Provincial 26'));
});

test('verifica localidades y partidos', () => {
  assert.deepEqual(partidosFor('Don Torcuato'), ['Tigre']);
  assert.ok(localityCheck('Don Torcuato', ['Don Torcuato'], ['Tigre']));
  assert.ok(!localityCheck('Don Torcuato', ['General Pacheco'], ['Tigre']));
  assert.ok(localityCheck('Nordelta', [], ['Tigre Partido']));
  assert.ok(!localityCheck('Del Viso', ['Escobar'], ['Escobar']));
});

const gResult = (over = {}) => ({
  formatted_address: 'Av. Pres. Perón 1500, B1611 Don Torcuato, Provincia de Buenos Aires, Argentina',
  geometry: { location: { lat: -34.4900, lng: -58.6200 }, location_type: 'ROOFTOP' },
  address_components: [
    { long_name: '1500', types: ['street_number'] },
    { long_name: 'Avenida Presidente Perón', types: ['route'] },
    { long_name: 'Don Torcuato', types: ['locality', 'political'] },
    { long_name: 'Tigre', types: ['administrative_area_level_2', 'political'] },
    { long_name: 'Provincia de Buenos Aires', types: ['administrative_area_level_1', 'political'] },
  ],
  ...over,
});
const entry = { calle: 'Av. Pres. Perón', altura: '1500', localidad: 'Don Torcuato' };

test('Google: acepta un resultado exacto', () => {
  const r = evaluateGoogle(entry, [gResult()], S);
  assert.equal(r.ok, true);
});

test('Google: marca dudosa la baja precisión, la altura distinta, la ambigüedad y fuera de zona', () => {
  const approx = evaluateGoogle(entry, [gResult({ geometry: { location: { lat: -34.49, lng: -58.62 }, location_type: 'GEOMETRIC_CENTER' } })], S);
  assert.equal(approx.ok, false);
  assert.ok(approx.motivos.some((m) => m.includes('aproximada')));

  const otherNum = gResult();
  otherNum.address_components[0].long_name = '1550';
  assert.ok(evaluateGoogle(entry, [otherNum], S).motivos.some((m) => m.includes('otra altura')));

  const far = gResult({ geometry: { location: { lat: -34.45, lng: -58.91 }, location_type: 'ROOFTOP' } });
  const amb = evaluateGoogle(entry, [gResult(), far], S);
  assert.ok(amb.motivos.some((m) => m.includes('ambigua')));
  assert.equal(amb.candidatos.length, 2);

  const mardel = gResult({ geometry: { location: { lat: -38.0, lng: -57.55 }, location_type: 'ROOFTOP' } });
  assert.ok(evaluateGoogle(entry, [mardel], S).motivos[0].includes('fuera de zona'));

  const partial = evaluateGoogle(entry, [gResult({ partial_match: true })], S);
  assert.equal(partial.ok, false);
});

test('georef: tres "Belgrano 500" en Pilar es ambiguo', () => {
  const d = (nombre, lat, lng) => ({
    calle: { nombre }, altura: { valor: 500 }, departamento: { nombre: 'Pilar' },
    localidad_censal: { nombre: 'Pilar' }, ubicacion: { lat, lon: lng },
  });
  const r = evaluateGeoref(
    { calle: 'Belgrano', altura: '500', localidad: 'Pilar' },
    [d('BELGRANO', -34.4772, -58.9056), d('MANUEL BELGRANO', -34.4572, -58.9458), d('CALLE BELGRANO', -34.4569, -58.9140)],
    S,
  );
  assert.equal(r.ok, false);
  assert.ok(r.motivos[0].includes('ambigua'));
  assert.equal(r.candidatos.length, 3);
});

test('OCR Envíos Extra: nunca toma "Entrega 1 unidad | ETIQUETA" como calle y conserva paquetes y paradas', () => {
  const pedidos = parseOcrLines([
    '1 Av. Rivadavia 660',
    'Pilar',
    'Entrega 1 unidad | ETIQUETA',
    '2 Sarmiento 1200',
    'Entrega 2 unidades | ETIQUETA',
    '3 25 de Mayo 800, CP 1625',
    'Entrega 1 unidad | ETIQUETA',
  ]);
  assert.equal(pedidos.length, 3);
  assert.equal(pedidos[0].calle, 'Av. Rivadavia');
  assert.equal(pedidos[0].altura, '660');
  assert.equal(pedidos[0].localidad, 'Pilar');
  assert.equal(pedidos[0].paquetes, 1);

  // El pedido 2 omitía localidad explícita -> la infiere de la zona dominante de la captura
  assert.equal(pedidos[1].calle, 'Sarmiento');
  assert.equal(pedidos[1].altura, '1200');
  assert.equal(pedidos[1].paquetes, 2);
  assert.ok(pedidos[1].localidad);
  assert.equal(pedidos[1].localidad_inferida, true);
  assert.deepEqual(pedidos[1].dudas, []);

  // El pedido 3 usa código postal 1625 -> Belén de Escobar y conserva "25 de Mayo" sin cortar el "25"
  assert.equal(pedidos[2].calle, '25 de Mayo');
  assert.equal(pedidos[2].altura, '800');
  assert.equal(pedidos[2].localidad, 'Belén de Escobar');
  assert.equal(pedidos[2].paquetes, 1);

  assert.ok(!pedidos.some((p) => /entrega|etiqueta|unidad/i.test(p.calle)));
});

test('inteligencia de zona: detecta zona dominante, lee códigos postales y desambigua por cercanía', () => {
  assert.equal(findLocalityInText('Av. Belgrano 1000, B1619 Garín'), 'Garín');
  assert.equal(findLocalityInText('Mitre 500, CP 1611'), 'Don Torcuato');

  const zona = inferWorkingZone([
    { localidad: 'Grand Bourg' },
    { localidad: 'Los Polvorines' },
    { localidad: 'Grand Bourg' },
  ]);
  assert.equal(zona.localidadPrincipal, 'Grand Bourg');
  assert.ok(zona.partidos.includes('Malvinas Argentinas'));

  // Desambiguación por radio de zona de trabajo (<= 7 km vs > 9 km)
  const center = { lat: -34.487, lng: -58.725 }; // Grand Bourg
  const picked = pickCandidateByZone(
    [
      { lat: -34.492, lng: -58.720, label: 'Cerca en Grand Bourg' },
      { lat: -34.630, lng: -58.790, label: 'Lejos en Moreno' },
    ],
    center,
    7,
    9,
  );
  assert.equal(picked?.label, 'Cerca en Grand Bourg');

  // Si ambos candidatos están cerca del centro (< 9 km), NO adivina
  const ambiguous = pickCandidateByZone(
    [
      { lat: -34.487, lng: -58.725, label: 'Opción A' },
      { lat: -34.470, lng: -58.710, label: 'Opción B' },
    ],
    center,
    7,
    9,
  );
  assert.equal(ambiguous, null);
});

test('casos reales de Pilar: Ohiggins, Cortéz, Pasteur, Ruta Provincial 25 SN y validador ArcGIS', () => {
  assert.ok(streetMatches('Ohiggins', 'O Higgins Gral'));
  assert.ok(streetMatches("O'Higgins", 'Calle General O Higgins'));
  assert.ok(streetMatches('Cortéz', 'Calle Hernan Cortez'));
  assert.ok(streetMatches('Calle Doctor Luis Pasteur', 'Calle Pasteur'));
  assert.ok(streetMatches('Calle Cristobal Colon', 'COLON'));
  assert.ok(!streetMatches('Corbeta Cefiro', 'Fragata Cefiro'));

  assert.equal(cleanStreetForSearch('cortéz pilar', 'Pilar'), 'cortéz');
  assert.equal(cleanStreetForSearch('E Calle Cañonera Tortuga', 'Pilar'), 'Calle Cañonera Tortuga');

  const parsedRuta = parseOcrLines(['Calle Ruta Provincial 25 SN -', 'Barrio Boca Ratón SN', 'Pilar']);
  assert.equal(parsedRuta.length, 1);
  assert.equal(parsedRuta[0].calle, 'Ruta Provincial 25');
  assert.equal(parsedRuta[0].altura, null);

  // ArcGIS: rechaza resultados tipo Locality (cuando la calle no existe, ej: "la Carmencita 221")
  const fakeLoc = evaluateArcgis(
    { calle: 'la Carmencita', altura: '221', localidad: 'Pilar' },
    [{ score: 85, location: { x: -58.907, y: -34.469 }, attributes: { Addr_type: 'Locality', Match_addr: 'Pilar', City: 'Pilar', Subregion: 'Pilar', Region: 'Provincia de Buenos Aires' } }],
    S,
  );
  assert.equal(fakeLoc.ok, false);

  // ArcGIS: acepta StreetAddress exacto en Zona Norte
  const okArc = evaluateArcgis(
    { calle: 'Ohiggins', altura: '1734', localidad: 'Pilar' },
    [{
      score: 98.97,
      location: { x: -58.91598, y: -34.47812 },
      attributes: {
        Addr_type: 'StreetAddress',
        AddNum: '1734',
        StPreType: 'Calle',
        StName: "General O'Higgins",
        City: 'Pilar',
        Subregion: 'Pilar',
        Region: 'Provincia de Buenos Aires',
        Match_addr: "Calle General O'Higgins 1734, Pilar",
      },
    }],
    S,
  );
  assert.equal(okArc.ok, true);
});

test('ruta guiada GPS: soporta maniobras en español, mismo punto sin crashear y respaldo sin conexión', async () => {
  assert.equal(maneuverTextEs({ name: 'Sebastián Elcano', maneuver: { type: 'turn', modifier: 'right' } }), 'Doblá a la derecha por Sebastián Elcano');
  assert.equal(maneuverTextEs({ name: 'Ruta 28', maneuver: { type: 'roundabout', exit: 2 } }), 'En la rotonda, tomá la 2ª salida por Ruta 28');

  // Si origen y destino están a menos de 25 m, responde al instante sin fallar
  const samePt = await getGuidedRoute({ lat: -34.4587, lng: -58.9142 }, { lat: -34.45875, lng: -58.91422 });
  assert.equal(samePt.motor, 'en-destino');
  assert.equal(samePt.path.length, 2);

  // Respaldo directo nunca lanza excepción
  const fb = buildFallbackGuidedRoute({ lat: -34.49, lng: -58.62 }, { lat: -34.45, lng: -58.91 });
  assert.equal(fb.aproximada, true);
  assert.equal(fb.path.length, 2);
  assert.ok(fb.distanciaKm > 20);
  assert.ok(Array.isArray(decodePolyline6('')));
});

test('OCR Envíos Extra: limpia cuadritos mal leídos como "[e]" o "Le)" con altura en línea siguiente', () => {
  const p = parseOcrLines([
    '12:00hs a 16:30hs',
    '[e] Calle El Callao',
    '1540',
    'Tortuguitas',
    'Entrega 2 unidades | ETIQUETA',
    'Le) Las Araucarias',
    '1450',
    'Tortuguitas',
    'Entrega 2 unidades | ETIQUETA',
  ]);
  assert.equal(p.length, 2);
  assert.equal(p[0].calle, 'Calle El Callao');
  assert.equal(p[0].altura, '1540');
  assert.equal(p[0].paquetes, 2);
  assert.equal(p[1].calle, 'Las Araucarias');
  assert.equal(p[1].altura, '1450');
  assert.equal(p[1].paquetes, 2);
});
