import { geocodeEntry } from '../lib/geocode.js';
import { settingsFrom } from '../lib/config.js';

const s = settingsFrom({});
const list = process.argv.slice(2).map((x) => {
  const [calle, altura, localidad] = x.split('|');
  return { calle, altura, localidad };
});
for (const e of list) {
  const r = await geocodeEntry(e, s);
  console.log(`${e.calle} ${e.altura}, ${e.localidad} ->`, r.ok ? `OK ${r.direccion} (${r.lat.toFixed(5)},${r.lng.toFixed(5)})` : `DUDOSA: ${r.motivos.join('; ')} | cands: ${r.candidatos.map((c) => c.label).join(' / ')}`);
}
