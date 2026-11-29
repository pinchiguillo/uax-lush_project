import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const me = (memberships: { id: string; name: string; logo?: string; role?: string }[], extra = {}) => ({
  uuid: "u1", username: "l", email: "l@x.es", first_name: "Lucía", last_name: "Martín", last_organization: null,
  memberships: memberships.map((m) => ({
    uuid: `m-${m.id}`, role: m.role ?? "ADMINISTRATOR", organization: { uuid: m.id, name: m.name, logo_url: m.logo ?? null }, warehouses: [],
  })),
  pending_invitations: [],
  ...extra,
});

const store = new Map<string, string>();
const request = vi.fn();
const upload = vi.fn();
const setActiveOrg = vi.fn();

async function fresh() {
  vi.resetModules();
  vi.doMock("./http", () => ({ api: { request, upload }, setActiveOrg }));
  return (await import("./sessions")).sessionConsumer;
}

beforeEach(() => {
  store.clear();
  request.mockReset();
  upload.mockReset();
  setActiveOrg.mockReset();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("sessionConsumer", () => {
  it("load lee /api/me y publica organizaciones, permisos y organización activa", async () => {
    const s = await fresh();
    request.mockResolvedValue(me([{ id: "o1", name: "Norvia" }, { id: "o2", name: "Ariza" }], { last_organization: "o2" }));
    await s.load();
    expect(request).toHaveBeenCalledWith("GET", "/api/me");
    const snap = s.getSnapshot();
    expect(snap.organizations.map((o) => o.id)).toEqual(["o1", "o2"]);
    expect(snap.organizationPermissions.o1.manageGeneralSettings).toBe(true);
    expect(snap.activeOrgId).toBe("o2");
    expect(snap.loaded).toBe(true);
    expect(setActiveOrg).toHaveBeenLastCalledWith("o2");
  });

  it("selectOrganization llama a enter, recarga /me y la marca y el rol siguen a la nueva organización", async () => {
    const s = await fresh();
    const orgs = [{ id: "o1", name: "Norvia", logo: "a.png", role: "ADMINISTRATOR" }, { id: "o2", name: "Ariza", logo: "b.png", role: "VIEWER" }];
    request.mockResolvedValueOnce(me(orgs));
    await s.load();
    expect(s.getSnapshot().brand.logo).toBe("a.png");
    const roleA = s.getSnapshot().user.role;
    const before = s.epoch;
    const listener = vi.fn();
    s.subscribe(listener);
    request.mockResolvedValueOnce(undefined).mockResolvedValueOnce(me(orgs));
    await s.selectOrganization("o2");
    expect(request).toHaveBeenCalledWith("POST", "/api/organizations/o2/enter");
    expect(request).toHaveBeenLastCalledWith("GET", "/api/me");
    expect(s.getSnapshot().activeOrgId).toBe("o2");
    expect(s.getSnapshot().brand.logo).toBe("b.png");
    expect(s.getSnapshot().user.role).not.toBe(roleA);
    expect(store.get("estiba-active-org")).toBe("o2");
    expect(s.epoch).toBe(before + 1);
    expect(listener).toHaveBeenCalled();
  });

  it("la primera carga entra en la organización restaurada una sola vez, y un fallo no la impide", async () => {
    const s = await fresh();
    store.set("estiba-active-org", "o2");
    request.mockImplementation(async (method: string) => {
      if (method === "POST") throw Error("caído");
      return me([{ id: "o1", name: "Norvia" }, { id: "o2", name: "Ariza" }]);
    });
    await s.load();
    expect(s.getSnapshot().activeOrgId).toBe("o2");
    await s.load();
    expect(request.mock.calls.filter(([method]) => method === "POST")).toEqual([["POST", "/api/organizations/o2/enter"]]);
  });

  it("sin membresías queda cargada y sin organización activa", async () => {
    const s = await fresh();
    request.mockResolvedValue(me([], { pending_invitations: [{ uuid: "i1", organization: { uuid: "o9", name: "Lumen", logo_url: null }, role: "VIEWER" }] }));
    await s.load();
    const snap = s.getSnapshot();
    expect(snap.loaded).toBe(true);
    expect(snap.organizations).toEqual([]);
    expect(snap.activeOrgId).toBe("");
    expect(snap.invitations).toHaveLength(1);
  });

  it("createOrganization crea, recarga y entra en la nueva", async () => {
    const s = await fresh();
    request.mockResolvedValueOnce(me([]));
    await s.load();
    request
      .mockResolvedValueOnce({ uuid: "o5", name: "Nueva", logo_url: null })
      .mockResolvedValueOnce(me([{ id: "o5", name: "Nueva" }]))
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(me([{ id: "o5", name: "Nueva" }]));
    await s.createOrganization("Nueva");
    expect(request).toHaveBeenCalledWith("POST", "/api/organizations", { name: "Nueva" });
    expect(request).toHaveBeenCalledWith("POST", "/api/organizations/o5/enter");
    expect(s.getSnapshot().activeOrgId).toBe("o5");
  });

  it("acepta y rechaza invitaciones y recarga", async () => {
    const s = await fresh();
    request.mockResolvedValue(me([]));
    await s.acceptInvitation("i1");
    expect(request).toHaveBeenCalledWith("POST", "/api/my-invitations/i1/accept");
    await s.rejectInvitation("i2");
    expect(request).toHaveBeenCalledWith("POST", "/api/my-invitations/i2/reject");
    expect(request).toHaveBeenCalledWith("GET", "/api/me");
  });

  it("sube y quita el logo de la organización activa", async () => {
    const s = await fresh();
    request.mockResolvedValue(me([{ id: "o1", name: "Norvia" }]));
    await s.load();
    const file = new Blob(["x"]);
    await s.uploadLogo(file);
    expect(upload).toHaveBeenCalledWith("/api/organizations/o1/logo", file);
    await s.removeLogo();
    expect(request).toHaveBeenCalledWith("DELETE", "/api/organizations/o1/logo");
  });

  it("descarta una respuesta de /me con un epoch viejo", async () => {
    const s = await fresh();
    request.mockResolvedValueOnce(me([{ id: "o1", name: "Norvia" }, { id: "o2", name: "Ariza" }]));
    await s.load();
    let resolveLate!: (v: unknown) => void;
    request.mockReturnValueOnce(new Promise((r) => (resolveLate = r)));
    const late = s.load();
    request.mockResolvedValueOnce(undefined).mockResolvedValueOnce(me([{ id: "o1", name: "Norvia" }, { id: "o2", name: "Ariza" }]));
    await s.selectOrganization("o2");
    resolveLate(me([{ id: "o1", name: "Viejo" }]));
    await late;
    expect(s.getSnapshot().organizations[0].name).toBe("Norvia");
    expect(s.getSnapshot().activeOrgId).toBe("o2");
  });

  it("logout borra la elección guardada y la sesión antigua", async () => {
    const s = await fresh();
    store.set("estiba-active-org", "o1");
    store.set("estiba-session-v1", "{}");
    const assign = vi.fn();
    vi.stubGlobal("location", { assign, origin: "http://localhost:5190" });
    s.logout();
    expect(store.size).toBe(0);
    expect(assign).toHaveBeenCalledWith(expect.stringContaining("/logout?return_to="));
  });
});
