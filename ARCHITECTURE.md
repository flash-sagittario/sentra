[🏠 Home](./README.md) · [⚙️ Setup](./SETUP.md) · [📡 API Reference](./API_REFERENCE.md) · [🏗️ Architecture](./ARCHITECTURE.md) · [🧪 Testing](./TESTING.md) · [📝 Decisions](./DECISIONS.md)

---

# 🏗️ Architecture

## 📁 Project Structure

```
frontend/                             # React + TypeScript app (Vite)
├── src/
│   ├── components/                   # UI pieces for the chat interface
│   │   ├── Sidebar.tsx               # Left sidebar: chats, groups, row menus, user footer
│   │   ├── ChatNavbar.tsx            # Top bar: chat title menu, sidebar toggle, documents button
│   │   ├── ChatPane.tsx              # Message area with the composer, or the empty state
│   │   ├── MessageList.tsx           # Renders the conversation (user and answer bubbles)
│   │   ├── AnswerBubble.tsx          # shows: paragraphs, lists, Show more, pills
│   │   ├── UserBubble.tsx            # User question bubble, collapses when long
│   │   ├── Composer.tsx              # Message input with the model picker
│   │   ├── ModelPicker.tsx           # Model A/B/C picker, lists only the models /health allows
│   │   ├── ContextMenu.tsx           # Row menu for chats and groups: pin, rename, move to group (submenu, new group), delete
│   │   ├── ConfirmDialog.tsx         # (title, body, Cancel / danger button); Escape or backdrop click cancels
│   │   ├── InlineInput.tsx           # Inline text field for renaming and new group names; Enter saves, Escape cancels
│   │   ├── ReferencedDocs.tsx        # Navbar button that opens the documents panel
│   │   ├── SourcesPanel.tsx          # Right panel: referenced documents, Files list, preview
│   │   ├── BrandMark.tsx             # Logo mark (size prop)
│   │   ├── BrandLockup.tsx           # Logo mark plus the sentra wordmark
│   │   ├── DotsBackground.tsx        # Drifting dotted grid background
│   │   ├── ErrorPage.tsx             # Full-screen error page (code, title, lead, Back to chat); 404 and 403 use it
│   │   ├── AllChats.tsx              # All-chats page (/all): full chat list with search and filters
│   │   ├── ChatSkeleton.tsx          # Loading placeholder for the message area while a chat loads
│   │   ├── SidebarSkeleton.tsx       # Loading placeholder for the sidebar chat and group list
│   │   └── ...                       # Small shared pieces: Icon, ContextMenu, ...
│   ├── hooks/
│   │   ├── useIsDock.ts              # Single JS check for the 700px dock breakpoint
│   │   └── useCollapsible.ts         # Collapses tall content behind Show more
│   │   └── useLongPress.ts           # Hide row dots on touch screens, add sidebar long press
│   │   └── usePageTitle.ts           # Sets the browser tab title while a page is mounted, restores the previous one on leave
│   ├── lib/
│   │   ├── supabase.ts               # Supabase client, reads VITE_SUPABASE_URL / VITE_SUPABASE_KEY
│   │   ├── api.ts                    # apiFetch wrapper: attaches the Supabase JWT to every backend call, signs out on 401
│   │   ├── queryApi.ts               # Calls the backend /query endpoint through apiFetch, sends the chosen model
│   │   ├── allowedModels.ts          # Asks /health which models are allowed, keeps the chosen model for the tab (sessionStorage)
│   │   ├── chatStore.ts              # Chat state: chats, groups, messages, saved in Supabase
│   │   ├── parseAnswer.ts            # Turns answer text into paragraph and list blocks
│   │   ├── chatApi.ts                # All Supabase calls for chat history (chats, messages, groups)
│   │   ├── dates.ts                  # clockTimeOf: saved timestamp to HH:MM for the bubbles
│   │   ├── sources.ts                # Referenced documents helpers (list from messages, filename split, access labels)
│   │   ├── role.ts                   # roleFrom(session): reads app_metadata.role, unknown values become employee
│   │   └── routes.ts                 # VIEW_PATHS: the URL of each page (/, /all, /upload, /audit)
│   │   ├── ui.ts                     # Shared Tailwind class strings 
│   ├── pages/
│   │   ├── SignIn.tsx                # Sign-in page, Supabase Auth email/password
│   │   ├── Chat.tsx                  # Signed-in view: sidebar, top bar, chat area, documents panel
│   │   ├── NotFound.tsx              # 404 page, shown for any URL not in the route table
│   │   ├── Forbidden.tsx             # 403 page, shown when a non-admin opens /upload or /audit
│   │   └── ...                      
│   ├── types/
│   │   └── chat.ts                   # Shared chat types (roles, views, models, messages)
│   ├── App.tsx                       # Switches between SignIn and Chat based on Supabase session state
│   ├── index.css                     # global stylesheet & theme tokens (app-* colors, text sizes, shadows)
│   └── main.tsx
├── .env.example                      # Template for required env vars
├── index.html                        # Default tab title "Sign In | Sentra"
├── vite.config.ts                    # includes @tailwindcss/vite (Tailwind v4, CSS-first, no config file)
└── package.json
```
```
├── backend/                          # FastAPI app
│   ├── .env.example                  # Template for required env vars
│   ├── config.py                     # Loads env vars, validates ACCESS_MODEL, works out which models are allowed
│   ├── access.py                     # Works out the access label from the cited chunks
│   ├── main.py                       # FastAPI app: /health and /query, Model A/B/C logic
│   ├── prompts.py                    # Builds the LLM prompt, holds the fixed no-content reply, appends sources
│   ├── ingest.py                     # Ingestion: PDF -> chunks -> embeddings -> Supabase
│   ├── parser.py                     # PDF to Markdown: PyMuPDF4LLM text, pdfplumber tables
│   ├── requirements.txt              # Python dependencies (pinned)
│   ├── corpus_manifest.csv           # Doc metadata: filename, doc_id, department, sensitivity_level, title
│   ├── corpus/                       # Source documents (PDF) before ingestion
│   ├── sql/                          # Database setup, run in this order:
│   │   ├── create_tables.sql         #   1. documents and chunks tables
│   │   ├── add_chunk_filename.sql    #   2. chunks.filename column and backfill
│   │   ├── match_chunks.sql          #   3. vector search function
│   │   ├── rls_chunks_policy.sql     #   4. Row-Level Security policy (Model C)
│   │   └── chat_history.sql          #   5. chat_groups, chats and messages, owner-only RLS, triggers, list_chats
│   │   └── add_access_label.sql      #   Existing databases only: adds the access label columns
│   └── test_results/
│       ├── csv_files/                          # Test run outputs (CSV and summary .md per run)
│       │   ├── parser_test/                    # Parser test results
│       │   │   ├── corpus/                     # Results for the 30 corpus PDFs
│       │   │   │   ├── 1_pypdf_vs_4llm/
│       │   │   │   ├── 2_4llm_and_plumber/
│       │   │   │   └── 3_final_parser/
│       │   │   ├── stress/                      # Results for S1 to S6
│       │   │   │   ├── 1_pypdf_vs_4llm/
│       │   │   │   ├── 2_4llm_and_plumber/
│       │   │   │   └── 3_final_parser/
│       │   │   ├── README.md                    # Parser decision and limits
│       │   │   └── COMPARISON.md                # What each method fixed
│       │   └── ...
│       └── test_scripts/                        # Test runners
│           ├── parser_test/                     # Parser test scripts
│           │   ├── stress/                      # S1 to S6 stress PDFs
│           │   ├── run_pypdf_and_4llm.py
│           │   ├── run_4llm_and_plumber.py
│           │   ├── run_final_parser.py          # Runs parser.py to fix leftover typo
│           │   └── shared_paths.py              # Folder paths used by the scripts
│           ├── get_tokens.sh                    # Fetches fresh JWTs for all 4 test roles
│           ├── sentra_test_common.py            # Section 5A matrix, token checks, retries, output writing
│           ├── validate_model_switch.py         # 4 roles x 3 models x 3 queries, plus gate rows
│           └── ...
├── docs/
│   ├── Scoping_Document.pdf
│   ├── diagrams/
│   ├── api/                          # OpenAPI & Postman Collections
│   └── reports/                      # Progress reports
├── screenshots/                      # UI preview
├── README.md                         # Home
├── SETUP.md
├── API_REFERENCE.md
├── ARCHITECTURE.md
├── TESTING.md
└── DECISIONS.md
```

