# SpeakQL

**Zero-Trust SQL Governance Control Plane & Autonomous ReAct Agent**

SpeakQL treats LLM-generated SQL as untrusted input. Instead of letting language models or external MCP clients run raw queries against production databases, SpeakQL routes every query through an 8-gate deterministic pipeline: **iterative ReAct schema inspection**, **sqlglot AST validation & mutation**, **workspace policy enforcement**, **structural risk scoring**, **human-in-the-loop approvals**, **late-binding column PII masking**, and a **PostgreSQL-locked SHA-256 tamper-evident audit vault**.

![SpeakQL 8-Gate Zero-Trust Execution Pipeline](docs/screenshots/architecture.png)

> **Demo Walkthrough (1080p HD, 3m 02s):** [Watch / Download `speakql_demo.mp4`](https://github.com/Pras2005/speakql/releases/download/v1.0.0/speakql_demo.mp4) · [View v1.0.0 Release](https://github.com/Pras2005/speakql/releases/tag/v1.0.0)

---

## Core Engineering Architecture

### 1. Deterministic AST Firewall & Policy Engine (`sqlglot`)
- Parses generated and manual SQL into an Abstract Syntax Tree rather than relying on fragile regex filters.
- Blocks destructive DDL/DML commands (`DROP`, `ALTER`, `TRUNCATE`, `DELETE`, `UPDATE`, `INSERT`) and multi-statement injection at the AST node level, including nested inner statements inside `EXPLAIN` plans.
- Evaluates workspace JSON policies (`block_write`, `blocked_tables`, role restrictions) against both schema-qualified (`public.secrets`) and unqualified table references.
- Mutates the AST directly to inject policy `LIMIT` caps when queries exceed or omit row bounds.

### 2. Late-Binding Dynamic PII Masking
- Decouples query execution from result delivery inside `MaskingService` and `SensitivityService`.
- Resolves column sensitivity rules (`redact`, `partial_mask`, `hash`, `none`) scoped by workspace and RBAC role *after* PostgreSQL returns rows—even across multi-CTE queries and joins (`customers.email` → `aa****io`, `customers.ssn` → `[REDACTED]`).
- Applies the exact same masking and audit gates to interactive Workbench runs, Workflow replays, Scheduled Reports, and CSV exports.

### 3. Structural Risk Scoring & Human-in-the-Loop (HITL) Routing
- Scores every parsed AST for structural blast radius (`FULL_COLUMN_SCAN`, `NO_WHERE_CLAUSE`, `CROSS_SCHEMA_QUERY`, Cartesian joins) alongside agent confidence.
- Automatically halts execution when risk crosses threshold (`>= 0.7`) or confidence drops below `0.7`, creating a persistent `ApprovalRequest` ticket for workspace stewards to **Approve** or **Deny** with an inline reason.

### 4. Tamper-Evident SHA-256 Audit Vault
- Seals every login, query execution, CSV export, policy denial, approval request, and approval decision into a hash-chained ledger (`hash = SHA256(previous_hash || canonical_payload)`).
- Uses PostgreSQL row-level locking (`SELECT ... FOR UPDATE`) to serialize chain appends under concurrent load, with an on-demand `GET /governance/audit-logs/verify` endpoint that validates end-to-end chain integrity.

### 5. Multi-Tenant Isolation, Encrypted Connectors & MCP Control
- Binds `org_id`, `workspace_id`, `user_id`, and `role` per async task via Python `contextvars` to prevent cross-tenant leakage under concurrency.
- Encrypts target PostgreSQL credentials at rest using Fernet symmetric encryption (`cryptography.fernet`).
- Enforces hierarchical per-database access grants (`discover` → `query` → `export` → `manage`) and exposes an integrated **Model Context Protocol (MCP)** server (`/mcp`) with one-click API key rotation.

### 6. End-to-End Governed Analytics Lifecycle
- **Autonomous ReAct SQL Agent:** Inspects live PostgreSQL tables and columns via tool calls rather than stuffing full schemas into one prompt, grounded by the workspace Semantic Catalog.
- **Semantic Catalog:** Published/draft table metadata, domain business glossary mappings, and certified SQL metrics injected into agent context.
- **Workflow & Replay:** Versioned saved queries with peer-review state transitions (`draft` → `submitted` → `approved`), governed snapshot replay, and diffing.
- **Scheduled Reports:** Cron-bound recurring query execution and delivery routed through the same AST, masking, and audit pipeline.

---

## Interface Preview

### Workbench — ReAct Agent, Governance Verdict, Masked Results & Schema Explorer
![SpeakQL Workbench](docs/screenshots/workbench.png)

### Governance — Audit Chain Verification, Approvals Queue, Policies & SHA-256 Ledger
![SpeakQL Governance](docs/screenshots/governance.png)

### Databases — Fernet-Encrypted Connectors, MCP Key Rotation & Per-Database Grants
![SpeakQL Databases](docs/screenshots/databases.png)

### Semantic Catalog — Published Tables, Business Glossary & Certified Metrics
![SpeakQL Catalog](docs/screenshots/catalog.png)

---

## Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Backend API** | FastAPI, Python 3.11+, SQLModel (SQLAlchemy 2.0 async), `asyncpg`, Alembic |
| **SQL Governance** | `sqlglot` AST parser & rewriter, custom risk/policy/masking/audit services |
| **AI & MCP** | Gemini ReAct tool-calling agent (`google-generativeai`), OpenAI-compatible provider, MCP server |
| **Security** | JWT (`python-jose`), `bcrypt` / `argon2-cffi`, Fernet encryption (`cryptography`), SHA-256 hash chain |
| **Frontend** | React 19, TypeScript, Vite, TanStack Query, Zustand, React Router, Lucide, Sonner |
| **Database** | PostgreSQL (application metadata vault + target analytics connectors) |

---

## Quick Start

### Prerequisites
- **Python 3.11+**
- **Node.js 18+** & **npm**
- **PostgreSQL 14+**

### 1. Backend Setup

```bash
cd backend
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

Create `backend/.env`:

```env
ENV=dev
DEBUG=True
DATABASE_URL=postgresql+asyncpg://postgres:postgres@localhost:5432/speakql
CORS_ORIGINS=["http://localhost:5173"]

# Replace with strong random values in production
JWT_SECRET_KEY=replace-with-strong-random-secret
FERNET_KEY=replace-with-fernet-base64-key
ACCESS_TOKEN_EXPIRE_MINUTES=60

GEMINI_API_KEY=your-gemini-api-key
```

Generate a Fernet key if needed:
```bash
python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
```

Run the API server:
```bash
uvicorn main:app --host 127.0.0.1 --port 8000 --reload
```

Interactive OpenAPI docs are served at `http://127.0.0.1:8000/docs`.

### 2. Frontend Setup

```bash
cd client
npm install
npm run dev
```

Open `http://localhost:5173`, create a workspace admin account (which automatically provisions an isolated organization, default workspace, and genesis audit chain), register a PostgreSQL connector in **Databases**, and start querying in **Workbench**.

### 3. Docker Compose (Optional)

```bash
docker-compose up --build
```

---

## Repository Structure

```text
speakql/
├── backend/
│   ├── auth/            # JWT bearer verification & RBAC dependency guards
│   ├── core/            # Config, async RequestContext (contextvars), UTC helpers, logging
│   ├── middleware/      # Per-request tracing & context isolation middleware
│   ├── models/          # SQLModel tables (Tenant, DB, Grant, Policy, Sensitivity, Approval, Audit, Catalog, Workflow, Report)
│   ├── repositories/    # Async data-access layer with workspace scoping & FOR UPDATE audit locks
│   ├── routers/         # FastAPI route handlers (/agent, /governance, /databases, /catalog, /workflow, /reports, /tenancy)
│   ├── schemas/         # Pydantic v2 request/response schemas & explainability contracts
│   ├── services/        # Governance orchestrator, AST policy engine, risk/confidence scorers, masking, audit, ReAct AI
│   ├── utils/           # sqlglot AST safety & EXPLAIN validation, ReAct agent loop, Postgres tools, Fernet crypto
│   ├── mcp_server.py    # Model Context Protocol server mounted at /mcp
│   └── main.py          # FastAPI entrypoint
├── client/
│   ├── src/
│   │   ├── api/         # Typed Axios clients for all backend domains
│   │   ├── components/  # AppShell & dark-graphite UI primitives
│   │   ├── lib/         # Auth token helpers, API error parser, grant logic, shared TS types
│   │   ├── pages/       # Login, Signup, Workbench, Governance, Databases, Catalog, Workflow, Reports
│   │   └── globals.css  # Dark-graphite design tokens & layout system
│   └── package.json
├── docs/screenshots/    # Architecture diagram & UI renders
└── docker-compose.yml
```
