# Logistiko Celny — Customs Document Processor

**Open Mercato Hackathon 2026: Agentic Software Engineering | Track: Open Logistiko**

Automates the intake phase of customs clearance: upload shipping PDFs, extract structured data via Gemini AI, cross-check consistency across documents, and classify goods with HS codes from the official ISZTAR4 tariff tree.

---

## Features

### Batch Upload
Drag-and-drop any number of PDFs. The system auto-detects document types (B/L, Invoice, Packing List) from filenames or via AI, groups them into shipment triplets using a 4-priority matching algorithm, and parses everything in parallel.

### AI-Powered Extraction
Gemini extracts 30+ structured fields per document — shipper, consignee, ports, weights, container numbers, product lines, and more. Handles multi-language documents (Chinese, Arabic, etc.) with automatic translation and transliteration.

### 19 Consistency Checks
Automated cross-verification across all document pairs:
- Weights (gross, net, volume) with ±2% tolerance
- Package counts with containers-vs-pieces detection
- Port names, vessel, shipper, consignee (fuzzy matching with filler-word stripping)
- Invoice references, buyer name, product descriptions

### Tariff Tree Navigator
HS classification grounded in real tariff data:
1. Gemini identifies plausible HS chapters
2. The system fetches the official tariff tree from ISZTAR4 (Polish Customs API)
3. Gemini navigates the tree to suggest a 10-digit CN code
4. Interactive collapsible tree view — AI path highlighted, alternatives marked, all leaf codes selectable
5. Selected codes enriched with duty rates, supplementary units, and non-tariff measures from ISZTAR4

### PDF Proof Mode
Every extracted field links back to the source PDF:
- Click any value in Parsed Data → PDF viewer navigates to the correct page and highlights the source text
- Consistency check rows expand inline with two side-by-side PDF viewers for cross-document verification
- Text highlighting via pdf.js text layer with fuzzy matching

### Export
WinSAD CSV (Polish customs standard) and structured JSON.

---

## Architecture

| Metric | Count |
|--------|-------|
| Source files | 41 |
| Lines of code | 7,700+ |
| Unit tests | 206 (all passing) |
| API routes | 11 |
| UI components | 8 |
| MikroORM entities | 4 |
| Consistency checks | 19 |

```
apps/mercato/src/modules/logistiko_celny/
├── data/           # 4 entities + validators
├── services/       # DocumentParser, ConsistencyChecker, Isztar4, batch-utils
├── api/            # 11 REST endpoints with OpenAPI specs
├── backend/        # List page + detail page (5 tabs)
├── components/     # 8 React components
├── migrations/     # PostgreSQL migrations
├── __tests__/      # 206 unit tests
└── index/di/acl/setup/cli
```

### Tech Stack
- **Next.js 16** (Turbopack) + **React 19** + **TypeScript**
- **MikroORM** + **PostgreSQL 17**
- **Google Gemini AI** (gemini-3.1-flash-lite-preview)
- **ISZTAR4 API** (Polish Customs — ext-isztar4.mf.gov.pl)
- **pdfjs-dist** (Mozilla PDF.js for client-side rendering)
- **Tailwind CSS**, **Zod**, **Vitest**

---

## Setup

### Prerequisites
- Node.js, Yarn
- PostgreSQL 17
- Google Gemini API key

### Installation

```bash
git clone https://github.com/matchojecki/logistiko-celny.git
cd logistiko-celny
yarn install
yarn build:packages
yarn generate
```

### Configuration

Copy the example env and add your Gemini API key:

```bash
cp apps/mercato/.env.example apps/mercato/.env
```

Edit `apps/mercato/.env` and set:
```
GEMINI_API_KEY=your_key_here
```

### Database

```bash
yarn db:migrate
yarn initialize
```

### Run

```bash
yarn dev
```

Navigate to **Backend → Logistiko Celny** in the sidebar.

### Default Credentials

| Role | Email | Password |
|------|-------|----------|
| Superadmin | superadmin@acme.com | secret |
| Admin | admin@acme.com | secret |
| Employee | employee@acme.com | secret |

---

## Documentation

See [DEMO.md](DEMO.md) for the full technical writeup including all problems solved, design decisions, and key technical details.

---

Built on [Open Mercato](https://github.com/open-mercato/open-mercato).