---

## 🔍 Query Flow

The frontend's `apiFetch` wrapper attaches the caller's Supabase JWT as `Authorization: Bearer <token>` on every call. 
`CORSMiddleware` on the backend allows this from the configured `FRONTEND_ORIGINS` origin and handles the browser's preflight `OPTIONS` request before the actual call below.

What happens on `POST /query`:

```mermaid
flowchart TD
    A["Client sends POST /query with the user's JWT"] --> M["Pick the model: the request's model field, else ACCESS_MODEL<br/>400 if invalid, 403 if Model A is not allowed"]
    M --> B["Embed the question<br/>gemini-embedding-001, 768 dims"]
    B --> C{"Model"}
    C -->|"C"| D["Call match_chunks with the user's JWT<br/>Postgres RLS filters rows, top 5"]
    C -->|"B"| E["Verify the token signature, read the role<br/>Call match_chunks with the service key<br/>top 20, FastAPI keeps allowed roles, top 5"]
    C -->|"A"| F["Verify the login only<br/>Call match_chunks with the service key<br/>top 5, no filtering"]
    D --> J{"Any chunks left?"}
    E --> J
    F --> J
    J -->|"No"| K["Return the fixed no-content reply<br/>Gemini is not called"]
    J -->|"Yes"| G["Build the prompt from the chunks"]
    G --> H["Gemini generates the answer"]
    H --> L["Refusals become the exact fixed sentence"]
    L --> N["Work out cited sources and access label"]
    N --> I["Return answer, chunks, sources, access and model_used"]
    K --> I
```

