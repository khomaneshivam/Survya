# 18 — Known Limitations & Explicit Non-Goals

1. **Client-Side JavaScript SPAs & CAPTCHA-Protected Websites:**
   - `SafeUrlResolver` fetches raw HTML over SSRF-hardened HTTPS without executing headless browser scripts or bypassing anti-bot/CAPTCHA gates. Pure React/Next/CSR websites with empty initial HTML or sites protected by Cloudflare/CAPTCHA report transparent `SPA_LOW_CONTENT` / `BLOCKED` notices rather than scraping illegally. Admins fall back to merchant Excel/CSV upload or Manual input.
2. **Domain Depth Boundaries:**
   - **Hospitality & E-Commerce & Restaurant:** Full multi-entity draft provisioning (`properties`, `room_types`, `hospitality_facilities/faqs/policies`, `ecom_stores`, `catalog_categories/items`, `ecom_product_variants`, `ecom_warehouses/suppliers`, `ecom_inventory_movements` idempotent opening stock, draft `/x/:slug` experiences and flows).
   - **Appointments / Services (`SALON_WELLNESS`, etc.):** Provisions business profile, service catalog items, and draft storefront cleanly, while workbook sheets for per-staff scheduling calendars (`EmployeesOrResources`) emit explicit honest unsupported-section blockers (`TC-076`) rather than fabricating fake calendars.
3. **Google Data Retention & Display Restrictions:**
   - By design (`sourcePolicyService.js`), Google Reviews, Ratings, Photos, and Editorial Summaries cannot be downloaded, permanently saved, fed into AI prompts, or displayed on public storefronts. Merchants must supply owned images and approved marketing copy via website crawl, spreadsheets, or direct uploads.
4. **Live Chrome DevTools Session During Local Windows Verification:**
   - In the final verification environment, Playwright was not installed and Chrome remote debugging (`DevToolsActivePort`) was unavailable on the host, so interactive point-and-click inspection via Chrome DevTools could not connect. UI builds (`vite build`), zero-warning static checks (`oxlint`), SPA rendering (`GET /` HTTP `200`), and API permission boundaries (`200` admin vs `403` customer owner on `/api/v1/admin/customers`) were directly verified against running local Express (`5000`) and Vite (`3000`) servers alongside all automated API E2E tests (`onboarding_07`).
5. **Channel & Payment Activation:**
   - Publishing an onboarding session activates the customer's storefront (`ACTIVE`) and workflows (`PUBLISHED`), **but intentionally leaves live WhatsApp Business token dispatch and payment gateway live keys unconfigured** until the customer/admin completes Meta Embedded Signup and payment credential verification.
