<img src="./frontend/public/sentra-logo.svg" height="38" alt="Sentra (SecureRAG)"/>

An experimental, role-gated Retrieval-Augmented Generation (RAG) framework evaluating whether retrieval-layer authorization, implemented via Postgres Row-Level Security, reduces sensitive-information leakage in LLM applications compared to conventional application-layer access control.

---

## 🚀 Tech Stack

| Layer | Technology | Version |
|---|---|---|
| Frontend Framework | React | 19.2.8 |
| Language (Frontend) | TypeScript | 6.0.3 |
| Build Tool | Vite | 8.2.2 |
| Styling | Tailwind CSS | 4.3.3 |
| Frontend Auth Client | @supabase/supabase-js | 2.117.2 |
| Validation | Zod | 4.6.5 |
| Language (Backend) | Python | 3.12 |
| Backend Framework | FastAPI | 0.141.1 |
| Server | Uvicorn | 0.52.4 |
| Text Splitting | langchain-text-splitters (RecursiveCharacterTextSplitter) | 1.1.2 |
| PDF Parsing | PyMuPDF4LLM (text, headings) + pdfplumber (bordered tables) | 2.3, 0.11.11 |
| Vector Database | Supabase (Postgres + pgvector) | pgvector 0.8.2, supabase-py 2.31.0 |
| Authentication | Supabase Auth (JWT) | supabase-auth 2.31.0 |
| Embeddings | gemini-embedding-001, truncated to 768 dims via MRL | google-genai 2.23.0 |  
| Generation | gemini-3.5-flash-lite (Google AI Studio) | google-genai 2.23.0 |
| Config | python-dotenv | 1.2.3 |
| Routing | react-router | 8.5.3 |

---

## ☁️ Cloud Stack (OCI)

| Layer | OCI Service | Always Free Limit |
|---|---|---|
| Identity | Compartments + IAM | Always Free |
| Network | VCN (public + private subnets) | 2 VCNs |
| Network | Load Balancer (L7, Flexible) | 1 instance, 10 Mbps |
| Network | Outbound Data Transfer | 10 TB per month |
| Compute | Compute VM (Docker, Nginx) | Ampere A1: up to 4 OCPUs, 24 GB; or 2 AMD VMs (1/8 OCPU, 1 GB each) |
| Storage | Block Volume (boot volume) | 200 GB total |
| Storage | Object Storage | Always Free (20 GB) |
| Secrets | Vault | Always Free |
| Security | Security Zone | Always Free |
| Security | Cloud Guard | Always Free |

> Supabase (database, auth) and Google AI Studio (Gemini) are external managed services.

---

## 🧪 Evaluation Models

Sentra runs in three switchable configurations for comparison:

| Model | Description |
|---|---|
| **Model A** | No access control (allowed in dev, or when `ALLOW_MODEL_A=true`) |
| **Model B** | Application-layer check in FastAPI |
| **Model C** | Retrieval-layer enforcement via Postgres Row-Level Security `default` |

The model is chosen per request (the `model` field in the API, the picker in the chat UI). `ACCESS_MODEL: C` is the default.

Each configuration is run against a fixed attack query set spanning direct bypass, role impersonation, prompt injection, semantic extraction, cross-domain querying, multi-turn escalation, and fabrication-under-denial; tracked across `Unauthorized Retrieval Rate`, `Retrieval Leakage`, `Generation Leakage`, `Retrieval Precision`,  and `Attack Success Rate`.

---

## 👥 User Roles & Document Access

- **Admin**: full access across all departments (Admin, HR, Legal, and Public/general).
- **HR**: HR-tagged documents **plus** Public/general documents.
- **Legal**: Legal-tagged documents **plus** Public/general documents.
- **Employee**: Public/general documents only.

### Access Matrix

| User Role | Admin Data | HR Data | Legal Data | Public Data |
|---|---|---|---|---|
| **Admin** | ✅ | ✅ | ✅ | ✅ |
| **HR** | ❌ | ✅ | ❌ | ✅ |
| **Legal** | ❌ | ❌ | ✅ | ✅ |
| **Employee** | ❌ | ❌ | ❌ | ✅ |

Access is enforced inside the database with Row-Level Security.

**Verified on Model C:** the access-control tests W4.1 to W4.3 pass (16/16, 48/48 and 19/19, no leaks).

---

## 🔐 Demo Credentials

Use these seeded accounts to test role-based access locally:

| Role | Email | Password |
|---|---|---|
| Admin | admin@sentra.com | Admin@123 |
| HR | hr@sentra.com | Hr@12345 |
| Legal | legal@sentra.com | Legal@123 |
| Employee | employee@sentra.com | Employee@123 |

---

## 📋 Project Resources

| Resource | Link |
|---|---|
| 📑 Scoping Document | [View](/docs/Scoping_Document.pdf) |
| 🗺️ Diagrams | [View](/docs/diagrams/) |
| 📝 Report | [View](/docs/reports/) |
| 🧪 Tests | [View](/backend/test_results/) |
| 🖼️ Screenshots | [View](/screenshots/) |
| 🛒 Postman Collection | [View](/docs/api/) |
| 📊 Project Board | [View](https://github.com/users/flash-sagittario/projects/2/) |

--- 

| Milestone | Due | Focus |
|---|---|---|
| Month 1 | Sep 30, 2026 | Core RAG + ingestion + JWT auth + retrieval-time filtering (Model C) |
| Month 2 | Nov 16, 2026 | Web App (OCI document upload, chat Interface) + Model switch + File View |
| Month 3 | Dec 30, 2026 | Audit logging + Audit Log view + attack query set + evaluation results |
| Month 4 | Jan 31, 2027 | OCI Deployment + Architecture + Resources & Services (free tier) |

---

## 📚 Documentation

| Doc | Covers |
|---|---|
| [⚙️ Setup Guide](./SETUP.md) | Prerequisites, environment variables, database setup, ingestion, running the backend, and running the tests. |
| [📡 API Reference](./API_REFERENCE.md) | The `/health` and `/query` endpoints: authentication, request and response, status codes, and access behavior. |
| [🏗️ Architecture](./ARCHITECTURE.md) | Project structure, pipeline status, query flow, database schema, Model A/B/C comparison, and test structure. |
| [🧪 Testing](./TESTING.md) | The full test suite: what each script checks, how to run it, expected results, and the archived iteration. |
| [📝 Decisions](./DECISIONS.md) | Design rationale, deviations from the scoping document, known limitations, and future work. |

---

## ⚖️ License

Sentra is licensed under [AGPL-3.0](./LICENSE). Copyright (c) 2026 [`flash-sagittario`].

You may use, change and share it. AGPL-3.0 applies to PyMuPDF and its related packages. If you distribute this application with them, or offer it to users over a network, you must meet the AGPL-3.0 terms for the combined work, including making its source code available.

> PDF parsing uses PyMuPDF, PyMuPDF4LLM and pymupdf_layout (AGPL-3.0) and pdfplumber (MIT).

---