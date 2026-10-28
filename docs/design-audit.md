# Estiba design audit

Source inspection completed 2026-10-28. This document covers task 1: screen inventory, navigation, reusable components, visual tokens, and inferred API requirements. No application implementation is included.

## Sources and inspection limits

- Main application: `/Users/pabloalcoleasesse/Downloads/Estiba · Pantallas de la app.html` — 17 artboards: 15 screen/state examples and 2 component examples.
- Backoffice: `/Users/pabloalcoleasesse/Downloads/Estiba · Pantallas de la app (1).html` — 10 artboards: 8 screen/state examples and 2 component examples.
- Inspected the decoded nested HTML templates, CSS, prototype state logic, navigation targets, and embedded asset manifests. Repeated nested headers/sidebar instances are not additional screens.
- This is a source-level audit, not a rendered screenshot comparison. Visual browser verification remains part of implementation QA.
- The exports use `DCLogic`, `text/x-dc`, bindings, and iframe composition. Port the authored layouts and behavior to React; do not ship the export viewer/runtime as the application.
- Spanish is the reference UI language. Example organizations, people, counts, dates, stock, and billing figures are fixtures, not live business data.
- Routes below are proposed application URLs, not existing backend endpoints or literal export links. Each frontend has its own route namespace.

## Main application inventory

Use `/org/:orgId` as the organization scope and `/org/:orgId/warehouses/:warehouseId` as the warehouse scope. This makes direct links and scope changes explicit.

| Reference artboard | Proposed route | Content and behavior to preserve |
| --- | --- | --- |
| Panel · Todos los almacenes | `/org/:orgId/dashboard` | Four KPIs, five attention items, activity feed, warehouse comparison with occupancy and shipment stages; export and drill-down actions. |
| Inventario · MAD-01 con detalle de artículo | `/org/:orgId/warehouses/:warehouseId/inventory?item=:itemId` | Search/filter controls, stock-status tabs, selectable rows, pagination, article detail pane, stock/reserved/total values, other warehouses, locations and recent movements. Actions include adjustment, transfer, purchase order and relocation. |
| Mapa y distribución · MAD-01 | `/org/:orgId/warehouses/:warehouseId/map?location=:locationId` | Floor plan, zones, docks, aisles and rack elevation; occupancy/ABC/alert modes, location lookup, zoom controls, location details, blocked state, zone occupancy. Print labels, edit layout, relocate and history actions. |
| Nuevo traspaso · BCN-02 → MAD-01 | `/org/:orgId/transfers/new?step=items` | Four-step indicator; supplied screen is the articles step. Quantity editing, remove line, stock validation, destination placement, source minimum warning, destination impact, pallet/weight/unit totals, draft and continue actions. |
| Elegir organización | `/organizations` | Membership cards and warehouse badges, pending invitation acceptance/rejection, last-used organization preference, create organization and sign out. |
| Usuarios y permisos por almacén | `/org/:orgId/settings/people` | Organization settings tabs; people/warehouse role matrix, role and warehouse filters, invitation action, pending state and role explanations. |
| Acceso · Entrar | `/login` | Email/password, visibility toggle, remember session, recovery link, Google/Microsoft entry points. |
| Acceso · Entrar · datos incorrectos | `/login` error state | Same layout with invalid-credentials feedback; not a second page route. |
| Acceso · Crear cuenta | `/register` | Company/invited-user choice, name/email/password, validation, required terms acceptance, optional marketing consent, OAuth entry points. |
| Acceso · Confirmar correo | `/verify-email` | Sent-to address, resend feedback, change email, next-step explanation. |
| Acceso · Verificación en dos pasos | `/mfa` | Six-digit authenticator code, trusted-device option, recovery-code link. |
| Acceso · Recuperar contraseña | `/forgot-password` | Email form and send action. |
| Acceso · Enlace enviado | `/forgot-password/sent` | Enumeration-safe message, resend feedback, change email and login links. Expiration copy remains unspecified in source. |
| Acceso · Nueva contraseña | `/reset-password` | Password requirements, visibility toggles, matching confirmation, session-revocation explanation. Token supplied through recovery link. |
| Acceso · Enlace caducado | `/reset-password` invalid-token state | Expired/already-used feedback and request-new-link action. |

