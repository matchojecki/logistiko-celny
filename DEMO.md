# Logistiko Celny — Customs Document Processor

**Open Logistiko Hackathon 2026 | Open Mercato Module**

---

## What It Does

Logistiko Celny automates the intake phase of customs clearance — the tedious, error-prone process of reading shipping PDFs, extracting data, cross-checking numbers across documents, and classifying goods for import duties.

A customs broker typically receives three documents per shipment:

- **Bill of Lading (B/L)** — the carrier's contract, lists vessel, ports, weights, containers
- **Commercial Invoice** — the seller's bill, lists products, quantities, prices, currency
- **Packing List** — the warehouse manifest, lists per-container breakdowns, serial numbers, measurements

The broker must manually read all three, verify they agree (same weights? same shipper? same product counts?), then look up the correct HS tariff codes in the national customs system. For a batch of 5 shipments (15 PDFs), this takes hours.

**Logistiko Celny does it in seconds.**

---

## The Demo Flow

### 1. Single Shipment Upload
Upload 1-3 PDFs → Gemini AI extracts structured data → consistency checks run automatically → view parsed data, product lines, and discrepancies.

### 2. Batch Upload (the flagship feature)
Drag-and-drop 15 PDFs at once → the system:
- Auto-detects document types from filenames (`BL3.pdf`, `CI3.pdf`, `PL3.pdf`)
- Falls back to **AI-powered detection** for UUID-named files (sends first page to Gemini)
- Groups documents into shipment triplets using a 4-priority matching algorithm
- Creates all 5 shipments in parallel with parsing and consistency checks

### 3. Consistency Checks
The system runs **19 automated cross-checks** across all document pairs:
- Gross weight: B/L vs Packing List (exact) and B/L vs Invoice (±2% tolerance)
- Net weight: Packing List vs Invoice
- Package count: B/L vs Packing List and Invoice vs Packing List (with containers-vs-pieces divisibility detection)
- Vessel name: B/L vs Packing List and B/L vs Invoice (fuzzy matching)
- Shipper name, consignee name (fuzzy matching)
- Invoice reference: Invoice number vs Packing List reference
- Loading port: B/L vs Invoice and B/L vs Packing List (fuzzy with filler-word stripping)
- Discharge port: B/L vs Invoice, B/L vs Packing List, and Invoice vs Packing List (fuzzy)
- Buyer name: Invoice vs Packing List
- Total volume (CBM): B/L vs Packing List (±2% tolerance)
- **Unique product count** and product description matching

Results shown with color-coded status: green OK, yellow warning (e.g., likely containers-vs-pieces), red mismatch, grey missing.

### 4. HS Code Classification
For each product line:
- Click "Find HS Codes" → Gemini suggests 1-5 plausible 10-digit CN codes with confidence levels and reasoning
  - The number of suggestions adapts: clear-cut products get 1-2, ambiguous ones get up to 5
  - Low-confidence filler suggestions are filtered out when there are enough high/medium matches
- Each suggestion is enriched in real-time from the **ISZTAR4 Polish Customs API**:
  - Official tariff description
  - ERGA OMNES duty rate (e.g., "4.5%", "EUR 22 / 100 kg")
  - Supplementary unit requirements
  - Non-tariff measures — shown as expandable tags that reveal conditions, required certificates, and EU regulation references on click
- Select a code or type one manually — manual codes get full ISZTAR4 enrichment and appear as a first-class suggestion card (with a "Manual" badge), replacing any previous manual entry
- Classification history shows previously used codes for similar products

### 5. Export
Export shipment data as structured JSON or **WinSAD CSV** (the format Polish customs brokers actually use).

---

## Architecture

### Stats
| Metric | Count |
|--------|-------|
| Source files | 37 |
| Lines of code (excl. tests) | 5,433 |
| Test lines | 1,585 |
| Unit tests | 178 (all passing) |
| API routes | 10 |
| UI pages | 2 |
| UI components | 7 |
| MikroORM entities | 4 |
| Services | 4 |
| Consistency checks | 19 |

