# Logistiko Celny — Customs Document Processor

**Date**: 2026-04-11
**Status**: Complete
**Module**: `logistiko_celny` (`apps/mercato/src/modules/logistiko_celny/`)
**Track**: Open Logistiko Hackathon 2026

---

## TLDR

A new `@app` module that automates customs clearance intake: upload B/L + Invoice + Packing List PDFs (single or batch), extract structured data via Gemini AI, cross-check consistency across documents, show product line summaries, suggest HS codes enriched with live ISZTAR4 tariff data, and export to JSON or WinSAD CSV.

---

## Problem Statement

Every customs clearance starts with a manual process: the agent receives three documents (Bill of Lading, Commercial Invoice, Packing List) and must read, transcribe, and cross-check data across all three, then search the tariff schedule for HS codes per product line. One wrong field can hold a container at the border. This takes 20-30 minutes per shipment.

---

## Proposed Solution

Automate the intake step with four services:

1. **DocumentParserService** — Gemini 3.1 Flash Lite Preview extracts structured JSON from each PDF
2. **ConsistencyCheckerService** — Pure logic compares key fields across documents (11 checks including per-line product description cross-check), flags mismatches
3. **Isztar4Service** — Gemini suggests HS codes, ISZTAR4 REST API enriches with duty rates and deduplicated non-tariff measures
4. **batch-utils** — Pure utility functions for filename-based document type detection and file grouping

---

## Architecture

### Entities

| Entity | Table | Purpose |
|--------|-------|---------|
| `CustomsShipment` | `customs_shipments` | Root case entity, status tracking, merged key fields |
| `ParsedDocument` | `customs_parsed_documents` | Per-document extraction results + raw PDF (lazy-loaded `fileData`) |
| `ConsistencyCheck` | `customs_consistency_checks` | Per-field cross-document comparison |
| `HsClassification` | `customs_hs_classifications` | Per-line HS code suggestions + agent selection |

### Services

| Service | Dependencies | Purpose |
|---------|-------------|---------|
| `DocumentParserService` | `@google/generative-ai` (gemini-3.1-flash-lite-preview) | PDF → structured JSON, maxOutputTokens: 8192 |
| `ConsistencyCheckerService` | None (pure logic) | Cross-document field matching, 11 checks |
| `Isztar4Service` | `@google/generative-ai`, ISZTAR4 REST API | HS code suggestion + tariff enrichment, deduplicates non-tariff measures |
| `batch-utils` | None (pure logic) | Filename-based doc type detection + file grouping |

### API Routes

All routes auto-prefixed with `/api/logistiko_celny/`:

| Method | Path | Purpose |
|--------|------|---------|
| `POST` | `customs/shipments` | Upload 3 PDFs, create case |
| `GET` | `customs/shipments` | List cases (paginated, filterable) |
| `POST` | `customs/shipments/batch` | Batch upload: multiple PDFs, auto-detect types, group into shipments |
| `GET` | `customs/shipments/:id` | Case detail with documents, checks, classifications |
| `POST` | `customs/shipments/:id/reparse` | Re-run AI parsing on all documents |
| `GET` | `customs/shipments/:id/consistency` | Consistency check results |
| `POST` | `customs/shipments/:id/classify` | Run HS classification for all product lines |
| `POST` | `customs/shipments/:id/lines/:n/select-hs` | Agent selects HS code for a product line |
| `GET` | `customs/shipments/:id/export` | Export JSON summary or WinSAD CSV (`?format=winsad`) |
| `GET` | `customs/hs-history` | Search past HS code selections by description |

### UI Pages

| Page | Path | Purpose |
|------|------|---------|
| List page | `/backend/logistiko_celny` | Case list with "New Clearance" and "Batch Upload" buttons |
| Detail page | `/backend/logistiko_celny/:id` | 5 tabs: Documents, Products, Parsed Data, Consistency, HS Classification |

### UI Components

| Component | Purpose |
|-----------|---------|
| `DocumentUploadForm` | Shows uploaded document cards with parse status, reparse button |
| `ParsedDataView` | Raw JSON accordion per document type |
| `ConsistencyReport` | Color-coded check results table |
| `HsClassificationPanel` | Accordion per product line with AI suggestions, ISZTAR4 tariff data, selection, and classification history |
| `ProductLinesSummary` | Summary cards (count, qty, value, weight) + detailed product lines table |
| `BatchUploadDialog` | Drag-and-drop multi-file upload with auto-detection, grouping preview, type reassignment |

