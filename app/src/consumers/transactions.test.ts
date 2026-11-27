import { it, expect, vi, afterEach } from 'vitest';
import { seedState } from '../../tests/fixtures/state';
afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });
// resetModules deja el módulo vacío: estos tests lo siembran de nuevo.
const seeded = async () => { const m = await import('./warehouse'); await m.warehouseConsumer.mutate((d) => Object.assign(d, seedState())); return m; };
const entries = () => Array.from({length: 50}, (_, n) => ({sku: `REGRESSION-${n}`, name:'Regression', cat:'Test', loc:'01-01-A', warehouse:'MAD-01', disp:10, min:0}));
it('retains inventory on reload after a bulk import', async () => {
  let cache: string | null = null;
  vi.stubGlobal('localStorage', {getItem: () => cache, setItem: (_: string, value: string) => { cache = value; }});
  const { warehouseConsumer: w } = await import('./warehouse');
  await w.createOrImportItems(entries());
  expect(w.getSnapshot().items.some(i => i.sku === 'REGRESSION-0')).toBe(true);
  vi.resetModules();
  const reloaded = await import('./warehouse');
  expect(reloaded.warehouseConsumer.getSnapshot().items.some(i => i.sku === 'REGRESSION-0')).toBe(true);
});
it('rolls back stock when persistence fails after a bulk import', async () => {
  const { warehouseConsumer: w } = await seeded();
  await w.createOrImportItems(entries());
  const item = w.getSnapshot().items.find(i => i.sku === 'REGRESSION-0')!;
  const before = item.disp;
  vi.stubGlobal('localStorage', {setItem: () => { throw Error('Quota exceeded'); }});
  await expect(w.adjustItemStock({sku:item.sku, warehouse:item.warehouse, itemName:item.name, qty:5, location:item.loc, note:'Regression'})).rejects.toThrow();
  expect(w.getSnapshot().items.find(i => i.sku === item.sku)!.disp).toBe(before);
});
it('rejects transfer receipt into a blocked destination', async () => {
  const { warehouseConsumer: w, advanceTransfer } = await seeded();
  const d = structuredClone(w.getSnapshot());
  const origin = d.items.find(i => i.sku === 'CJ-6040-DC' && i.warehouse === 'MAD-01')!;
  const dest = d.items.find(i => i.sku === origin.sku && i.warehouse === 'BCN-02')!;
  dest.st = 'ok';
  d.blockedLocations.push('BCN-02:BLOCKED-TEST');
  d.transfersList.unshift({code:'REGRESSION-TR', origin:'MAD-01', destination:'BCN-02', status:'En tránsito', scheduledDate:'2026-11-16', carrier:'Test', pallets:1, units:1, linesCount:1, createdBy:'Test', lines:[{sku:origin.sku, qty:1, location:'BLOCKED-TEST'}]});
  expect(() => advanceTransfer(d, 'REGRESSION-TR')).toThrow();
});