### Module Structure
```
logistiko_celny/
├── data/           # 4 entities + validators
├── services/       # DocumentParser, ConsistencyChecker, Isztar4, batch-utils
├── api/            # 10 REST endpoints with OpenAPI specs
├── backend/        # List page + detail page (5 tabs)
├── components/     # 7 React components
├── migrations/     # PostgreSQL migration
├── seed/           # Demo data seeder
├── __tests__/      # 162 unit tests across 3 files
└── index/di/acl/setup/cli  # Module scaffolding
```

### External Integrations

**Google Gemini AI** (`gemini-3.1-flash-lite-preview`)
- PDF parsing: sends base64 PDF as inline data, structured JSON extraction (30+ fields per document type)
- Document type detection: identifies B/L vs Invoice vs Packing List from content
- HS code suggestion: generates 5 candidates with confidence and reasoning

**ISZTAR4 Polish Customs API** (`ext-isztar4.mf.gov.pl`)
- Live tariff data lookup by 10-digit CN code
- Returns duty rates, supplementary units, non-tariff measures
- No authentication required, public REST API

### Data Model

**CustomsShipment** — the top-level entity, holds consolidated header fields (BL number, shipper, vessel, ports) and aggregated product lines.

**ParsedDocument** — one per uploaded PDF. Stores the file (base64, lazy-loaded), document type, and the AI-extracted JSON structure. Linked to shipment.

**ConsistencyCheck** — one per cross-check result. Stores field name, source documents, both values, status (ok/mismatch/missing), and discrepancy description.

**HsClassification** — one per product line. Stores AI suggestions, ISZTAR4 enrichment results, and the user's selected code with duty rate.

---

## Problems We Solved

### 1. The Gemini Truncation Bug (Critical)

**Problem**: Our first model choice was `gemini-2.5-flash`. It's a "thinking" model — it generates internal chain-of-thought tokens before the actual response. With `maxOutputTokens: 2048`, the model would spend ~1800 tokens on thinking, leaving only ~200 for the JSON output. The response would get truncated mid-string:

```json
{"documentNumber": "BL-001", "shipperName": "ACME CO
```

`JSON.parse()` would throw, the error was caught silently, and an empty array `[]` was stored. The shipment appeared to parse successfully but had no data.

**Solution**: Switched to `gemini-3.1-flash-lite-preview` — a non-thinking model where all output tokens go to the actual response. Set `maxOutputTokens: 8192` for safety. Also added `responseMimeType: 'application/json'` to enforce valid JSON output.

### 2. ISZTAR4 406 Not Acceptable

**Problem**: The ISZTAR4 API returned `406 Not Acceptable` when we sent `Accept: application/json` in the request headers. Standard practice, but this API doesn't support content negotiation.

**Solution**: Removed the `Accept` header entirely. The API returns JSON by default without it.

### 3. UUID Filename Detection

**Problem**: Real-world customs PDFs often have UUID filenames (e.g., `a4b19104-3ce9-40f6-8e2f-79de10a51d0c.pdf`) from document management systems. Our filename-based type detection and group extraction would try to parse the hex segments as group numbers, creating nonsensical groupings.

**Solution**: Added `isUuidFilename()` regex guard that detects the `xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx` pattern. UUID files skip filename detection entirely and go to AI-powered detection instead.

### 4. Smart Batch Grouping (the hardest problem)

**Problem**: Given 15 PDFs (5 BLs, 5 invoices, 5 packing lists), how do you know which invoice goes with which B/L? The obvious answer is "match by BL number" — but invoices don't contain BL numbers. The AI extracts BL numbers from B/Ls, invoice numbers from invoices, and invoice numbers from packing lists. There's no common key across all three.

**Discovery from real data**:
- BLs have: BL number, shipper, vessel ✓
- Invoices have: invoice number, shipper ✓ (but NO BL number, NO vessel)
- Packing Lists have: invoice number, shipper ✓ (but NO BL number, NO vessel)

**Solution**: A 4-priority matching algorithm:

For invoices:
1. **BL number match** (exact) — if the invoice happens to reference a BL number
2. **Shipper + vessel match** (unique) — only if exactly 1 group matches both
3. **Shipper name only** (unique) — the key insight: if each shipper is unique across groups, shipper alone is sufficient
4. **Round-robin fallback** — fill empty slots sequentially

