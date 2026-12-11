# 08 — Source Policy & Provider Licensing Matrix

## 1. Google Maps Platform / Places API (New) & Business Profile Compliance
Reviewed official policies:
- Google Maps Platform Terms (`https://cloud.google.com/maps-platform/terms`) & Service Specific Terms (`maps-service-terms`)
- Places API Policies (`https://developers.google.com/maps/documentation/places/web-service/policies`)
- Google Business Profile API Content & OAuth Policies (`https://developers.google.com/my-business/content/policies`)

### Enforced Application Rules (`sourcePolicyService.js`)
| Data Element | Display in Admin UI | Permanent Storage | Caching TTL | AI Prompt / FAQ Eligibility | Public Storefront / Export |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `place_id` | Yes | **Allowed** (`customer_setup_sessions.selected_place_id`) | Indefinite | Excluded | Internal reference only |
| `latitude`, `longitude` | Yes (attribution required) | **Blocked** unless merchant-verified | **<= 30 days** (`retention_expires_at`) | Excluded | Only merchant-verified coords |
| Business name, address, phone, hours, website (`GOOGLE_PLACES`) | Yes (`Powered by Google` attribution) | **Blocked** unless superseded by Website / XLSX / CSV / Manual confirmation | Ephemeral session cache only (auto-purged) | **Strictly Prohibited** | Only merchant-owned values |
| Google Reviews, Ratings, Photos, Editorial Summaries | Optional transient display w/ attribution | **Prohibited** | 0 days (not cached to permanent media/DB) | **Prohibited** | **Prohibited** |
| Merchant Website (`WEBSITE`) | Yes | Allowed on admin approval | Source metadata only | Allowed (sanitized text) | Allowed on publish |
| Merchant Workbooks (`XLSX`, `CSV`) | Yes | Allowed on validation & approval | File SHA-256 + structured summary | Optional header mapping / categorization only | Allowed on publish |
| Admin Manual Entry (`MANUAL`) | Yes | Allowed | Permanent operational record | Allowed (no price/rate hallucination) | Allowed on publish |
