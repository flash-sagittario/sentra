[🏠 Home](./README.md) · [⚙️ Setup](./SETUP.md) · [📡 API Reference](./API_REFERENCE.md) · [🏗️ Architecture](./ARCHITECTURE.md) · [🧪 Testing](./TESTING.md) · [📝 Decisions](./DECISIONS.md)

---

# ⚙️ Setup Guide

How to run Sentra locally: the FastAPI backend, the Supabase database (documents and chat history), and the test scripts.

---

## 📋 Prerequisites

| Requirement | Notes |
|---|---|
| Python | 3.11 or newer (developed on 3.12). |
| Node.js | 24 LTS (developed on 24.18). Only needed for the frontend. |
| Supabase project | Postgres with the `pgvector` extension enabled. |
| Google AI Studio API key | Used for embeddings and answer generation. |
| Git Bash (Windows) | The helper scripts are shell scripts. |

---

## 🔑 Environment Variables

Copy the template and fill in your own values:

```bash
cd backend
cp .env.example .env
```

| Variable | Required | Purpose |
|---|---|---|
| `SUPABASE_URL` | Yes | Your Supabase project URL. |
| `SUPABASE_KEY` | Yes | The publishable key (`sb_publishable_...`). Model C uses it together with the caller's own JWT. |
| `SUPABASE_SERVICE_KEY` | Ingestion, Model A and B | The secret key (`sb_secret_...`, formerly called the service role key). It bypasses RLS, so keep it secret, never commit it, never expose it to the browser, and set it only on servers where Model A or B can be selected. |
| `GEMINI_API_KEY` | Yes | Google AI Studio key. |
| `GEMINI_MODEL` | Yes | Generation model. Currently `gemini-3.5-flash-lite`. The server will not start without it. |
| `ACCESS_MODEL` | No | `A`, `B` or `C`. The model for a request that sends no `model`. Blank or missing means `C`. |
| `APP_ENV` | No | `dev` makes Model A available. Anything else, or unset, counts as not dev. |
| `ALLOW_MODEL_A` | No | `true` allows Model A outside dev. Unset, or any other value, keeps it blocked there. |
| `FRONTEND_ORIGINS` | No | Comma-separated list of origins allowed to call the API from a browser (CORS). Defaults to `http://localhost:5173`. |

Example `.env`:

```
SUPABASE_URL=https://<project-ref>.supabase.co
SUPABASE_KEY=sb_publishable_...
SUPABASE_SERVICE_KEY=sb_secret_...
GEMINI_API_KEY=<your-key>
GEMINI_MODEL=gemini-3.5-flash-lite
ACCESS_MODEL=C
APP_ENV=dev
ALLOW_MODEL_A=
FRONTEND_ORIGINS=http://localhost:5173
```

`.env` is ignored by git. Only `.env.example` is committed.

> **Chat history needs no extra variables.** It is read and written with the signed-in user's own JWT and the publishable key. The service key is never used for it, so even Admin cannot read other people's chats.

---

## 📦 Install Dependencies

Create a virtual environment and install the packages. Do this before ingesting anything.

```bash
cd backend
python -m venv venv
source venv/Scripts/activate      # Windows (Git Bash)
# source venv/bin/activate        # macOS / Linux
pip install -r requirements.txt
# or:
python -m pip install -r requirements.txt
```

Your prompt should now start with `(venv)`. Check that Python comes from the venv:

```bash
which python
```

Expected: a path ending in `venv/Scripts/python` (or `venv/bin/python`).

---

## 🗄️ Database Setup

