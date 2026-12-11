import { test } from 'node:test';
import assert from 'node:assert/strict';

import { settingsFrom } from '../lib/config.js';
import { buildStops, clusterStops, orderPlan } from '../lib/planner.js';
import { validateExtracted, missingFieldProblems } from '../lib/extract.js';
import { evaluateGoogle, evaluateGeoref } from '../lib/geocode.js';
import { streetMatches } from '../lib/text.js';
import { localityCheck, partidosFor } from '../lib/localidades.js';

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
