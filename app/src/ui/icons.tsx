import { createContext, useContext } from "react";
import {
  LayoutDashboard,
  Package,
  ArrowLeftRight,
  Map,
  Truck,
  PackageCheck,
  ClipboardCheck,
  ChartNoAxesCombined,
  Settings,
  Search,
  ChevronDown,
  ChevronRight,
  ArrowRight,
  ArrowLeft,
  Plus,
  X,
  Menu,
  Sun,
  Moon,
  Monitor,
  Download,
  Printer,
  Upload,
  Bell,
  CircleHelp,
  LogOut,
  Users,
  Building2,
  Receipt,
  ShieldCheck,
  MoreHorizontal,
  AlertTriangle,
  CircleAlert,
  Check,
  Clock,
  Layers,
  Eye,
  EyeOff,
  Mail,
  LockKeyhole,
  Minus,
  ZoomIn,
  ZoomOut,
  PanelLeftClose,
  PanelLeftOpen,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
export const defaultIcons = {
  dashboard: LayoutDashboard,
  inventory: Package,
  movements: ArrowLeftRight,
  map: Map,
  shipments: Truck,
  receipts: PackageCheck,
  counts: ClipboardCheck,
  reports: ChartNoAxesCombined,
  settings: Settings,
  search: Search,
  down: ChevronDown,
  next: ChevronRight,
  arrow: ArrowRight,
  back: ArrowLeft,
  plus: Plus,
  close: X,
  menu: Menu,
  light: Sun,
  dark: Moon,
  system: Monitor,
  download: Download,
  print: Printer,
  upload: Upload,
  bell: Bell,
  help: CircleHelp,
  logout: LogOut,
  people: Users,
  organization: Building2,
  billing: Receipt,
  audit: ShieldCheck,
  more: MoreHorizontal,
  warning: AlertTriangle,
  danger: CircleAlert,
  check: Check,
  clock: Clock,
  lots: Layers,
  eye: Eye,
  eyeOff: EyeOff,
  mail: Mail,
  lock: LockKeyhole,
  minus: Minus,
  zoomIn: ZoomIn,
  zoomOut: ZoomOut,
  sidebarClose: PanelLeftClose,
  sidebarOpen: PanelLeftOpen,
};
export type IconName = keyof typeof defaultIcons;
export type IconRegistry = Record<IconName, LucideIcon>;
export const IconContext = createContext<IconRegistry>(defaultIcons);
export function Icon({
  name,
  size = 18,
  className,
}: {
  name: IconName;
  size?: number;
  className?: string;
}) {
  const Component = useContext(IconContext)[name];
  return (
    <Component
      size={size}
      strokeWidth={1.7}
      aria-hidden="true"
      className={className}
    />
  );
}