Model C is the design under test: restricted rows are filtered inside the database, so they never reach the backend or the language model.

---

## 🗄️ Database Schema

Five tables in the `public` schema. Two hold the documents and are created by `create_tables.sql` and `add_chunk_filename.sql`. Three hold the chat history and are created by `chat_history.sql`. The two groups follow different access rules: documents are filtered **by role**, chat history is filtered **by owner**.

```mermaid
erDiagram
    documents ||--o{ chunks : "document_id (on delete cascade)"
    auth_users ||--o{ chat_groups : "user_id (on delete cascade)"
    auth_users ||--o{ chats : "user_id (on delete cascade)"
    auth_users ||--o{ messages : "user_id (on delete cascade)"
    chat_groups |o--o{ chats : "group_id (on delete set null)"
    chats ||--o{ messages : "chat_id (on delete cascade)"
```

`auth_users` is Supabase's own `auth.users` table.

### Document tables

**`documents`**: one row per ingested file.

| Column | Type | Notes |
|---|---|---|
| `id` | `uuid` | Primary key, generated. |
| `filename` | `text` | Required. |
| `uploaded_by` | `text` | Optional. |
| `role` | `text` | Required. Department tag. |
| `created_at` | `timestamp` | Defaults to `now()`. |

**`chunks`**: one row per chunk of text, with its embedding.

| Column | Type | Notes |
|---|---|---|
| `id` | `uuid` | Primary key, generated. |
| `document_id` | `uuid` | The parent `documents` row. Deleting a document deletes its chunks (`on delete cascade`). |
| `content` | `text` | Required. The chunk text. |
| `role` | `text` | Required. Same tag as the parent document. |
| `embedding` | `vector(768)` | `gemini-embedding-001`, truncated to 768 dimensions. |
| `filename` | `text` | Copied from the document so it falls under the chunk's RLS policy. |
| `created_at` | `timestamp` | Defaults to `now()`. |
| `embedding_model` | `text` | The model that created the embedding. |

Every chunk carries one of four tags in `role`: `admin`, `hr`, `legal` or `public`. The manifest's `department` column becomes this value.

### Chat history tables

**`chat_groups`**: folders a person creates to organise their chats.

| Column | Type | Notes |
|---|---|---|
| `id` | `uuid` | Primary key, generated. |
| `user_id` | `uuid` | The owner. Defaults to `auth.uid()`. References `auth.users` (`on delete cascade`). |
| `name` | `text` | Required, 1 to 60 characters. Unique per person, ignoring capitals and outer spaces. |
| `created_at` | `timestamptz` | Defaults to `now()`. |

**`chats`**: one row per conversation.

