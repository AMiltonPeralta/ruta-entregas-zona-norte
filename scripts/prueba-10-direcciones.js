// Prueba de punta a punta con direcciones reales de Zona Norte saliendo desde Don Torcuato.
// Verifica geocodificación real, distancias reales de manejo, agrupación por zona,
// consolidación de múltiples paquetes en la misma parada y detección de direcciones dudosas.

import assert from 'node:assert/strict';
import { makePlan } from '../lib/plan.js';

const ORIGIN = {
  lat: -34.4981,
  lng: -58.6287,
  label: 'Depósito Don Torcuato (Ruta 202 y Panamericana)',
};

const ENTRIES = [
  { id: '1', calle: 'Rivadavia', altura: '660', localidad: 'Pilar', texto_original: 'Rivadavia 660, Pilar' },
  { id: '2', calle: 'Rivadavia', altura: '660', localidad: 'Pilar', texto_original: 'Rivadavia 660, Pilar (2do paquete)' },
  { id: '3', calle: 'Tucumán', altura: '450', localidad: 'Pilar', texto_original: 'Tucumán 450, Pilar' },
  { id: '4', calle: 'Lorenzo López', altura: '500', localidad: 'Pilar', texto_original: 'Lorenzo López 500, Pilar' },
  { id: '5', calle: 'Tapia de Cruz', altura: '600', localidad: 'Belén de Escobar', texto_original: 'Tapia de Cruz 600, Belén de Escobar' },
  { id: '6', calle: 'Colón', altura: '600', localidad: 'Belén de Escobar', texto_original: 'Colón 600, Belén de Escobar' },
  { id: '7', calle: 'Belgrano', altura: '1000', localidad: 'Garín', texto_original: 'Belgrano 1000, Garín' },
  { id: '8', calle: 'Paunero', altura: '1500', localidad: 'San Miguel', texto_original: 'Paunero 1500, San Miguel' },
  { id: '9', calle: 'Cazón', altura: '1200', localidad: 'Tigre', texto_original: 'Av. Cazón 1200, Tigre' },
  { id: '10', calle: 'Italia', altura: '900', localidad: 'Tigre', texto_original: 'Av. Italia 900, Tigre' },
  { id: '11', calle: 'Hipólito Yrigoyen', altura: '1000', localidad: 'General Pacheco', texto_original: 'Hipólito Yrigoyen 1000, General Pacheco' },
  { id: '12', calle: 'Estrada', altura: '800', localidad: 'Don Torcuato', texto_original: 'Estrada 800, Don Torcuato' },
  // Dudosas a propósito:
  { id: '13', calle: 'Sarmiento', altura: null, localidad: 'Don Torcuato', texto_original: 'Sarmiento S/N, Don Torcuato', problemas: ['Altura faltante'] },
  { id: '14', calle: 'Alvear', altura: '1500', localidad: 'Don Torcuato', texto_original: 'Alvear 1500, Don Torcuato' },
];

console.log('Calculando recorrido real desde:', ORIGIN.label);
const plan = await makePlan({
  origin: ORIGIN,
  entries: ENTRIES,
  settings: { groupKm: 2.5, farKm: 15 },
});

console.log(`\nProveedores usados -> Mapa: ${plan.proveedores.mapa} | Rutas: ${plan.proveedores.rutas}`);
if (plan.avisoLejos) {
  console.log(`\n[AVISO DISTANCIA GRANDE] Che, este grupo (${plan.avisoLejos.grupo}, ${plan.avisoLejos.km} km) queda lejos, empezá por acá porque conviene ir primero y volver acercándote.`);
}

console.log('\n=== EMPEZÁ POR ACÁ ===');
for (const g of plan.grupos) {
  console.log(`\n--- Grupo: ${g.nombre} (${g.kmMax} a ${g.kmMin} km) ---`);
  for (const p of g.paradas) {
    const pkg = p.paquetes > 1 ? ` [${p.paquetes} PAQUETES]` : '';
    console.log(`  #${p.orden} | ${p.pedidos[0].calle} ${p.pedidos[0].altura}, ${p.localidad} | ${p.km} km por ruta${pkg}`);
  }
}
console.log('\n=== TERMINÁS ACÁ ===');

console.log(`\n=== DIRECCIONES DUDOSAS (${plan.dudosas.length}) ===`);
for (const d of plan.dudosas) {
  console.log(`  - "${d.entry.texto_original}" -> ${d.motivos.join(' | ')}`);
}

// Verificaciones automáticas:
assert.ok(plan.totalParadas >= 10, `Se esperaban al menos 10 paradas ubicadas, hubo ${plan.totalParadas}`);
assert.ok(plan.avisoLejos, 'Debería activarse el aviso de grupo lejano (> 15 km)');
assert.ok(plan.dudosas.some((d) => d.id === '13'), 'Sarmiento S/N debería quedar en dudosas');
assert.ok(plan.dudosas.some((d) => d.id === '14'), 'Alvear 1500, Don Torcuato debería quedar en dudosas por ambigüedad');

// Verificar que los grupos estén ordenados de mayor a menor kmMax
for (let i = 1; i < plan.grupos.length; i++) {
  assert.ok(plan.grupos[i - 1].kmMax >= plan.grupos[i].kmMax, 'Grupos mal ordenados');
}
// Verificar que dentro de cada grupo las paradas estén de mayor a menor km
for (const g of plan.grupos) {
  for (let i = 1; i < g.paradas.length; i++) {
    assert.ok(g.paradas[i - 1].km >= g.paradas[i].km, `Paradas mal ordenadas en ${g.nombre}`);
  }
}
// Verificar que Rivadavia 660 agrupó los 2 paquetes en 1 sola parada
const rivadavia = plan.grupos.flatMap((g) => g.paradas).find((p) => p.pedidos[0].calle === 'Rivadavia');
assert.equal(rivadavia?.paquetes, 2, 'Rivadavia 660 debería tener 2 paquetes en una sola parada');

console.log('\n✔ Todas las verificaciones del caso de prueba pasaron correctamente.');