Component artboards: **Barra de contexto** (organization and warehouse selectors, search shortcut, profile) and **Menú lateral** (grouped navigation and counters).

### Main navigation and flows

- Login → MFA when required → organization chooser → organization dashboard. The prototype links login directly to MFA; production must branch on the authentication response.
- Register → confirm email → create organization or accept invitation. Organization creation and onboarding screens are not supplied.
- Forgot password → sent confirmation → reset password or invalid-link state → authenticated entry according to backend policy.
- Dashboard → warehouse inventory → article detail → warehouse map or transfer creation. Preserve selected organization, warehouse and article when moving between screens.
- Transfer flow labels are origin/destination → articles → transport → review. Only articles has a full supplied design; the displayed origin/destination summary does not constitute the other step designs.
- Sidebar groups: Panel; Stock (Inventario, Movimientos, Lotes y caducidad, Mapa del almacén); Operaciones (Recepciones, Expediciones, Traspasos, Recuentos); Informes; Configuración.
- Movements, lots, receipts, shipments, transfer listing, counts and reports have navigation labels but no dedicated supplied screens. Several prototype links return to the dashboard instead of a real destination.
- Settings shows General, Almacenes, Usuarios y permisos, Integraciones and Facturación. Only the people/permissions view is fully designed.
- Organization selector supports multiple memberships. Warehouse selector includes a consolidated view and warehouses with restricted access. Displayed shortcuts include Ctrl K, Ctrl Shift O and Ctrl Shift A.

## Backoffice inventory

| Reference artboard | Proposed route | Content and behavior to preserve |
| --- | --- | --- |
| Inicio | `/` | Active/trial/failed-payment/near-limit KPIs; attention queue, trial onboarding progress and staff activity. |
| Organizaciones | `/organizations` | Search, status tabs, plan/account-manager/province/near-limit filters, usage columns, activity, export and create action. |
| Ficha de Norvia Distribución | `/organizations/:orgId` | Summary, warehouse list, usage limits, company/contact/billing data, internal notes, activity and support entry. Tab labels for warehouses, people, billing, activity and notes. |
| Entrar como soporte | `/organizations/:orgId/support/new` | Dialog over organization detail; target person, pinned note, required reason, 15/30/60-minute duration, default read-only mode and elevated-access request. |
| Sesión de soporte en Norvia · solo lectura | Main app under an authorized support session | Main application shell with persistent actor/context banner, remaining time, read-only indication and end-session action. Return to the original backoffice organization detail. |
| Personas y verificación en dos pasos | `/people?person=:personId` | Name/email search with highlighting and no-results state; person drawer, memberships/warehouse permissions, session/MFA details; reason-required MFA reset dialog and success state. |
| Facturas y cobros fallidos | `/billing` | Payment KPIs, failed/pending/paid/all tabs, invoice table, retry attempts and next attempt, failure reason, retry action and toast, organization link, export. |
| Auditoría | `/audit` | Date presets, staff/organization/action filters, chronological events with reason/ticket/mode and load more; export. |

Component artboards: **Barra superior del backoffice** and **Menú lateral del backoffice**.

### Backoffice navigation and rules

- Sidebar: Inicio; Clientes → Organizaciones, Personas; Cobros → Facturas y cobros; Control → Auditoría, Equipo de Estiba, Ajustes de la plataforma.
- Staff team and platform settings have no dedicated supplied screens. Organization detail tabs beyond the summary are not separate fully designed views.
- Home attention item → billing or organization detail → support setup → main application support session → return to organization detail.
- Staff support must retain the real staff actor and the viewed user separately. Read-only restrictions, expiry and elevated authorization must be enforced by Django, not only disabled buttons.
- MFA reset requires a reason, closes active sessions and appears in both staff audit and organization activity, as described in the design.
- Audit records are described as uneditable and undeletable.
- Billing copy shows retries at 7, 14 and 21 days with four total attempts. Treat this as a reference policy requiring backend implementation, not an existing payment integration.

## Shared templates and components

Centralized templates mean shared React layouts and Tailwind tokens/components consumed by both frontends. Django remains the API service.