For packing lists:
1. **Invoice number match** — PLs usually reference the invoice number
2. **BL number match** — if the PL references a BL
3. **Shipper + vessel** (unique)
4. **Shipper name only** (unique)
5. **Round-robin fallback**

The uniqueness guard is critical: if 3 groups share the same shipper "Acme Corp", shipper-only matching is skipped (ambiguous). This prevents misassignment.

### 5. Per-Container Product Line Mismatch

**Problem**: Packing lists break down products by container (3 rows of "TYRES 33 00/R51" for 3 containers, 8 sets each), while invoices consolidate into 1 line (24 PCS). The consistency checker compared raw array lengths (1 vs 3) and flagged a false mismatch. It also compared by index position, so line 2 of the invoice (nonexistent) was compared to line 2 of the packing list.

**Solution**: 
- Compare **unique product descriptions** instead of raw line counts. Three container rows of the same product = 1 unique product.
- Match descriptions by **similarity** (fuzzy matching) rather than by index position. This also handles reordering.

### 6. Port Name False Mismatches

**Problem**: "MOJI PORT, JAPAN" vs "Moji Port in Japan" was flagged as a mismatch. After normalization, they became "moji port japan" vs "moji port in japan" — not equal, and neither is a substring of the other.

**Solution**: Added word-set comparison with filler-word stripping. Words like "in", "of", "at", "the", "port", "city" are removed before comparison. Both become `{moji, japan}` — match.

### 7. Turbopack Import Resolution

