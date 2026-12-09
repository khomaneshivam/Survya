# Verification

Run `npm ci`, `npm run build` and `npm run lint` in `UI UX`. The production build passes. The inherited lint warnings remain; there are no lint errors.

To repeat the browser check, start `npm run dev`, install Playwright and its Chromium browser into a disposable test workspace, then run `node qa/smoke.cjs` with Playwright on your Node module path. Set `SURVYA_CAPTURE_DIR` to save screenshots. The default site is `http://127.0.0.1:3100`.

The automated browser checks use fictional API fixtures and block all writes. Coverage includes:
- Workspace and store navigation, mobile menu, role-restricted routes, persistent guide settings.
- Campaign setup gating and contact worksheet download.
- CRM loading skeleton with column headers, sorting, pagination, rows per page, empty and error states.
- Keyboard opening of record details, Escape, restoring focus, nested quotation modal, mobile table scrolling and full-width mobile drawer.
- Workspace footer’s Back to top action.

Screenshots in `screenshots/` use fictional data. The original extracted project was compared with the original ZIP; all 586 files matched byte for byte. No live WhatsApp, payment, publishing, or production operations were tested.