1. In the Supabase dashboard, enable the `vector` extension (Database, Extensions).
2. Open the SQL editor and run the files in `backend/sql/` **in this order**:

   | Order | File | What it does |
   |---|---|---|
   | 1 | `create_tables.sql` | Creates `documents` and `chunks`, turns RLS on for both, and grants the roles the access they need. |
   | 2 | `add_chunk_filename.sql` | Adds `chunks.filename` and backfills existing rows. |
   | 3 | `match_chunks.sql` | Creates the vector search function used by `/query`. |
   | 4 | `rls_chunks_policy.sql` | Creates the Row-Level Security policy on `chunks` (Model C). |
   | 5 | `chat_history.sql` | Creates `chat_groups`, `chats` and `messages` with owner-only RLS, two triggers, and the `list_chats` search function. |

   Then add the column that `ingest.py` uses to record the embedding model:

   ```sql
   alter table public.chunks add column if not exists embedding_model text;
   ```

   `reingest.sql` is not part of a fresh setup. It was used once to back up and replace the old chunks.

      **Already set up before the access label was added?** Run `add_access_label.sql` once, before starting the updated app. A fresh setup does not need it, because `chat_history.sql` already creates the columns.

   The chat history tables are separate from the document tables, so nothing needs to be ingested for them. `chat_history.sql` must run after `create_tables.sql` but does not depend on the other files.

3. Create the four demo users (Admin, HR, Legal, Employee) in Supabase Auth. Set each user's `role` in **`app_metadata`**, for example `{"role": "hr"}`. The RLS policy reads the role from there. `user_metadata` is not used for access, because users can edit it.

   **Every user must have a `role` in `app_metadata`.** Chat history stamps that role on each saved message, so saving a message fails for a user without one.

4. Check the roles were set:

   ```sql
   select email, raw_app_meta_data ->> 'role' as role from auth.users order by email;
   ```

5. Ingest the corpus (next section).

Access rules enforced by the RLS policy on documents (Model C):

| Role | Sees |
|---|---|
| Admin | Admin, HR, Legal and public chunks. |
| HR | HR and public chunks. |
| Legal | Legal and public chunks. |
| Employee | Public chunks only. |

Chat history follows a different rule. Roles do not matter here, ownership does:

| Role | Sees in chat history |
|---|---|
| Any role, including Admin | Only their own chats, groups and messages. |

The role saved with each message is filled in by the database from the JWT, so the browser cannot forge it. The reasoning behind these choices is in [DECISIONS.md](./DECISIONS.md).

### Chat history: what to expect

- **There is no sample data.** The old sample messages are gone. After setup the sidebar starts empty, and a chat appears once someone signs in and asks a question.
- **Re-running `chat_history.sql` is safe.** It adds missing columns listed with `add column if not exists`, but does not alter existing columns. Policies, grants, triggers and functions are replaced with the current version.
- **Starting over.** While the tables are empty (or you are happy to lose every saved chat), run:

  ```sql
  drop table public.messages, public.chats, public.chat_groups;
  ```

  then run `chat_history.sql` again.

- **Deleting a chat in the interface is permanent.** There is no soft delete or trash. The chat row is removed from the database, and all of its messages are removed with it. It cannot be undone, and nobody (including Admin) can recover it. Deleting a **group** is different: it only ungroups its chats, which move to "Uncategorized". They are not deleted.
- **Back up before bulk changes.** If you need a safety copy, export the tables from the Supabase Table Editor (CSV) and restore in this order: `chat_groups`, `chats`, `messages`. Keep the `id` columns.
- **Deleting a user deletes their chats.** The chat tables reference `auth.users` with `on delete cascade`. If you delete and recreate a demo user, the new account gets a new ID and the old chats are gone for good. Edit demo users in place instead of recreating them.

### Check the chat history setup

Run these in the SQL editor. RLS must be `true` on all three tables, and each table must have one policy:

```sql
select tablename, rowsecurity from pg_tables
where schemaname = 'public' and tablename in ('chat_groups', 'chats', 'messages');

select tablename, policyname, cmd from pg_policies
where schemaname = 'public' and tablename in ('chat_groups', 'chats', 'messages');
```

Then test the privacy rule by hand: sign in as HR and ask a question, so a chat is created. Sign out and sign in as Admin. The HR chat must **not** appear.

---

## 📥 Ingest the Corpus

Only **PDF** files are supported (Scoping Document FR-8).

1. Place the PDFs in `backend/corpus/`.
2. List each one in `backend/corpus_manifest.csv`. The `department` column must be exactly `admin`, `hr`, `legal` or `public`, in lowercase. A typo ingests without error, but no role except Admin will ever retrieve those chunks.
3. Make sure `SUPABASE_SERVICE_KEY` is set in `.env`. Ingestion writes to `documents` and `chunks`, which public clients cannot insert into.
4. Run:

```bash
cd backend
python ingest.py
```

`parser.py` (PyMuPDF4LLM for text, pdfplumber for bordered tables) turns each PDF into Markdown. `chunker.py` splits it by heading, then by size (800 characters, 100 overlap), and starts each chunk with "title > section". Long tables are split between rows and repeat their column names. Chunks are embedded with `gemini-embedding-001` (768 dimensions) and stored with their `role`, `filename` and `embedding_model`.

**PDF format:** use text PDFs with numbered headings (`1.0`, `1.1`) and bordered tables. Scanned pages, borderless tables and multi-column pages are not handled. See [Chunking Tests](./TESTING.md#️-chunking-tests).

**Re-ingesting:** files already listed in `documents` are skipped. To re-ingest a document, delete its rows first, then run `ingest.py` again:

```sql
delete from chunks where filename = '<file>.pdf';
delete from documents where filename = '<file>.pdf';
```

Check the result:

```sql
select role, count(*) from chunks group by role order by role;
```

The 30-document corpus gives 129 chunks: admin 17, hr 31, legal 22, public 59.

---

## 🚀 Run the Backend

Make sure the venv is active (your prompt starts with `(venv)`), then:

```bash
cd backend
source venv/Scripts/activate      # Windows (Git Bash), skip if already active
# source venv/bin/activate        # macOS / Linux
uvicorn main:app --reload
# or:
python -m uvicorn main:app --reload
```

---

## 🖥️ Run the Frontend

Install dependencies:

```bash
cd frontend
npm install
# or:
npm ci
```

Copy the template and reuse the same project's values already in `backend/.env`:

```bash
cp .env.example .env
```

| Variable | Required | Purpose |
|---|---|---|
| `VITE_SUPABASE_URL` | Yes | Same value as backend's `SUPABASE_URL`. |
| `VITE_SUPABASE_KEY` | Yes | Same value as backend's `SUPABASE_KEY` (the publishable key). Never the service key, it must not reach the browser. |
| `VITE_API_URL` | Yes | The backend's base URL, `http://localhost:8000`. Used by `src/lib/api.ts` to call `/query`. |

```
VITE_SUPABASE_URL=https://<project-ref>.supabase.co
VITE_SUPABASE_KEY=sb_publishable_...
VITE_API_URL=http://localhost:8000
```

`.env` is ignored by git, same as the backend's.

Run the dev server:

```bash
npm run dev
```

Sign in at the printed local URL with any of the four demo accounts (see [README](./README.md)). The sidebar starts empty. Ask a question and the chat is saved to your account.

---

## 🔐 Get Test Tokens

The script calls `python`, so the venv must be active in this terminal (your prompt starts with `(venv)`). A new terminal tab starts without it.

The demo accounts are listed in the [README](./README.md). This script logs in as all four roles and exports a token for each:

```bash
cd backend
source test_results/test_scripts/get_tokens.sh
```

It prints `ADMIN_JWT set`, `HR_JWT set`, `LEGAL_JWT set` and `EMPLOYEE_JWT set`. Tokens expire after one hour, so run it again when you get a 401.

---

## 🧪 Try a Query

```bash
curl -X POST http://localhost:8000/query \
  -H "Authorization: Bearer $HR_JWT" \
  -H "Content-Type: application/json" \
  -d '{"query": "What disciplinary action was recommended in case 2026-014?"}'
```

Expected: an answer about the recommended termination, with `H3_conduct_investigation_summary.pdf` listed as the source.

Send the same request with `$EMPLOYEE_JWT`. Expected: `I could not find this in the documents available to your role.` and only `public` chunks in the response.

Add `"model": "B"` to the request body to send the same question through Model B.

---

## 🔀 Switch Between Model A, B and C

The model is chosen for each request: the picker in the chat UI sends it, and an API call sets it with the `model` field (`"A"`, `"B"` or `"C"`, exact capitals). `ACCESS_MODEL` in `.env` is only the default for a request that sends none.

| Model | Behavior | Extra requirement |
|---|---|---|
| A | No access control. Development baseline only. | `SUPABASE_SERVICE_KEY`. |
| B | Application-layer filter in FastAPI. | `SUPABASE_SERVICE_KEY`. |
| C | Retrieval-layer enforcement through Postgres RLS. | None. Default. |

Model A is allowed only when `APP_ENV=dev` or `ALLOW_MODEL_A=true`. Otherwise `/query` returns `403` and the picker does not list it. `GET /health` lists the models allowed right now. The server refuses to start if `ACCESS_MODEL=A` and A is not allowed. Model A still requires a valid login. Changes to `.env` need a server restart, because `--reload` only watches `.py` files.

The same prompt and the same generation model are used for all three, so differences in results come from the authorization layer. The model switch affects document retrieval only. Chat history is always protected by its own RLS policies, whichever model is active, and each saved message records which model (A, B or C) answered it.

---

## 🛠️ Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `Python was not found; run without arguments to install from the Microsoft Store`, followed by empty JWT warnings. | The venv is not active in this terminal, so `python` can resolve to the Microsoft Store stub. Older versions of `get_tokens.sh` called `python3`, which a Windows venv does not provide. | Run `source venv/Scripts/activate` in `backend/`, check `which python`, then rerun the script. |
| `bash: .../venv/Scripts/pip: Permission denied`. | The `pip` launcher file is blocked on this machine (for example, Smart App Control has blocked part of this app). | Use `python -m pip` instead of `pip`. |
| `ModuleNotFoundError` when starting the server. | The packages went into the wrong Python. | Activate the venv, check `which python`, then run `python -m pip install -r requirements.txt`. |
| The server stops at start with `ACCESS_MODEL=A is not allowed here`. | The default model is A, but A is not allowed (`APP_ENV` is not `dev` and `ALLOW_MODEL_A` is not `true`). | Set `APP_ENV=dev` or `ALLOW_MODEL_A=true`, or choose `B` or `C` as `ACCESS_MODEL`, then restart. |
| `403` with `Model not available`, or Model A is missing from the picker. | Model A is not allowed on this server. | Set `APP_ENV=dev` or `ALLOW_MODEL_A=true` in `.env` and restart the server. |
| Saving a chat message fails with `null value in column "role"`. | The signed-in user has no `role` in `app_metadata`. | Set it in Supabase Auth, then sign out and in again so the JWT refreshes. |
| "A group with that name already exists." (error code `23505`). | Group names are unique per person, ignoring capitals and outer spaces. | Expected. Choose another name. |
| `permission denied for table chats` (or `chat_groups`, `messages`). | `chat_history.sql` was not run, or it stopped before the grants. | Run it again. It is safe to re-run. |
| `relation "public.chats" does not exist`. | `chat_history.sql` was not run. | Run it in the SQL editor. |
| "Could not load this chat" after an update. | The `access` and `source_access` columns may be missing from `messages`. | Run `add_access_label.sql` in the SQL editor, then refresh. |
| The sidebar is empty after sign-in. | There is no sample data any more. | Expected. Ask a question to create a chat. |
| Admin cannot see another user's chat. | Chat history is owner-only by design. | Expected. Not a bug. |
| Ingestion fails with `Could not find the 'embedding_model' column`. | The column is missing from `chunks`. | Run the `alter table` statement in [Database Setup](#️-database-setup), then run `ingest.py` again. |
| `FAILED to load ...: no readable text (scanned or empty PDF)`. | The PDF has no selectable text. | Use a text PDF. Scanned pages are not supported. |

## 🪟 New Windows Machine Notes

- Install Git, Node 24.x and Python 3.12.x before cloning.
- Clone into a dedicated folder such as `D:\sentra`, never into the root of a drive.
- Git for Windows 2.56 and later shows `UCRT64` in the prompt instead of `MINGW64`. This is normal.
- Copy the `.env` files from a secure backup, never through git, email or chat.
- Do not delete and recreate the demo users on a database that holds chats you want to keep. Their chats are deleted with them.

---
