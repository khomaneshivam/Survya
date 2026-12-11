# 16 — Performance, Scale & External API Cost Control

## 1. Hardened Configuration Limits (`src/shared/config/env.js`)
| Setting | Default | Control Enforcement |
| :--- | :--- | :--- |
| `BUSINESS_IMPORT_MAX_FILE_SIZE_MB` | `25` MB | Multer + upload buffer limit (`uploadMiddleware.js`) |
| `BUSINESS_IMPORT_MAX_ROWS` | `5,000` rows | Sheet row ceiling (`excelSecurityUtil.js` / `spreadsheetImportService.js`) |
| ZIP Uncompressed Decompression Limit | `50` MB / `<=100:1` ratio | Blocks ZIP bombs before XLSX workbook hydration |
| `BUSINESS_IMPORT_MAX_PAGES` | `5` pages | Bounded merchant crawl (`websiteExtractionService.js`) |
| `BUSINESS_IMPORT_MAX_RESPONSE_BYTES` | `2` MB | Streaming byte cap inside `SafeUrlResolver` (`safeFetch`) |
| `BUSINESS_IMPORT_MAX_REDIRECTS` | `5` hops | Manual redirect re-validation on every hop (`safeUrlResolver.js`) |
| `BUSINESS_IMPORT_TIMEOUT_MS` | `10,000` ms | Per-request timeout on external URL fetches |
| `BUSINESS_IMPORT_JOB_WINDOW_MS` | `60,000` ms | Overall bounded crawl/job time window |
| `BUSINESS_IMPORT_MAX_CONCURRENT_JOBS` | `2` jobs | Concurrent onboarding worker throttling per tenant |
| `BUSINESS_IMPORT_GOOGLE_MONTHLY_BUDGET_USD` | `$50` USD | Blocks Places calls when monthly spend reaches ceiling |

## 2. External Provider Cost Optimization
- **Google Places API (New) FieldMask Scoping:**
  - `TEXT_SEARCH_FIELD_MASK` and `ESSENTIALS_PLACE_FIELD_MASK` exclude paid Pro/Enterprise Atmosphere fields (`reviews`, `rating`, `userRatingCount`, `photos`, `editorialSummary`, `priceLevel`), keeping Place Details at Essentials SKU (`$0.005` est.) vs Enterprise/Atmosphere (`$0.02`+ est.) and Text Search Pro at `$0.032` est.
  - Ephemeral `file_sha256` & source caching prevent duplicate billing when re-opening a setup session.
- **AI Extraction Token & Input Budgeting:**
  - `sanitizePromptInput()` caps combined merchant context at `12,000` chars (`MAX_PAGE_TEXT_CHARS = 25,000` per page before normalization).
  - Prompt/completion tokens and `estimated_cost_usd` are recorded on `business_import_jobs` and logged via `ai_interaction_logs`.
  - When AI API keys are absent or disabled, onboarding runs 100% deterministically with Spreadsheet + Website + Manual data (`ZERO` LLM spend).

## 3. Observed Scale Benchmarks (`tests/onboarding_06_worker_rollback_perf.test.js`)
- **500-row XLSX HTTP Upload + Schema/Row Validation:** `532 ms` (target budget `< 10,000 ms`).
- **5,000-row CSV Parse & Security Normalization:** `168 ms` with `+3.3 MB` heap delta (no memory spikes or OOM).