| Family | Shared pieces |
| --- | --- |
| Layouts | AppShell, BackofficeShell, AuthLayout, organization chooser layout, page heading/actions, master-detail layout, modal/drawer frame. |
| Navigation | Sidebar groups/items/counters, context selectors, profile menu, breadcrumbs, tabs, segmented control, step indicator. |
| Forms | Field labels/help/errors, input/search/password/OTP, select, checkbox, textarea, quantity stepper, submit/pending state. |
| Data | Table, selected row, pagination, filters, person avatar, warehouse badge, status pill, KPI, activity list, empty state. |
| Operational visuals | Capacity bar, shipment-stage bar, onboarding progress, warehouse floor/rack visualization, legends. |
| Feedback | Attention item, inline alert, confirmation dialog, toast, loading/error state, support-session banner. |

Keep warehouse map geometry and permissions-matrix behavior in their feature modules. Share primitive visual components without forcing all feature logic into the UI package.

## Extracted visual system

The exports explicitly identify their CSS as a compiled copy of the Estiba design system's `tokens.json`. Extracted values are recorded in `design-tokens.reference.json`; these are reference data, not a configured Tailwind theme.

| Token family | Reference values |
| --- | --- |
| Backgrounds | App `#f4f6f8`; surface `#ffffff`; subtle `#f9fafb`; muted `#edeff2`; pressed `#e4e6ea`. |
| Text/borders | Ink `#171a1d`; secondary `#4e5359`; tertiary `#646970`; line `#dee2e6`; control border `#888d93`. |
| Brand/actions | Primary `#2153d4`; hover `#1742b3`; pressed `#123590`; primary-soft `#eef4ff`; signal yellow `#fec92f`. |
| Status | Success `#00715a`; warning `#935a00`; danger `#be2a27`; transit `#7341b4`, each with soft background/border variants. |
| Operational colors | Occupancy scale, shipment stages, and eight warehouse identity colors are separately tokenized. Preserve their meaning across themes. |
| Fonts | Atkinson Hyperlegible Next for UI; Atkinson Hyperlegible Mono for codes. Font references include embedded WOFF2 assets and some external URLs. |
| Typography | Page title 22/28px, weight 700; section 17/24px, 700; card 15/20px, 600; KPI 30/36px, 700; body 14/20px; small 13/18px; caption 12/16px. |
| Spacing | 4, 8, 12, 16, 20, 24, 32, 40, 48px. |
| Radii | 3, 6, 8, 12, 16px and pill radius 999px. |
| Dimensions | Controls 32/36/44px; table rows 36/44px; top bar 56px; sidebar 240px; drawer token 440px. |
| Elevation | Raised, floating and overlay shadow tokens. |

Use the authored palette and typography, including Spanish copy and numeric formatting. Do not take the beige export-viewer background as the product theme.

### Replaceable icons and branding

- Wrap authored icon artwork behind a typed semantic `Icon` interface and a single registry/provider. Vendor imports or SVG path definitions belong in the adapter, not page components.
- Centralize the Estiba name, mark/wordmark, favicon, typography and brand color overrides in `BrandConfig` plus a `Logo` component. Preserve recognizable supplied branding during the initial implementation.
- Separate tenant identity (organization initials/name and warehouse colors) from product branding.
- Keep safety/status colors independent of brand accent overrides. Provide accessible names for icon-only controls and mark decorative artwork appropriately.

### Dark mode and responsive gaps

- No authored dark-theme palette was found in the decoded screen styles. Dark mode is a requested extension, not a reference variant to copy.
- Add light/dark/system preference, persistence and initialization before first paint. Map all surfaces, text, borders, states, overlays and operational visuals through semantic tokens.
- Source artboards are desktop width 1440px, except standalone sidebar examples at 240px. Responsive CSS exists, but separate mobile artboards are not supplied.
- At 1100px, dashboard split sections stack. At 1180px, some detail/map layouts collapse; inventory's detail pane is hidden.
- At 860px, source sidebars disappear. At 720px, some top-bar search/help/name content disappears. Auth spacing changes at 560px.
- Implementation must preserve navigation and detail access using mobile drawers/sheets rather than merely copying the hide rules. Keep map pan/zoom, tables and permission matrices usable on narrow screens.
- Validate focus order, keyboard operation, touch targets, non-color status cues, reduced motion and contrast in both themes.

