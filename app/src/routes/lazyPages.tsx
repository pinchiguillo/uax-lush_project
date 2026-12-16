import { lazy } from "react";

export const DashboardPage = lazy(() =>
  import("../pages/Dashboard").then((m) => ({ default: m.Dashboard })),
);
export const InventoryPage = lazy(() =>
  import("../pages/Inventory").then((m) => ({ default: m.Inventory })),
);
export const MovementsPage = lazy(() =>
  import("../pages/Movements").then((m) => ({ default: m.Movements })),
);
export const LotsPage = lazy(() =>
  import("../pages/Lots").then((m) => ({ default: m.Lots })),
);
export const WarehouseMapPage = lazy(() =>
  import("../pages/Map").then((m) => ({ default: m.WarehouseMap })),
);
export const ReceiptsPage = lazy(() =>
  import("../pages/Receipts").then((m) => ({ default: m.Receipts })),
);
export const ShipmentsPage = lazy(() =>
  import("../pages/Shipments").then((m) => ({ default: m.Shipments })),
);
export const TransferPage = lazy(() =>
  import("../pages/Transfer").then((m) => ({ default: m.Transfer })),
);
export const CountsPage = lazy(() =>
  import("../pages/Counts").then((m) => ({ default: m.Counts })),
);
export const ReportsPage = lazy(() =>
  import("../pages/Reports").then((m) => ({ default: m.Reports })),
);
export const PermissionsPage = lazy(() =>
  import("../pages/Permissions").then((m) => ({ default: m.Permissions })),
);
export const OrganizationChooserPage = lazy(() =>
  import("../pages/OrganizationChooser").then((m) => ({
    default: m.OrganizationChooser,
  })),
);
