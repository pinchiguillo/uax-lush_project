import { describe, expect, it, vi } from "vitest";
import {
  warehouseConsumer,
  recordMovement,
  normalizeSearch,
  inventoryValue,
  lotDaysLeft,
  assignLot,
  blockOrWithdrawLot,
  refreshExpiry,
} from "./warehouse";

describe("warehouse consumer transactions", () => {
  it("commits inventory and audit together and rolls back invalid stock", async () => {
    const before = warehouseConsumer.getSnapshot();
    const item = before.items.find(
      (i) => i.sku === "CJ-6040-DC" && i.warehouse === "MAD-01",
    )!;
    const input = {
      sku: item.sku,
      itemName: item.name,
      warehouse: item.warehouse,
      type: "Ajuste" as const,
      origin: item.loc,
      destination: item.loc,
      qty: 5,
    };
    await warehouseConsumer.mutate((d) => recordMovement(d, input));
    const after = warehouseConsumer.getSnapshot();
    expect(after.movements[0].operator).toBe("Lucía Martín");
    expect(
      after.items.find(
        (i) => i.sku === item.sku && i.warehouse === item.warehouse,
      )!.disp,
    ).toBe(item.disp + 5);
    expect(after.movements).toHaveLength(before.movements.length + 1);
    expect(inventoryValue(after.items).amount).toBeCloseTo(
      inventoryValue(before.items).amount + 5 * item.unitCost!,
    );
    await expect(
      warehouseConsumer.mutate((d) =>
        recordMovement(d, { ...input, qty: -999999 }),
      ),
    ).rejects.toThrow("Stock insuficiente");
    expect(warehouseConsumer.getSnapshot()).toBe(after);
  });
  it("rejects unknown SKUs, fractional quantities and wrong movement signs", async () => {
    const input = {
      sku: "CJ-6040-DC",
      itemName: "Caja",
      warehouse: "MAD-01",
      type: "Recepción" as const,
      origin: "M-E1",
      destination: "03-12-C",
      qty: 1,
    };
    for (const patch of [{ sku: "missing" }, { qty: 0.5 }, { qty: -1 }]) {
      const before = warehouseConsumer.getSnapshot();
      await expect(
        warehouseConsumer.mutate((d) =>
          recordMovement(d, { ...input, ...patch }),
        ),
      ).rejects.toThrow();
      expect(warehouseConsumer.getSnapshot()).toBe(before);
    }
  });
  it("keeps lot reservations and inventory coherent and withdraws only once", () => {
    const state = structuredClone(warehouseConsumer.getSnapshot());
    const lot = state.lots.find((l) => l.lot === "LT-2609-D4")!;
    const item = state.items.find(
      (i) => i.sku === lot.sku && i.warehouse === lot.warehouse,
    )!;
    const total = item.disp + item.res;
    assignLot(state, lot.lot);
    expect(lot.reserved).toBe(lot.qty);
    expect(item.disp + item.res).toBe(total);
    blockOrWithdrawLot(state, lot.lot);
    expect(item.st).toBe("blocked");
    expect(lot.reserved).toBe(0);
    const withdrawn = lot.qty;
    blockOrWithdrawLot(state, lot.lot);
    expect(item.disp + item.res).toBe(total - withdrawn);
    expect(item.st).toBe("low");
    expect(state.movements[0].qty).toBe(-withdrawn);
    expect(() => blockOrWithdrawLot(state, lot.lot)).toThrow(
      "ya ha sido retirado",
    );
  });
  it("prevents movements into blocked destination locations", () => {
    const state = structuredClone(warehouseConsumer.getSnapshot());
    state.blockedLocations.push("MAD-01:PK-09-01");
    expect(() =>
      recordMovement(state, {
        sku: "CJ-6040-DC",
        itemName: "Caja",
        warehouse: "MAD-01",
        type: "Recepción",
        origin: "M-E1",
        destination: "PK-09-01",
        qty: 10,
      }),
    ).toThrow("ubicación de destino está bloqueada");
  });
  it("does not publish a transaction when persistence fails", async () => {
    const before = warehouseConsumer.getSnapshot();
    vi.stubGlobal("localStorage", {
      setItem() {
        throw Error("Quota exceeded");
      },
    });
    try {
      await expect(
        warehouseConsumer.mutate((d) => {
          d.settings.name = "Should not persist";
        }),
      ).rejects.toThrow("Quota exceeded");
      expect(warehouseConsumer.getSnapshot()).toBe(before);
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it("normalizes accents and calculates expiration against the actual date", () => {
    expect(normalizeSearch("Cartón TÉRMICA")).toBe("carton termica");
    expect(lotDaysLeft("05 oct 2026", new Date(2026, 9, 30))).toBe(-25);
  });
  it("seeds coherent lots, open shipments, transfers with lines and per-warehouse item status", async () => {
    const snap = warehouseConsumer.getSnapshot();
    const expiredLots = snap.lots.filter((l) => l.daysLeft < 0);
    expect(expiredLots).toHaveLength(1);
    expect(expiredLots[0].lot).toBe("LT-2602-X9");
    expect(
      snap.items.find((i) => i.sku === "FJ-PP-16" && i.warehouse === "MAD-01")
        ?.st,
    ).toBe("blocked");
    expect(
      snap.items.find((i) => i.sku === "FJ-PP-16" && i.warehouse === "BCN-02")
        ?.st,
    ).not.toBe("blocked");
    for (const tr of snap.transfersList) {
      expect((tr.lines ?? []).length).toBeGreaterThan(0);
    }
    const openShipments = snap.shipments.filter(
      (s) => s.status !== "Expedido",
    );
    expect(openShipments.length).toBeGreaterThanOrEqual(4);
    for (const sh of openShipments) {
      const lines = snap.shipmentLines[sh.code] ?? [];
      expect(lines.length).toBeGreaterThan(0);
      for (const l of lines) {
        const item = snap.items.find(
          (i) => i.sku === l.sku && i.warehouse === sh.warehouse,
        );
        expect(item).toBeDefined();
        expect(item!.disp).toBeGreaterThanOrEqual(l.qty);
      }
    }
  });
  it("exposes operational settings and defaultFloorConfig on the consumer state", () => {
    const snap = warehouseConsumer.getSnapshot();
    expect(snap.settings.occupancyWarningPct).toBe(85);
    expect(snap.settings.occupancyCriticalPct).toBe(95);
    expect(snap.settings.urgentExpiryDays).toBe(7);
    expect(snap.settings.warningExpiryDays).toBe(30);
    expect(snap.settings.mapLegendRanges.occupancy.map((r) => r.label)).toEqual(["Sin existencias", "Con existencias", "Bloqueada"]);
    expect(snap.settings.mapLegendRanges.abc).toHaveLength(3);
    expect(snap.settings.mapLegendRanges.alerts.every((r) => r.token.startsWith("var(--"))).toBe(true);
    expect(snap.defaultFloorConfig).toBeDefined();
    expect(snap.defaultFloorConfig.aislesCount).toBeGreaterThan(0);
  });
  it("preserves operational thresholds when saving general settings", async () => {
    const { settings: originalSettings, legalProfile } = warehouseConsumer.getSnapshot();
    await warehouseConsumer.saveGeneralSettings({
      organizationId: legalProfile.organizationId,
      expectedVersion: legalProfile.version,
      settings: {
        name: "Nuevo Nombre Operativo",
        fiscalAddress: originalSettings.fiscalAddress,
        billingEmail: originalSettings.billingEmail,
        billingContactName: originalSettings.billingContactName,
        privacyContactEmail: originalSettings.privacyContactEmail,
        cutoff: "15:00",
        picking: "FEFO",
      },
    });
    const updated = warehouseConsumer.getSnapshot().settings;
    expect(updated.name).toBe("Nuevo Nombre Operativo");
    expect(updated.cutoff).toBe("15:00");
    expect(updated.occupancyWarningPct).toBe(originalSettings.occupancyWarningPct);
    expect(updated.occupancyCriticalPct).toBe(originalSettings.occupancyCriticalPct);
    expect(updated.urgentExpiryDays).toBe(originalSettings.urgentExpiryDays);
    expect(updated.warningExpiryDays).toBe(originalSettings.warningExpiryDays);
    expect(updated.mapLegendRanges).toEqual(originalSettings.mapLegendRanges);
  });
  it("evaluates lot expiry dynamically according to custom settings thresholds", async () => {
    const state = structuredClone(warehouseConsumer.getSnapshot());
    state.settings.urgentExpiryDays = 3;
    state.settings.warningExpiryDays = 15;
    const testLot = state.lots[0];
    testLot.status = "ok";
    testLot.expiryDate = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString();
    refreshExpiry(state);
    // With 5 days left, under 3/15 policy it should be 'warning' (<= 15 but > 3)
    expect(testLot.status).toBe("warning");
  });
});

describe("createOrImportItems con entradas no objeto", () => {
  it("rechaza null con un mensaje en español", async () => {
    await expect(warehouseConsumer.createOrImportItems([null as never])).rejects.toThrow("Cada artículo debe ser un objeto.");
  });
});

describe("segundo conteo", () => {
  it("solo se pide para recuentos pendientes de aprobar", async () => {
    const aprobado = warehouseConsumer
      .getSnapshot()
      .cycleCounts.find((c) => c.status === "Aprobado")!;
    await expect(warehouseConsumer.requestRecount(aprobado.code)).rejects.toThrow(
      "pendiente de aprobar",
    );
  });
});

describe("recepciones y olas de picking", () => {
  it("no confirma una recepción sin unidades recibidas ni lanza una ola vacía", async () => {
    const programada = warehouseConsumer
      .getSnapshot()
      .receipts.find((r) => r.status === "Programada")!;
    await expect(warehouseConsumer.confirmReceipt(programada.code)).rejects.toThrow(
      "No hay unidades recibidas.",
    );
    await expect(warehouseConsumer.launchPickingWave("NO-EXISTE")).rejects.toThrow(
      "No hay expediciones pendientes",
    );
  });
});

describe("invitePerson", () => {
  it("rechaza invitar cuando se alcanza el máximo de personas del plan", async () => {
    const original = structuredClone(warehouseConsumer.getSnapshot().people);
    const { maxPeople } = warehouseConsumer.getSnapshot().planSummary;
    await warehouseConsumer.mutate((d) => {
      d.people = Array.from({ length: maxPeople }, (_, i) => ({ ...original[0], name: `p${i}` }));
    });
    try {
      await expect(warehouseConsumer.invitePerson("nueva@x.es", "Operario")).rejects.toThrow("máximo de personas");
    } finally {
      await warehouseConsumer.mutate((d) => {
        d.people = original;
      });
    }
  });
});
