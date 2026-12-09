# SARVYA project map

The uploaded folder is named **Survya**; the interface calls the product **SARVYA**. This is not just a bulk sender. It combines customer conversations, lead management, automation, and industry operations in a workspace-based app.

## Main workspace screens

| Module | What it does / main actions | Original frontend entry |
| --- | --- | --- |
| Overview | Messaging totals, enquiry pipeline, recent campaigns; change campaign date range and open operational modules. | DashboardPage |
| Inbox | Search/filter threads, review history, reply or attach media, inspect customer and transaction context, and configure alerts. | InboxPage |
| CRM & leads | Manage contacts and enquiries, move pipeline stages, check availability, prepare quotations and follow up. | EnquiriesPage |
| Campaigns | Create a campaign, import and validate a contact sheet, choose an approved template, map placeholders, preview, schedule and track. | BroadcastPage |
| Chat links | Create and manage links or QR codes that open customer chat/landing pages. | ChatLinksPage |
| Flow Builder | Build a node-based conversation, configure triggers and responses, validate, simulate and manage publishing. | FlowBuilderPage |
| Automation Studio | Configure automation templates/workflows, business settings and trigger logic. Existing aliases share the same studio. | features/automation/AutomationStudio |
| AI Assistant | Configure prompts, knowledge, suggested replies and safety settings. | AiAssistantPage |
| Reports | Review messaging and campaign results, report filters, history, and export. | ReportsPage |
| Domain workspace | Open the tools and configuration enabled for the business’s industry. | DomainWorkspacePage |
| Masters | Manage reusable business records and lookup tables. | MastersHubPage |
| Catalog & menu | Manage listings, menus, offerings, pricing, add-ons and availability. | CatalogInventoryPage |
| Orders & bookings | Look up transactions, track booking/order status and review fulfilment. | BookingsOrdersPage |
| Hospitality | Manage property and room inventory, availability and rates on a calendar. | InventoryCalendarPage |
| Experience Studio | Build branded customer experiences: templates, screens, forms, analytics and a mobile preview. | InAppStudioPage |
| Integrations | Manage WhatsApp sender lines, Meta setup, webhook and supported external connections. | SarvyaConnectPage |
| Account & settings | Change profile/password and use role-dependent workspace and team controls. | SettingsPage |
| System Admin | Platform user/team or system-level configuration, compliance views, recycle bin and job monitoring. | SystemAdminPanel |
| Payouts | Review platform-level payment reconciliation and settlement records. | PayoutsPage |

## E-commerce / ERP

| Screen | Main actions |
| --- | --- |
| Store overview | See sales, margins, stock alerts and messaging attribution. |
| Products & SKUs | Maintain products, variants, HSN/GST, cost and CSV tools. |
| Stock & warehouses | Track balances, reservations, adjustments, transfers and movement history. |
| Suppliers & purchasing | Manage suppliers, purchase orders, goods received and payables. |
| Orders & shipments | Process orders, track shipments and COD/payment, review invoices. |
| Returns & refunds | Inspect returns, decide stock disposition and record refunds/credit notes. |
| Coupons & promos | Configure discount or free-shipping coupons and limits. |
| GST, invoices & P&L | Review and record financial transactions, expenses and tax entries. |
| Store settings | Configure tax, shipping, COD and stock deduction policies. |

The e-commerce views live in `src/pages/ecom`. Returns, promotions, finance and store settings share `EcomOperationsSuitePage.jsx`.

## Customer-facing and setup surfaces

- Landing, login and registration are separate from the workspace, with account setup and domain selection.
- `/c/:slug` and `/chat/:slug` open public chat entry screens. `/x/:slug` opens published in-app experiences. The app also has a special shareable flow-preview route.
- Customer experiences can render menus or catalogs, product/service details, dynamic forms, checkout, chat and calls, depending on the configured flow.
- Client navigation and route guards distinguish standard workspace users, workspace admins and platform admins. The server remains responsible for actual authorisation.

## Backend layout

The source uses a modular Express backend with MySQL, not the SQLite architecture described in portions of the older root README. `server.js` mounts the APIs; `src/bootstrap.js` wires module setup; `worker.js` is the separate worker entry. The frontend uses REST calls and live event streams. Webhooks handle incoming WhatsApp messages and delivery updates.

| Backend module | Responsibility |
| --- | --- |
| `auth-tenants` | Accounts, tenants, roles, team settings, billing, reports and administration. |
| `whatsapp` | Meta line setup, contacts import, templates, campaigns, chat links and webhooks. |
| `crm-inbox` | Customer conversation and lead/quote services, with AI assistant integration. |
| `workflows` | Flow definitions, triggers, execution, approvals and previews. |
| `studio` | Catalog, published experiences, commerce and order/fulfilment APIs. |
| `hospitality` | Properties, room availability, pricing and booking operations. |
| `ecommerce` | Products, warehouse/inventory, purchasing, orders, returns and finance. |
| `shared` | Database adapter, security middleware, queue/event infrastructure and common helpers. |

This is a source-based capability map. A listed feature can still require a specific role, plan, configuration, or third-party integration. It is not a claim that every branch was exercised live.
