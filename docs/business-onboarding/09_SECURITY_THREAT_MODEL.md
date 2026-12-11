# 09 — Security Threat Model & Controls

| Threat ID | Vector | Control / Mitigation |
| :--- | :--- | :--- |
| **THR-01** | Customer or Tenant Admin calls `/api/v1/admin/customers/*` | Dual perimeter: `requireAdmin` (`isPlatformAdmin` requiring `SUPER_ADMIN` or Tenant-1 `ADMIN`) + `requirePlatformPermission(platform.customers.*)` returning `403`. UI completely hides `#sysadmin` tabs from non-platform roles. |
| **THR-02** | Cross-tenant IDOR (`customerId` != `setupSession.tenant_id`) | `assertSessionOwnership(customerId, setupId)` asserts exact numeric equality (`403 CROSS_TENANT_SETUP_DENIED`) before any read/write. |
| **THR-03** | Admin switches UI customer while background job executes | `system_job_queue` pins verified `tenant_id` and `setupSessionId` inside DB row/payload; worker ignores HTTP headers and UI selection state. |
| **THR-04** | SSRF via merchant Website / Google link URLs | `SafeUrlResolver`: HTTPS-only default, rejects userinfo credentials (`user:pass@`), blocks unexpected ports, resolves DNS (`dns.promises.lookup`) before connecting, blocks loopback/RFC1918/CGNAT/link-local/`169.254.169.254`/IPv6 ULA/mapped IPv4, re-validates every manual redirect hop (`max 5`), pins resolved IP, sets `10s` timeout and `2MB` byte stream cap, strips app auth/cookie headers. |
| **THR-05** | Malicious XLSX (ZIP bombs, XML external links, macro payloads) | Magic-byte check (`PK\x03\x04`), ZIP uncompressed cap (`50MB`) + ratio check (`<=100:1`), rejection of `vbaProject.bin` & `xl/externalLinks`, `cellFormula: false`. |
| **THR-06** | CSV Formula Injection on error report downloads | Prefix escaping on cells starting with `=`, `+`, `-`, `@`, `\t`, `\r` (`'` prefix inside quotes). |
| **THR-07** | Prompt Injection inside scraped website/spreadsheet text | Input sanitization, strict untrusted data framing, JSON schema validator rejecting unexpected keys/executable payloads, zero AI access to secrets/tools/DB writes. |
| **THR-08** | Stale preview overwrite or concurrent admin races | `base_state_hash` + `proposalVersion` check before apply (`409 STALE_PREVIEW`) + `expectedVersion` lock on session transitions. |
| **THR-09** | Credential leakage in API / logs | `GOOGLE_MAPS_API_KEY`, `GEMINI_API_KEY`, `OPENAI_API_KEY` encrypted via AES-256-GCM, masked in settings GET, scrubbed by `sanitizeForAuditLog`. |