## Data and API requirements inferred from the designs

The current Django project only exposes `/health` and `/version`; business endpoints do not yet exist. The following is a contract inventory for implementation, not a claim that these services are present.

| Domain | Data and operations required |
| --- | --- |
| Identity | Current user, login/logout, registration/consent, email verification/resend, recovery/reset, MFA/recovery codes, trusted devices, session revocation. OAuth providers require configuration. |
| Organizations | Memberships, organization details, account status, invitations, last-used preference, warehouse access and role assignments. |
| Warehouse dashboard | Occupancy, inventory value, shipping stages, low/out-of-stock counts, attention items, activity and updated timestamps. |
| Inventory | SKU/EAN/name/category, supplier, units, minimum/maximum, available/reserved/total stock, locations, lots, other-warehouse stock, filters/pagination and movement history. |
| Map | Zones, aisles/racks/levels/locations/docks, geometry, capacities, occupancy/weight, ABC classification, alerts, blocked reason/actor/time and location history. |
| Transfers | Source/destination, stock availability, lines/quantities/placements, pallet/weight estimates, minimum-stock effects, draft persistence, transport and workflow state. Validate stock again on the server. |
| Permissions | Organization role sets the maximum warehouse role; administration, responsible, operator, read-only and no-access states. Operators propose adjustments; responsible users approve. Enforce tenant isolation and capabilities server-side. |
| Staff organization management | Organization search/status/plan/account manager/province/limits, onboarding progress, contacts, notes, plan/status changes and exports. |
| Staff people | Global search, memberships, login status, MFA state, sessions and reasoned recovery/reset operations. |
| Billing | Plans/limits, invoices, amounts/tax/currency, payment methods, attempts/failure reasons/retry dates, retry operations and billing state transitions. Actual provider is unspecified. |
| Support | Staff actor, target user and organization, reason/ticket, mode/authorization, start/expiry/end, return destination and audit trail. |
| Audit | Immutable actor/action/organization/subject/time/reason/ticket/mode records, filtering, cursor pagination and export. |

Keep fixture data separate from API adapters. A prototype click or toast must not be presented as a completed backend operation. Use consistent pending, validation, empty and failure states across screens.

## Open design/product decisions

These do not block building shared UI foundations, but must be resolved before their respective workflows are complete:

1. Missing screens: operational sidebar destinations, later transfer steps, organization creation/onboarding, settings other than permissions, staff team/platform settings, detail tabs and various create/edit/import dialogs.
2. Placeholder destinations: `#URL_WEB`, `#URL_CONDICIONES`, `#URL_PRIVACIDAD`, `#URL_AUTH_GOOGLE`, `#URL_AUTH_MICROSOFT`, `#URL_CODIGO_RECUPERACION`.
3. Reset-link expiry is literally `[POR DEFINIR]`; choose the actual policy before replacing the copy. Trusted-device duration, MFA enrollment/recovery UI and support elevation approval UI are also unspecified.
4. Payment provider, delivery services for auth mail, export/import formats, printing behavior and transport integration are not defined by the reference.
5. The read-only support view is supplied; editable support mode needs additional authorization and behavior decisions.
6. Some prototype controls are illustrative or local-state-only, and some links lead to unrelated placeholder pages. Their final destination/behavior must be explicit.

## Implementation handoff

1. Build shared tokens, typography, icon/brand interfaces, theme provider, primitives and the three shells.
2. Port the supplied app screens with deterministic fixtures and real client navigation; implement missing mobile access patterns.
3. Port backoffice screens, reusing the main app shell for the support-session view.
4. Connect identity/context/permissions first, then business APIs. Define missing workflow screens using the same system and clearly track additions beyond the supplied designs.
5. Compare rendered desktop screens to the exports at their reference sizes; validate mobile access and both themes; test critical state transitions and server permissions.

Task 1 deliverables are this audit and the extracted token reference. Pixel-level browser comparison and implementation remain subsequent work.