| Column | Type | Notes |
|---|---|---|
| `id` | `uuid` | Primary key, generated. |
| `user_id` | `uuid` | The owner. Defaults to `auth.uid()`. References `auth.users` (`on delete cascade`). |
| `group_id` | `uuid` | Optional. `null` means "Uncategorized". Deleting a group sets this to `null`; it does not delete the chats. |
| `title` | `text` | Required, 1 to 80 characters. |
| `pinned` | `boolean` | Defaults to `false`. A pinned chat keeps its `group_id`. |
| `created_at` | `timestamptz` | Defaults to `now()`. |
| `updated_at` | `timestamptz` | Last activity. Raised when a message is saved and when the chat is moved to a group. Rename and pin do not change it. |

**`messages`**: one row per question and answer pair.

| Column | Type | Notes |
|---|---|---|
| `id` | `uuid` | Primary key, generated. |
| `chat_id` | `uuid` | The parent `chats` row. Deleting a chat deletes its messages (`on delete cascade`). |
| `user_id` | `uuid` | The owner. Defaults to `auth.uid()`. References `auth.users` (`on delete cascade`). |
| `question` | `text` | Required, at most 2000 characters (same limit as the backend and frontend). |
| `answer` | `text` | Required. A message is saved only once its answer has arrived. |
| `sources` | `text[]` | Source filenames. Defaults to an empty array. No chunk content is stored. |
| `access` | `text` | Who can view the cited files: `all`, `hr`, `legal` or `admin`. `null` for refusals and older messages. |
| `source_access` | `jsonb` | The same level for each cited file, keyed by filename. Defaults to an empty object. |
| `model` | `text` | Required. `A`, `B` or `C`. |
| `role` | `text` | The role at that moment (`admin`, `hr`, `legal` or `employee`). Filled in by the database from the JWT `app_metadata`, never sent by the app. |
| `asked_at` | `timestamptz` | Required. Set by the app when the question is sent. |
| `answered_at` | `timestamptz` | Defaults to `now()`. |
| `edited_at` | `timestamptz` | Optional. Set by the database when a message is edited. |

**Indexes** (chat history): `chats (user_id, updated_at desc, id desc)` for the sidebar and the All chats page, `chats (group_id)`, `messages (chat_id, asked_at)` for opening a chat, and a unique index on `chat_groups (user_id, lower(btrim(name)))`.

**Triggers** (on `messages`)

| Trigger | When | What it does |
|---|---|---|
| `messages_touch_chat` | After insert | Sets the parent chat's `updated_at` to `now()`, so the chat moves to the top. |
| `messages_stamp_edit` | Before update | Re-stamps `role` from the JWT and sets `edited_at`, so an edit cannot forge either. |

### Row-Level Security

| Table | RLS | Policy |
|---|---|---|
| `chunks` | On | `role_based_chunk_access` (SELECT, `authenticated`): a row is visible if its `role` is `public`, equals the caller's role, or the caller is `admin`. The caller's role comes from `app_metadata.role` in the JWT. |
| `documents` | On | None on purpose. Public clients get no rows; only the service key can read or write it. |
| `chat_groups` | On | `own_chat_groups` (ALL, `authenticated`): `user_id` must equal `auth.uid()`. |
| `chats` | On | `own_chats` (ALL, `authenticated`): `user_id` must equal `auth.uid()`, and a chat can only be placed in a group the same person owns. |
| `messages` | On | `own_messages` (ALL, `authenticated`): `user_id` must equal `auth.uid()`, and a message can only be added to a chat the same person owns. |

The three chat policies have no Admin exception. Admin sees only their own chat history.

### Functions

**`match_chunks(query_embedding, match_count)`** returns the nearest chunks by cosine distance, with `id`, `document_id`, `content`, `role`, `filename` and `similarity`. It runs as the caller (no `SECURITY DEFINER`), so RLS applies whenever it is called with a user's JWT.

**`list_chats(term, page_size, after_updated_at, after_id, only_pinned, only_group, only_ungrouped)`** powers the All chats page. It returns `id`, `group_id`, `title`, `pinned`, `created_at` and `updated_at`, newest first. `term` matches the title, a question or an answer, as literal text. Paging is keyset based (pass the `updated_at` and `id` of the last row received) and a page holds at most 100 rows. It also runs as the caller, so a person only ever finds their own chats. Execute is granted to `authenticated` only.

### Privileges

