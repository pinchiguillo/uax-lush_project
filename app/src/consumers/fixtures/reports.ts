export const abcBreakdown = [
  {
    cls: "Clase A · Alta rotación",
    skus: "184 artículos (15 %)",
    movementsShare: "72 % de las líneas de picking",
    occupancy: "84 %",
    accuracy: "99,4 %",
    note: "Ubicados en niveles A y B de pasillos 01–03 y cabeceras PK.",
  },
  {
    cls: "Clase B · Rotación media",
    skus: "412 artículos (34 %)",
    movementsShare: "21 % de las líneas de picking",
    occupancy: "78 %",
    accuracy: "98,9 %",
    note: "Ubicados en pasillos 04–06 y niveles intermedios.",
  },
  {
    cls: "Clase C · Baja rotación",
    skus: "624 artículos (51 %)",
    movementsShare: "7 % de las líneas de picking",
    occupancy: "69 %",
    accuracy: "98,1 %",
    note: "Reserva en niveles C y D; candidatos a compactación trimestral.",
  },
];

export const shrinkageReasons = [
  {
    reason: "Rotura o aplastamiento en manipulación",
    incidents: 14,
    units: -48,
    value: "412,80 €",
    warehouse: "MAD-01",
  },
  {
    reason: "Caducidad en cámara de frío",
    incidents: 4,
    units: -24,
    value: "680,00 €",
    warehouse: "BCN-02",
  },
  {
    reason: "Diferencia en recuento cíclico",
    incidents: 7,
    units: -19,
    value: "194,50 €",
    warehouse: "MAD-01",
  },
  {
    reason: "Merma en recepción de proveedor",
    incidents: 3,
    units: -12,
    value: "108,20 €",
    warehouse: "SVQ-04",
  },
];
