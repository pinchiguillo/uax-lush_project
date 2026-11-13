import { Suspense, type ReactElement } from "react";
import {
  CountsPage,
  DashboardPage,
  InventoryPage,
  LotsPage,
  MovementsPage,
  PermissionsPage,
  OrganizationChooserPage,
  ReceiptsPage,
  ReportsPage,
  ShipmentsPage,
  TransferPage,
  WarehouseMapPage,
} from "./lazyPages";

function withSuspense(element: ReactElement): ReactElement {
  return (
    <Suspense
      fallback={
        <div className="panel p-6 muted text-sm" role="status">
          Cargando vista…
        </div>
      }
    >
      {element}
    </Suspense>
  );
}

export const appRoutes: { path: string; element: ReactElement }[] = [
  { path: "/", element: withSuspense(<DashboardPage />) },
  { path: "/inventory", element: withSuspense(<InventoryPage />) },
  { path: "/movements", element: withSuspense(<MovementsPage />) },
  { path: "/lots", element: withSuspense(<LotsPage />) },
  { path: "/map", element: withSuspense(<WarehouseMapPage />) },
  { path: "/receipts", element: withSuspense(<ReceiptsPage />) },
  { path: "/shipments", element: withSuspense(<ShipmentsPage />) },
  { path: "/transfers", element: withSuspense(<TransferPage />) },
  { path: "/transfers/new", element: withSuspense(<TransferPage />) },
  { path: "/counts", element: withSuspense(<CountsPage />) },
  { path: "/reports", element: withSuspense(<ReportsPage />) },
  { path: "/settings/people", element: withSuspense(<PermissionsPage />) },
  { path: "/organizations", element: withSuspense(<OrganizationChooserPage />) },
  { path: "/login", element: withSuspense(<OrganizationChooserPage />) },
];