| Role | `documents` | `chunks` | `chat_groups`, `chats` | `messages` |
|---|---|---|---|---|
| `anon` | None | None | None | None |
| `authenticated` | None | `SELECT`, filtered by the RLS policy | `SELECT`, `INSERT`, `UPDATE`, `DELETE`, own rows only | `SELECT`, `INSERT`, `DELETE`, own rows only. `UPDATE` only on `question`, `answer`, `sources`, `model`, `answered_at` and `edited_at` |
| `service_role` | Full access | Full access | Not used | Not used |

`service_role` is used by `ingest.py` and by Models A and B. It bypasses RLS, so its key must never reach the browser, and it is set only on servers where Model A or B can be selected. It is not used for chat history, which runs on the signed-in person's own JWT.

On `messages`, the `id`, `chat_id`, `user_id` and `asked_at` columns can never be changed after insert.

---

## 🔀 Model A / B / C

The same code runs in three configurations, chosen for each request by the `model` field (`ACCESS_MODEL` is the default). Only the layer that enforces access changes.

| | Model A | Model B | Model C (default) |
|---|---|---|---|
| Purpose | Worst-case baseline (dev, or switched on with `ALLOW_MODEL_A`) | Application-layer authorization | Retrieval-layer authorization (Sentra) |
| Key used for the database call | Service key | Service key | User's own JWT |
| Who enforces access | Nobody | FastAPI, after retrieval | Postgres RLS, inside the search |
| Role read from | Not used (the login is still verified) | JWT `app_metadata.role`, signature and expiry verified in FastAPI (ES256, public keys cached) | JWT, verified by Supabase |
| Chunks fetched, returned | 5, 5 | 20, up to 5 | 5, always 5 at demo scale (no vector index)|
| Do restricted rows reach the backend? | Yes | Yes, then dropped | No |
| Extra requirement | `SUPABASE_SERVICE_KEY` | `SUPABASE_SERVICE_KEY` | None |

Model A is refused with a `403` unless `APP_ENV=dev` or `ALLOW_MODEL_A=true`. `GET /health` lists the models allowed right now, and the chat picker shows exactly those.

The prompt and the generation model are identical in all three. 
Model B verifies the token signature so a forged token cannot claim a role, which keeps the comparison with Model C fair. See [Decisions](./DECISIONS.md).

---

## ☁️ OCI Deployment (planned)

| Part | Where | What it does |
|------|-------|--------------|
| Frontend | Nginx container on an OCI Compute VM | Serves the built React app. |
| Backend | FastAPI in a Docker container on the same VM | Handles API requests, behind Nginx. |
| Compute VM | Private subnet, no public IP | Runs both containers with Docker. |
| Entry point | OCI Load Balancer (L7, HTTPS), public subnet | Only public component, forwards traffic to Nginx on the VM. |
| Network | One VCN with a public and a private subnet | Separates the load balancer from the VM. |
| Internet Gateway | VCN, public subnet | Lets internet traffic reach the load balancer. |
| NAT Gateway | VCN, private subnet | Lets the VM make outbound calls only, such as Supabase and Gemini. |
| Service Gateway | VCN, private subnet | Private route from the VM to Object Storage and Vault, never over the internet. |
| Route tables and security rules | VCN | Control what can talk to what, for example the load balancer reaches the VM only on the app port. |
| Database and auth | Supabase (external managed service) | Stores users, vectors and metadata, and issues JWTs. |
| LLM and embeddings | Google AI Studio, Gemini (external managed service) | Generates embeddings and answers. |
| Raw document storage | OCI Object Storage (private bucket) | Stores uploaded documents. |
| Secrets | OCI Vault | Holds API keys and credentials so they stay out of code and images. |
| Isolation and access | Compartments and IAM policies | Separate Sentra resources and give each one least-privilege access. |
| Preventive guardrails | Security Zone on the Sentra compartment | Blocks risky settings, such as a public bucket. |
| Monitoring | Cloud Guard | Watches the tenancy for misconfigurations and suspicious activity. |

---

## 🌿 Branch Strategy

| Branch | Purpose |
|---|---|
| `main` | Stable and protected: PR only |
| `dev` | Active development branch, local changes |
| `feature/*` | For isolated feature work |
| `vercel` | Hosting demo version only |

**Workflow:** small changes go directly to `dev`, larger features use a `feat/*` branch merged into `dev` by PR. `dev` is then merged into `main` and cherry-picked to `vercel`, keeping the hosted demo in sync.
---
