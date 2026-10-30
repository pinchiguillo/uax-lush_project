import type { ReactElement } from "react";
import { Dashboard } from "../pages/Dashboard";
import { Inventory } from "../pages/Inventory";
import { Movements } from "../pages/Movements";
import { Lots } from "../pages/Lots";
import { WarehouseMap } from "../pages/Map";
import { Receipts } from "../pages/Receipts";
import { Shipments } from "../pages/Shipments";
import { Transfer } from "../pages/Transfer";
import { Counts } from "../pages/Counts";
import { Reports } from "../pages/Reports";
import { Permissions } from "../pages/Permissions";

export const authPaths = [
  "/login",
  "/register",
  "/forgot-password",
  "/forgot-password/sent",
  "/verify-email",
  "/mfa",
  "/reset-password",
  "/expired-link",
];

export const appRoutes: { path: string; element: ReactElement }[] = [
  { path: "/", element: <Dashboard /> },
  { path: "/inventory", element: <Inventory /> },
  { path: "/movements", element: <Movements /> },
  { path: "/lots", element: <Lots /> },
  { path: "/map", element: <WarehouseMap /> },
  { path: "/receipts", element: <Receipts /> },
  { path: "/shipments", element: <Shipments /> },
  { path: "/transfers", element: <Transfer /> },
  { path: "/transfers/new", element: <Transfer /> },
  { path: "/counts", element: <Counts /> },
  { path: "/reports", element: <Reports /> },
  { path: "/settings/people", element: <Permissions /> },
];
