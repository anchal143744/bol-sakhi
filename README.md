# Bol Sakhi
### Your Business. Your Language. Your Sakhi.

**A Voice-First Business Companion for India's Small Retailers.**

Bol Sakhi is a voice-assisted business management application designed to help small retailers and shopkeepers manage everyday business operations through natural language interactions and simple digital workflows.

Our goal is to make business technology more accessible to small business owners by reducing the effort required to record transactions, manage inventory and understand business performance.

**Project Status:** Working Prototype  
**Category:** Livelihoods and Small Business

---

## The Problem

Millions of small retailers rely on paper registers, manual calculations and disconnected applications to manage their businesses.

During busy shop hours, recording sales, tracking inventory, managing customer credit and monitoring expenses can become time-consuming.

Many existing digital tools also require repetitive typing and navigation, creating additional friction for shopkeepers.

## Our Solution

Bol Sakhi brings essential business operations into a single, accessible workspace with voice-assisted interactions.

Shopkeepers can interact with business records, manage daily operations and access meaningful business insights through a simple interface.

Our vision is to make managing a small business as natural as having a conversation.

---

## Key Features

### 1. Voice-Assisted Business Operations
- Voice-based business command input.
- Natural language command interpretation.
- Review and confirmation before voice-triggered financial or inventory changes.
- Transcript editing and duplicate-command protection.
- Browser-based speech recognition.

### 2. Sales Management
- Record sales transactions.
- Track sales history.
- Support product-linked and amount-based sales records.
- Monitor recorded business activity.

### 3. Inventory Management
- Manage products and stock quantities.
- Track inventory changes through business operations.
- Identify low-stock and out-of-stock products.
- Maintain product-level information.

### 4. Customer and Supplier Credit
- Manage customer and supplier credit records.
- Record credit settlements.
- Track pending amounts.
- Preserve transaction relationships during supported delete and undo operations.

### 5. Expenses and Purchases
- Record operating expenses separately from stock purchases.
- Monitor cash outflows.
- Maintain more reliable financial summaries.

### 6. Business Intelligence
- Business Pulse dashboard.
- Sales and inventory insights.
- Customer credit intelligence.
- Expense and financial summaries.
- Data-quality limitations instead of fabricated business figures.

### 7. Local Data Persistence
- IndexedDB-based primary data storage.
- Migration from the previous LocalStorage data format.
- Protection against duplicate migration.
- JSON backup and restore support.

### 8. Progressive Web App
- Installable application experience.
- Service Worker registration.
- Application-shell caching.
- Responsive desktop and mobile interface.

---

## Technology Stack

| Layer | Technologies |
|---|---|
| Frontend | React, TypeScript |
| Build Tool | Vite |
| UI | Tailwind CSS, Lucide React |
| Browser Storage | IndexedDB |
| Voice Interaction | Web Speech API |
| PWA | vite-plugin-pwa, Workbox |
| Web Server | Nginx |
| Containerization | Docker, Docker Compose |
| Testing | Node.js Test Runner, tsx |

---

## Architecture Overview

Bol Sakhi follows a browser-based application architecture.

1. **User Interface:** React provides the business dashboard and operational views.
2. **Voice Interaction:** Browser speech recognition captures spoken commands.
3. **Command Processing:** Business commands are interpreted and validated before supported operations are executed.
4. **Safety Layer:** Financial and inventory mutations require human confirmation.
5. **Persistence Layer:** IndexedDB stores business records locally in the browser.
6. **Offline Application Support:** The PWA Service Worker caches application resources.
7. **Production Delivery:** Docker builds the application and Nginx serves the production frontend.

---

## Run Bol Sakhi with Docker

Docker Compose is the recommended way to run the production application locally.

### Requirements

- Docker Desktop
- Docker Compose

### 1. Clone the repository

```bash
git clone https://github.com/anchal143744/bol-sakhi.git
cd bol-sakhi
```

### 2. Build and start

```bash
docker compose up --build
```

### 3. Open the application

Visit:

```text
http://localhost:3000
```

### 4. Stop the application

```bash
docker compose down
```

---

## Run in Development Mode

### Requirements

- Node.js 22 or compatible supported version
- npm

### Install dependencies

```bash
npm install
```

### Start the development server

```bash
npm run dev
```

Open the URL displayed in the terminal. The default development port is `3000`.

---

## Testing and Quality Checks

Run the automated test suite:

```bash
npm test
```

Run TypeScript validation:

```bash
npx tsc --noEmit
```

Run the configured lint/type-check script:

```bash
npm run lint
```

Create a production build:

```bash
npm run build
```

### Current Verification

The local prototype has passed the following reported checks:

- 41 automated tests passed.
- TypeScript validation completed successfully.
- Vite production build completed successfully.
- Docker production image built successfully.
- Docker container reported healthy status.

These are development verification results, not a claim of independent production certification.

---

## Offline Support and Data Storage

Bol Sakhi uses IndexedDB for browser-side business data persistence.

The Progressive Web App configuration includes application-resource caching so the application shell can be available when previously cached.

Important considerations:

- Business records are stored locally in the browser.
- Clearing browser data can affect locally stored records.
- Regular JSON backups are recommended.
- Browser speech recognition may require an internet connection.
- Offline speech recognition depends on browser and device capabilities.
- Cloud synchronization and multi-device data synchronization are not currently provided.

---

## Security and Financial Integrity

Bol Sakhi is designed around safe business-record management.

- Voice-triggered mutations require explicit confirmation.
- Duplicate voice submissions are guarded against.
- Inventory changes should preserve stock integrity.
- Stock purchases and operating expenses are tracked separately.
- Cash flow and profit are treated as different financial measures.
- Missing cost information should not be presented as verified profit.
- API credentials must be stored privately and must never be committed to GitHub.

---

## Current Prototype Limitations

Bol Sakhi is an evolving prototype.

- Speech recognition support varies across browsers and devices.
- Voice recognition may require internet connectivity.
- Business data is browser-local rather than cloud-synchronized.
- There is currently no public production deployment link.
- Real-world shopkeeper validation and broader field testing are still needed.

The application is a business-recording prototype, not a replacement for professional accounting, taxation or financial services.

---

## Project Vision

We believe small business owners deserve access to technology that understands their needs, language and everyday challenges.

Bol Sakhi aims to make digital business management simpler, more accessible and more human.

**Your Business. Your Language. Your Sakhi.**

---

## Repository

**GitHub:** https://github.com/anchal143744/bol-sakhi

Built with the vision of empowering India's small business community.