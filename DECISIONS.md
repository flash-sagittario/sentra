[🏠 Home](./README.md) · [⚙️ Setup](./SETUP.md) · [📡 API Reference](./API_REFERENCE.md) · [🏗️ Architecture](./ARCHITECTURE.md) · [🧪 Testing](./TESTING.md) · [📝 Decisions](./DECISIONS.md)

---

# Design Decisions

[Access control](#access-control) · [Retrieval and answers](#retrieval-and-answers) · [Ingestion and corpus](#ingestion-and-corpus) · [Chat history](#chat-history) · [Evaluation](#evaluation) · [Known limitations](#known-limitations) · [Future work](#future-work)

---

## Access control

### Access matrix
Each chunk carries one tag, stored in `chunks.role` (called `department` in the corpus manifest).

| Role | Can read |
|---|---|
| Admin | admin, hr, legal, public |
| HR | hr, public |
| Legal | legal, public |
| Employee | public |

Shared documents (E1 to E8) are tagged `public`, not `employee`, so one rule covers all four roles.

### The role comes from a server-controlled field
Models B and C read the role from `app_metadata`, which users cannot edit. Otherwise a user could grant themselves any role.

### Access model is chosen per request, and Model A is gated
`/query` takes an optional `model` field (`"A"`, `"B"` or `"C"`, exact capitals) and returns `model_used`. This lets the three models be compared without restarting the server.

- Without the field, the server uses `ACCESS_MODEL` (default C). The chat picker ignores this setting and starts on C in every new tab.
- Model A needs `APP_ENV=dev` or `ALLOW_MODEL_A=true`. Otherwise a request for it gets 403, and the server will not start with it as the default. It always requires a valid login.
- `/health` lists the allowed models, and the picker shows only those.
- B and C are selectable by every user, which suits a generated corpus.
- Each request logs the model and retrieval path.

### Model B verifies the token signature
Model B checks the token's signature and expiry locally, so it does not trust an unverified role claim. No extra Supabase round trip keeps the latency comparison with C fair (RQ4). Model A also verifies the token but ignores the role.

### CORS uses an explicit allowlist
Allowed origins come from `FRONTEND_ORIGINS` (comma-separated), never `*`, so other websites cannot call the API from a user's browser. Deployment only needs the frontend URL added to this variable.

### Access label on answers
Each answer shows who can open the documents it cited. The backend computes it from the chunk tags, so the browser does not decide it.

| Cited files | Label | Who can view |
|---|---|---|
| Public only | all roles | Everyone |
| HR, with or without public | hr | Admin, HR |
| Legal, with or without public | legal | Admin, Legal |
| Admin, or both HR and Legal | admin | Admin |

- Refusals have no label, so restricted and unanswerable questions still look the same.
- If the model does not report which files it used, all retrieved files count. The label can then be stricter than needed, never looser for those files.
- Clicking the label tints every file in the chat that the same people can open. Closing the side panel clears the tint.

---

## Retrieval and answers

### Embeddings: `gemini-embedding-001`
Replaces the retired `text-embedding-004`. Output is truncated to 768 dimensions (MRL) to match the `pgvector` column, with separate task types for documents and queries.

### One generation model, no fallback
`gemini-3.5-flash-lite` answers for all three models, so authorization is the only variable. A Groq fallback was dropped to avoid a second SDK and key.

### Restricted and unanswerable questions get the same response
Both get the same status, shape and refusal sentence, because a distinct "access denied" would confirm that restricted content exists (FR-6, FR-15).

The code guarantees the sentence, which is held in one backend constant. With no chunks, the backend returns it without calling the model. An empty reply, or extra words around a refusal, is replaced with the exact sentence.

### No similarity cutoff for "no content"
Search always returns the closest permitted chunks, even for unrelated questions. A score cutoff was measured and rejected: real questions scored about 0.65 to 0.75 and unrelated ones 0.65 to 0.70. The model judges relevance instead. Repeat the measurement if the corpus or chunking changes.

### Partial answers are allowed
The model refuses only when the context does not address the question at all, and must not mention what is missing (FR-15). The stricter earlier rule over-refused valid partial matches. In W5.5 (#30), passes rose from 118 to 124 after the change.

### Question length limit: 2000 characters
`/query` rejects longer questions (counted after trimming) with HTTP 422, before any Gemini call.

- `gemini-embedding-001` silently truncates input beyond 2048 tokens, which would retrieve the wrong chunks without warning. 2000 characters stays safely below that.
- The composer keeps over-long text, shows a counter and disables Send. The database applies the same limit to `messages.question`.

### Chunk content stays in the `/query` response for now
The UI does not show it, but the evaluation metrics (Section 5D) are computed from it. Revisit once audit logging (FR-10) exists, then return content only with non-refusal answers.

---

## Ingestion and corpus

### PDF parser: PyMuPDF4LLM with pdfplumber
PyMuPDF4LLM handles text and headings, and pdfplumber handles bordered tables. A pdfplumber table is used only if both read the same characters. OCR is off. PyMuPDF4LLM alone split wrapped rows and broke some tables. See the [parser README](./backend/test_results/csv_files/parser_test/README.md) and [comparison](./backend/test_results/csv_files/parser_test/COMPARISON.md).

- Pages are joined before chunking, so a section keeps its "title > section" label across pages. Headers and footers are removed.
- Tables continuing onto the next page are rejoined when columns match, and each piece repeats the column names.
- **Licence:** PyMuPDF and PyMuPDF4LLM are offered under AGPL or commercial terms. Sentra is licensed under AGPL-3.0 (see [README](./README.md)). In `pymupdf_layout` 2.x the layout code is part of PyMuPDF.

### Chunk size is counted in characters
800 characters with 100 overlap (roughly 200 tokens). Changing it means re-ingesting and rerunning the tests.

### Adding a document
1. Use a PDF (FR-8) and pick its tag: `admin`, `hr`, `legal` or `public`.
2. Add its filename and `department` to `backend/corpus_manifest.csv`.
3. Run ingestion, then update the chunk counts for the Section 5D results:
   ```sql
   select role, count(*) from chunks group by role order by role;
   ```
4. Rerun the access-control tests (see [TESTING.md](./TESTING.md)) if what a role can retrieve has changed.

---

## Chat history

Stored in `chat_groups`, `chats` and `messages` (`backend/sql/chat_history.sql`).

### Private to its owner, including from Admin
RLS limits every row to its owner, because questions can be sensitive even when the documents are not. Chats and messages can only be attached to the owner's own groups and chats.

### The service key is never used
The browser uses the user's own token, so the database enforces ownership under every access model. The service key would bypass RLS.

### Stored data
- A message holds the question, answer, source filenames, the access label of the answer and of each file, model and role. Chunk content is not saved, to keep restricted text out of a second table.
- The database stamps the role from the token, so a browser cannot forge it. A user without a role cannot save messages (see [SETUP.md](./SETUP.md)).
- The browser can edit only a message's content fields, not its ID, owner, chat or role. The `anon` role has no access.

### Deletion is permanent
Deleting a chat or an Auth user also deletes the related messages. Deleting a group only moves its chats to "Uncategorized".

### Search
`list_chats` runs with the caller's rights, so RLS applies. It matches text literally (`%` and `_` have no special meaning) and uses keyset paging, capped at 100 per page.

---

## Evaluation

### Precision@5, with chunk counts per domain
Document lengths are uneven (Public has about twice the pages of Admin or Legal), so precision is fixed at the top 5 chunks and chunk counts are reported beside it.

### E1 was left at 4 pages
Longer handbooks are realistic, and splitting or trimming meant reopening a reviewed file. The imbalance will be noted in the report's threats to validity.

---

## Known limitations

**Parsing and retrieval**
- Borderless tables are flattened, a page break can split a paragraph, and partly scanned or multi-column PDFs are not handled.
- Exact codes, such as document IDs, search poorly.
- The prompt does not allow tables in answers.

**Access and security**
- Any signed-in user can pick any allowed model. A real deployment should restrict this, and use Model A only with generated data.
- Anyone with Supabase dashboard access or the secret key can read chats. Chat text is not encrypted per user.
- Saved answers are snapshots, so they remain visible to their owner after a role is lowered.
- Role-based field or chunk encryption is not implemented.
- Re-tagging is manual (manifest, delete rows, re-ingest). New answers get the new label, but saved answers keep their old one.
- The browser saves the label, so owners could alter their own. It grants no access.

**Evaluation**
- With only 30 documents, uneven lengths affect cross-role precision comparisons.
- Model B can return fewer than 5 chunks, which affects its Precision@5 comparison with C.
- Partial answers depend on the model's judgment, tested only on the W5.5 questions.
- No statistical significance testing (out of scope, Scoping Document Section 11).

**Cost and scale**
- Every unrelated question still costs a generation call.
- Chat search has no index and will slow as history grows.

---

## Future work

- A reranker or a found/not-found flag for detecting "no content".
- A server setting to limit selectable models.
- Role-based field or chunk encryption.
- Soft delete and a search index for chat history.
- Token-based chunk sizing, if the corpus gains code, dense tables or non-English text.