**Problem**: After running `yarn generate`, the generated `entity-fields-registry.ts` file had `.js` extensions in its imports. Turbopack (Next.js 16's bundler) couldn't resolve these, causing build failures with cryptic "module not found" errors.

**Solution**: Rebuilt packages with `yarn build:packages && yarn generate` which regenerated the CLI dist with corrected source. This is a one-time setup issue after fresh clone.

### 8. Superadmin Null Organization

**Problem**: The superadmin user has `auth.orgId = null` (not scoped to any organization). All our API queries filtered by `organizationId`, so the superadmin got zero results for every request.

**Solution**: Made `organizationId` filter conditional in all 10 API routes — only apply when `auth.orgId` is not null. Superadmin sees all data across organizations.

### 9. ISZTAR4 Non-Tariff Measure Spam

**Problem**: The ISZTAR4 API returns non-tariff measures as individual entries — for a typical HS code, this could be 21 measures, but many are duplicates with different regulation references. The UI showed 21 identical-looking tags.

**Solution**: Deduplicate non-tariff measures by description before returning to the client. 21 measures → ~6 unique ones.

### 10. Stale Group IDs in Batch Upload

**Problem**: When the user changed a file's document type in the batch upload dialog and re-triggered auto-grouping, the old group IDs persisted. Files from a previous grouping kept their old assignments, creating ghost groups.

**Solution**: Reset all group IDs to `'0'` before re-computing groups. Clean slate on every re-group.

### 11. Missing Weight Data in Product Lines

**Problem**: The Product Lines summary showed 0 kg for gross/net weight even though the packing list had per-line weights (e.g., 5,600 kg each for FAW 4x2 Chassis). The root cause: the shipment's `productLines` were populated exclusively from the invoice, which often has pricing columns but no weight columns. The packing list has weight data but it was never merged.

**Solution**: Added `mergeWeightsFromPackingList()` utility that enriches invoice product lines with weight data from the packing list after parsing. Two matching strategies:
- When line counts match (e.g., 6 invoice lines, 6 PL lines): match by `lineNumber` and copy missing weight fields
- When line counts differ (per-container breakdown, e.g., 1 invoice line vs 3 PL lines): match by description similarity and **sum** the weights across matching PL lines

The merge never overwrites existing invoice weight data — it only fills in missing fields. Applied in all 3 processing paths (single upload, batch, reparse).

### 12. Containers vs Pieces False Mismatch

**Problem**: B/L says "3 packages" (3 containers with 2 pieces each), Packing List says "6 packages" (the total pieces). The consistency checker flagged this as a red mismatch, but both values are correct — they're just counting different things (shipping units vs goods).

**Solution**: A three-tier detection approach:

1. **Evidence-based** (best): If B/L's `totalPackages` matches its `containerNumbers.length`, it's counting containers. If PL's `totalPackages` matches the sum of its product line quantities, it's counting pieces. When both semantics are proven and differ → yellow warning ("B/L counts 3 containers, PL counts 6 pieces (2 per container)").
2. **Partial evidence**: If only one document's semantics are proven (e.g., B/L confirmed as containers via container list, but PL semantics unknown), and the other count is higher → yellow warning.
3. **Divisibility fallback**: When no evidence is available but one value is a clean multiple of the other → yellow warning ("6 is 2x 3 — likely pieces vs containers"). Non-divisible differences with no evidence → red mismatch.

### 13. Expanded Customs Field Extraction

**Problem**: The initial Gemini prompts extracted ~17 fields — enough for a basic demo, but missing many fields a real customs broker needs. Invoices contain buyer name/address, contract references, and payment terms. B/Ls have carrier name, notify party, seal numbers, place of receipt/delivery (distinct from port of loading/discharge), and freight terms. Packing lists have total volume (CBM). Per-line data was missing container number association and CBM measurements.

**Solution**: Expanded all three Gemini extraction prompts to capture 30+ structured fields. Added contextual "Notes" sections to each prompt explaining domain distinctions (e.g., "place of receipt is the inland origin, port of loading is the sea port"). Updated the `NormalizedDocument` interface with 12 new top-level fields and `ProductLine` with 2 new per-line fields. Extended the ParsedDataView UI component from 17 to 30 displayed fields, and added optional Container and CBM columns to the ProductLinesSummary table. Added 2 new consistency checks (buyer name, total volume CBM) bringing the total to 19. All new fields live in existing JSONB columns — no database migration needed.

---

## Key Technical Decisions

### Why In-Memory File Storage?
We store PDF base64 in a `text` column (`ParsedDocument.fileData`) with MikroORM's `lazy: true` flag. This avoids coupling with the platform's attachment module and keeps the module self-contained. The lazy flag means file data is only loaded when explicitly requested (reparse, export), not on every query.

### Why gemini-3.1-flash-lite-preview?
- Non-thinking model: all output tokens go to the actual JSON response (no internal reasoning overhead)
- Fast: ~2-3 seconds per PDF parse
- Reliable JSON output with `responseMimeType: 'application/json'`
- Available on our API key (gemini-2.0-flash and 2.0-flash-lite were "no longer available to new users")

### Why 5 HS Code Suggestions?
Customs classification is subjective — the same product can legitimately fall under different HS headings depending on material, use case, or interpretation. Showing 5 candidates with confidence levels lets the broker make an informed decision rather than blindly trusting a single AI suggestion. The ISZTAR4 enrichment then shows the real-world implications (duty rates, restrictions) of each choice.

### Why Word-Set Fuzzy Matching?
Port names, company names, and vessel names come from different documents authored by different people. "MOJI PORT, JAPAN" and "Moji Port in Japan" are the same place. Simple string equality or even substring matching fails. Word-set comparison with filler-word stripping handles the real-world messiness of international shipping documents.

---

## What Makes It Production-Ready

- **Multi-tenant**: All entities scoped by `tenantId` + `organizationId`
- **RBAC**: Feature-based access control via `acl.ts` (`logistiko_celny.view`, `.create`, `.classify`, `.export`)
- **Soft delete**: Shipments use `deletedAt` for safe deletion with audit trail
- **OpenAPI docs**: All 10 routes have full OpenAPI specifications
- **Error handling**: Gemini failures return `parseError` stored on the document, not silent swallowing
- **Dark mode**: All UI uses theme-aware CSS classes
- **178 unit tests**: Covering parsing, consistency checks (19 cross-checks), batch grouping edge cases, weight merging
- **Clean build**: TypeScript strict mode, no warnings

---

## Demo Credentials

| Role | Email | Password |
|------|-------|----------|
| Superadmin | superadmin@acme.com | secret |
| Admin | admin@acme.com | secret |
| Employee | employee@acme.com | secret |

Navigate to: **Backend → Logistiko Celny** (sidebar)

---

## Environment Requirements

- PostgreSQL 17
- `GEMINI_API_KEY` in `apps/mercato/.env`
- Node.js, Yarn
- `yarn build:packages && yarn generate && yarn db:migrate` after fresh clone