### External Integrations

- **Gemini 3.1 Flash Lite Preview** (`@google/generative-ai`) — PDF parsing + HS code suggestion (non-thinking model, maxOutputTokens: 8192)
- **ISZTAR4 REST API** (`https://ext-isztar4.mf.gov.pl/tariff/rest`) — tariff measures enrichment (no auth, no `Accept: application/json` header)

---

## Business Rules

1. All three documents must be uploaded to trigger parsing (single upload mode)
2. Batch upload allows partial groups (e.g., B/L + Invoice without Packing List)
3. Consistency check runs automatically after all documents are parsed
4. Fuzzy matching for company names strips legal suffixes (Ltd, LLC, GmbH, etc.)
5. Weight tolerance: B/L vs Invoice allows ±2%, B/L vs Packing List requires exact match
6. HS codes from ISZTAR4 that return empty/error are marked `valid: false`
7. ISZTAR4 calls run in parallel, never block the UI
8. Non-tariff measures are deduplicated by description
9. Superadmin users (orgId = null) can view all shipments across organizations
10. Per-line product description cross-check uses fuzzy comparison between Invoice and Packing List

## Batch Processing

Document type auto-detection from filenames using pattern matching:
- **B/L**: bl, bol, b_l, b-l, waybill, konosament, bill_of_lading
- **Invoice**: invoice, inv, faktura, commercial_inv
- **Packing List**: packing, pl, pack_list, packlist, lista_pakowa

File grouping strategies:
1. **Numeric suffix**: Files with numeric patterns (e.g., `bl_01.pdf`, `invoice_01.pdf`) are grouped by the number
2. **Round-robin**: When no numeric pattern exists, files are grouped sequentially by type
3. **Manual override**: Users can reassign document types via dropdown in the BatchUploadDialog

## Export Formats

1. **JSON**: Full case summary with parsed data, consistency results, and HS classifications
2. **WinSAD CSV**: SAD-compatible columns: Lp, Kod_HS, Opis_towaru, Kraj_pochodzenia, Masa_netto_kg, Masa_brutto_kg, Ilosc, Jednostka, Wartosc, Waluta, Stawka_celna, Incoterms, Nadawca, Odbiorca, Nr_faktury, Nr_BL, Port_zaladunku, Port_rozladunku, Statek

---

## Demo Data

Set 4 (JCB 455ZX Wheel Loaders, India → Gdynia) serves as the demo seed with intentional discrepancies:
- Vessel mismatch: APL BARCELONA vs CONTAINERSHIPS VIII
- Invoice reference mismatch: 98139446 vs 139446
- Incoterms mismatch: FOB vs FREIGHT PREPAID
- Weight/packages matches as positive controls

---

## Test Coverage

| Test File | Tests | Coverage |
|-----------|-------|---------|
| `consistency-checker.test.ts` | 25 | All 11 consistency checks, fuzzy name matching, weight tolerance |
| `document-parser.test.ts` | 10 | Prompt construction, error handling, model config |
| `batch-utils.test.ts` | 47 | Filename detection (B/L, Invoice, P/L, unknown), grouping, auto-assignment |
| **Total** | **82** | All pure logic services |

---

## Key Technical Decisions

1. **Model choice**: `gemini-3.1-flash-lite-preview` (non-thinking) over `gemini-2.5-flash` (thinking model where reasoning tokens consumed output budget, causing JSON truncation)
2. **File storage**: In-memory base64 in `ParsedDocument.fileData` text column (lazy loaded via MikroORM `lazy: true`)
3. **No attachment module coupling**: Standalone file handling to avoid external dependencies
4. **Dark theme**: All UI components use theme-aware CSS classes (`text-foreground`, `bg-card`, `border-border`, etc.)
5. **ISZTAR4 header bug**: Do not send `Accept: application/json` — causes 406 Not Acceptable

---

## Changelog

| Date | Change |
|------|--------|
| 2026-04-11 | Initial spec created |
| 2026-04-11 | Module fully implemented: entities, services, API routes, UI pages, tests, migration |
| 2026-04-11 | Added WinSAD CSV export, classification history, batch processing |
| 2026-04-11 | Extracted batch-utils, added 47 unit tests (total 82), updated spec to complete status |
