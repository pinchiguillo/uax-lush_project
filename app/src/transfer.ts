export const transferSeed = [
  {
    sku: "CJ-6040-DC",
    name: "Caja cartón doble canal 60×40×40",
    avail: 1240,
    min: 300,
    qty: 360,
    dest: "03-12-C",
    mad: 140,
    madMin: 250,
    pallet: 120,
    kg: 0.9,
  },
  {
    sku: "FS-500-TR",
    name: "Film estirable transparente 500 mm",
    avail: 240,
    min: 60,
    qty: 120,
    dest: "PK-02-11",
    mad: 0,
    madMin: 60,
    pallet: 120,
    kg: 2.6,
  },
  {
    sku: "ET-100-150",
    name: "Etiqueta térmica 100×150 mm, rollo de 500",
    avail: 75,
    min: 30,
    qty: 90,
    dest: "PK-05-02",
    mad: 0,
    madMin: 40,
    pallet: 200,
    kg: 1.4,
  },
  {
    sku: "CJ-4030-SC",
    name: "Caja cartón simple canal 40×30×30",
    avail: 310,
    min: 150,
    qty: 200,
    dest: "03-10-B",
    mad: 85,
    madMin: 200,
    pallet: 240,
    kg: 0.45,
  },
];
export function transferTotals(lines: typeof transferSeed) {
  return {
    units: lines.reduce((n, l) => n + l.qty, 0),
    pallets: lines.reduce((n, l) => n + Math.ceil(l.qty / l.pallet), 0),
    kg: Math.round(lines.reduce((n, l) => n + l.qty * l.kg, 0)),
    invalid:
      lines.length === 0 ||
      lines.some(
        (l) => !Number.isInteger(l.qty) || l.qty <= 0 || l.qty > l.avail,
      ),
  };
}
