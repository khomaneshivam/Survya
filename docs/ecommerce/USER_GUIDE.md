# Survya E-Commerce Store & Business Management System — User Guide

## 1. Enabling E-Commerce Store (`RETAIL_ECOM`)
- Workspace owners can select **Retail & D2C E-Commerce** (`RETAIL_ECOM`) in **Domain Workspace (`#domain_hub`)** or during registration.
- Workspaces on multi-domain plans (`GROWTH`, `ENTERPRISE`) or Platform Super-Admins can run **Hospitality & Stays** and **E-Commerce Store & ERP** side by side with completely isolated data.
- On **Store Overview (`#ecom_dashboard`)**, click **Seed Demo Store Suite** to provision a full sample D2C brand (*Verdant Living Co.*) with multi-warehouse stock, variants, promo codes (`WELCOME10`, `FREESHIP`), a supplier, a published `/x/<slug>` storefront, and 5 WhatsApp automation workflow templates.

## 2. Store ERP Console Modules
1. **Store Overview (`#ecom_dashboard`)**: Real-time Gross Revenue, COGS, Gross Margin %, Operating Expenses, Net Profit, Low-Stock SKU alerts, Top SKUs, and WhatsApp Attribution Funnel.
2. **Products & SKUs (`#ecom_catalog`)**: Create products with brand, HSN/SAC, GST%, weight, MOQ, and add attribute-matrix SKU variants (`Size`, `Color`, etc.). Includes RFC-4180 CSV bulk import and formula-safe CSV export.
3. **Stock & Warehouses (`#ecom_inventory`)**: Manage warehouses & bins, view on-hand/reserved/available/incoming stock, record manual adjustments or damage write-offs, perform atomic inter-warehouse transfers, and inspect the immutable stock ledger with Moving-Average Cost (MAC).
4. **Suppliers & PO (`#ecom_procurement`)**: Onboard vendors (GSTIN, encrypted bank details), issue Purchase Orders, receive partial/full Goods Receipts (GRN) with freight capitalization into MAC, record vendor invoices, supplier payments, and purchase returns (debit notes).
5. **Orders & Shipments (`#ecom_orders`)**: Create manual POS/phone orders or manage WhatsApp/Storefront orders through `PENDING_PAYMENT` / `COD_PENDING` -> `CONFIRMED` -> `PACKED` -> `PARTIALLY_SHIPPED` / `SHIPPED` -> `DELIVERED`, capture offline/COD payments, generate AWB shipments, and print sequential GST Tax Invoices.
6. **Returns, Coupons, GST & Settings (`#ecom_returns`, `#ecom_promotions`, `#ecom_finance`, `#ecom_settings`)**: Handle RMA inspection (`RESTOCK` vs `DAMAGED`) + Credit Notes + Refunds, manage coupons (`PERCENTAGE`, `FIXED_AMOUNT`, `FREE_SHIPPING`), log operating expenses, view GSTR-1 Output Tax vs Purchase/Expense ITC, and configure COD, shipping slabs, and stock deduction stage.

## 3. Customer Mobile Storefront (`/x/:slug`)
Customers arriving from WhatsApp links can browse products, pick live variants & check stock, apply coupon codes, enter shipping address or select store pickup, choose Online (UPI/Razorpay) or Cash on Delivery, track shipments, and download HTML Tax Invoices.
