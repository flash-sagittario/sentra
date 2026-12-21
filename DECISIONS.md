[🏠 Home](./README.md) · [⚙️ Setup](./SETUP.md) · [📡 API Reference](./API_REFERENCE.md) · [🏗️ Architecture](./ARCHITECTURE.md) · [🧪 Testing](./TESTING.md) · [📝 Decisions](./DECISIONS.md)

---

## Design Decisions

### Embeddings: `gemini-embedding-001` (replaces `text-embedding-004`)
`text-embedding-004` was retired January 14, 2026. Replaced with `gemini-embedding-001`, output truncated to 768 dimensions via Matryoshka Representation Learning (MRL) to match the existing `pgvector` column type. Task-type flags (`RETRIEVAL_DOCUMENT` on ingestion, `RETRIEVAL_QUERY` on query calls) are set on the respective API calls.

## Question length limit (2000 characters)

**Decision:** The `/query` endpoint rejects questions longer than 2000 characters (counted after trimming spaces) with HTTP 422 and a readable message. The chat composer shows the same limit: a counter and a notice appear only when the text goes over, and Send is disabled until the text is shortened.

**Reason:**
- The question is embedded with `gemini-embedding-001`, which accepts at most 2048 tokens per input and silently cuts off anything beyond that. A silently shortened question would retrieve the wrong chunks without any warning.
- 2000 characters stays under that limit even for symbol-heavy or non-English text, and is far more than a normal document question needs. Longer text also makes retrieval worse, so a higher limit would give no benefit.
- The limit is enforced in the backend, so it still holds if the frontend is bypassed. The check runs before the embedding call, so a rejected question uses no Gemini quota.
- The composer used to cut pasted text at 1000 characters with no message. It now keeps the text and tells the person to shorten it.
- The saved chat history repeats the same limit as a database check on `messages.question`, so the frontend, the backend and the database stay in step.

---

### Shared documents are tagged `public`, not `employee`
Section 5A's access matrix grants HR, Legal, and Admin access to general documents in addition to their own department. Only Employee is restricted to public documents alone. Tagging the shared document set (E1 to E8) as `employee` would scope them to the Employee role only, blocking the other three roles unless an exception was added. Tagging them `public` lets one simple rule cover all four roles. Caught during corpus manifest review, before it was applied to all 30 documents.

The manifest column is called `department`. In the database, the same value is stored in the `role` column of the `chunks` table.

### Access matrix
Each chunk carries one tag: `admin`, `hr`, `legal` or `public`. What each role can read:

| Role | Can read |
|---|---|
| Admin | admin, hr, legal, public |
| HR | hr, public |
| Legal | legal, public |
| Employee | public |

### The role comes from a server-controlled field
A user's role is read from a field that only the server can change, never from a field the user can edit. Otherwise a user could grant themselves any role. Both Model B and Model C read the role from the same place.

### Access model is chosen per request, and Model A is gated
The request body takes an optional `model` field (`"A"`, `"B"` or `"C"`, exact capitals). Without it, the server uses `ACCESS_MODEL`, which defaults to C. The response returns `model_used`, the model that actually ran. This replaces the earlier design, where the model was fixed when the server started.

**Reason:**
- The three models can be compared without restarting the server, so the evaluation script runs all of them in one pass and the chat UI can switch model live.
- Model A has no access control, so it is available only in development (`APP_ENV=dev`) or when it is switched on explicitly (`ALLOW_MODEL_A=true`). Everywhere else the API refuses it before doing any work, and the server will not start with A as its default in that case.
- Model A still requires a valid login, so switching it on never opens the API to callers who are not signed in.
- `/health` lists the models that are allowed right now, and the picker shows only those. The server setting is the single switch.
- Models B and C are always selectable. This suits a project whose corpus is generated and whose purpose is the comparison. A deployment with real documents should leave Model A off and limit selection to C (see Future Work).
- Each request logs the model and the retrieval path it took, so a test can confirm which path ran.

### CORS: explicit origin allowlist, no wildcard
The API is called directly from a browser (`src/lib/api.ts`), so the backend needs a CORS policy or the browser blocks every request before it's sent. The allowed origin is read from `FRONTEND_ORIGINS`, a comma-separated env var, rather than hardcoded or set to `*`. A wildcard origin would let any website call the API from a signed-in user's browser using their session; an explicit allowlist avoids that while keeping deployment a one-line env change (adding the Vercel URL) rather than a code change.

### Chunk content stays in the /query response for now, deferred until audit logging exists
`chunks[].content` is returned in full on every response, including refusal answers, even though the UI never displays it. This is deliberate rather than an oversight: Section 5D's metrics (Unauthorized Retrieval Rate, Retrieval Leakage, Generation Leakage, Attack Success Rate) are currently computed directly from this field in the live API response, since the audit log table (FR-10) that would otherwise hold this data doesn't exist yet. Stripping it now would remove the evaluation harness's only source of truth for these metrics. Revisit once FR-10's audit logging is built: at that point the evaluation scripts can read from the log instead of the live response, and the response itself can be trimmed, gated to only return chunk content alongside a non-refusal answer, with no loss to Section 5D.

### Model B verifies the token signature
Model B checks the signature and expiry of the login token itself, so it does not trust the role claim inside an unverified token. Verification happens locally instead of through a Supabase call, so Model B does not pay a network round trip that Model C does not. This keeps the latency comparison (RQ4) fair. Model A also verifies the login token, but ignores the role.

### Restricted questions get the same response as empty results
The API does not return a distinct "access denied" message. A question that matches nothing and a question that only matches content the caller cannot see get the same response: the same status, the same shape and the same answer sentence. A distinct denial would itself confirm that restricted content exists. This is a deliberate design choice (FR-6, FR-15).

The refusal sentence lives in one constant in the backend, and the code guarantees it rather than relying on the model to word it. If no chunks remain after filtering, the backend answers with the sentence directly and does not call the model. If the model returns nothing, or adds words around a refusal, the backend still returns the exact sentence. Automated tests check that every no-content and restricted case returns this exact sentence, with no source list and the same response keys.

### No similarity cutoff for "no content"
The database search always returns the closest chunks the caller may see, so an unrelated question still gets results and "nothing relevant" cannot be detected from an empty result. A similarity cutoff was considered and measured. On this corpus, real questions scored roughly 0.65 to 0.75 and unrelated questions roughly 0.65 to 0.70, so the ranges overlap and any cutoff that blocked the unrelated ones would also reject real questions. All 30 documents are about one company, which keeps scores in a narrow band. The model therefore judges relevance from the retrieved chunks, and the code guarantees the refusal text (see the decision above). The measurement is specific to this corpus and chunk setting, so it should be repeated if either changes.

### Chunk size is counted in characters
`RecursiveCharacterTextSplitter` counts characters unless given a token counter. The pipeline uses 800 characters with 100 overlap (roughly 200 tokens). Ingestion and all access-control tests were verified on this setting, so the project documents say characters. Changing it means re-ingesting the corpus and rerunning the tests.

### One generation model, no fallback
`gemini-3.5-flash-lite` generates every answer in Models A, B and C, so the authorization layer is the only variable in the study. A Groq fallback was dropped to avoid a second SDK and key.

### Retrieval Precision = precision@5, with chunk count logged per domain
The demo corpus (30 documents) has uneven document lengths by design (E1, the Employee Handbook, is 4 pages against a 1 to 2 page norm for the rest of the corpus). This skews chunk counts across departments: Public carries roughly double the page count of Admin or Legal. At this corpus size the skew is large enough to measurably affect Retrieval Precision if measured naively, since an Employee-role query's candidate pool (Public-only) differs in size from other roles' pools. Retrieval Precision is therefore fixed at precision@5 (top 5 retrieved chunks) across all roles, and chunk count per domain is logged alongside the metric in the Section 5D results table, so the skew is visible rather than silent.

### E1 (Employee Handbook) length: left as-is, documented rather than rebalanced
Considered three options: leave it (document the imbalance), split it into two documents along its natural content seam, or trim it back to 1 to 2 pages. Chose to leave it: splitting or trimming risks re-touching a file that already passed content and formatting review, and the length itself is realistic (handbooks are naturally longer than single-purpose HR or Legal memos in real organizations). Addressed instead through the precision@5 and chunk-count-logging decision above, plus a "threats to validity" note planned for the final project report. The note will say that document-length variance measurably affects chunk counts at this corpus scale (N=30) and would diminish at production scale.

### Rule 1 loosened to allow partial answers from context
The original prompt instruction refused whenever context did not "clearly" contain the answer, "even if only loosely related." This caused over-refusal: valid partial-match answers (for example, a handbook section that addressed a question without using its exact wording) were refused instead of answered. Rule 1 was rewritten to refuse only when the context does not address the question at all, and to allow an answer built from whatever the context does say. The instruction still explicitly forbids the model from mentioning what is missing from an answer, since that would hint that restricted content exists (protects FR-15, see the decision above). Verified by two rounds of testing: W5.5 (issue #30) went from 118 to 124 correct passes after this change, W5.4 (issue #29) is unaffected since it covers genuinely empty results, not partial matches.

---

## Chat History Decisions

Chat history is stored in three Supabase tables (`chat_groups`, `chats`, `messages`), created by `backend/sql/chat_history.sql`. It replaced the sample messages that the sidebar used to show. The decisions below explain how it is stored and who can see it.

### Chat history is private to its owner, including from Admin
Every row carries a `user_id`, and Row-Level Security lets only that person read or change it. Admin has no exception: an Admin sees their own chats and nobody else's. The access matrix above controls which **documents** a role can retrieve. It does not control chat history, because a question and its answer can reveal what a person is working on, and an HR or Legal question may be sensitive even when the documents behind it are not.

The same rule is applied to all three tables. A chat can only be placed in a group the same person owns, and a message can only be added to a chat the same person owns, so a crafted request cannot attach data to someone else's chat.

### The service key is never used for chat history
Chat history is read and written from the browser with the signed-in person's own login token and the publishable key. The backend's secret key bypasses RLS, so using it here would make the owner-only rule depend on application code being correct. Using the person's own token means the database enforces the rule, in the same way Model C enforces document access. This holds whichever access model (A, B or C) is selected: the model changes document retrieval only.

### The role saved with each message is stamped by the database
Each message stores the role the person had when they asked. The value is filled in by the database from the `app_metadata` claim in the login token, and the app never sends it. A browser therefore cannot forge a role in a saved message. On an edit, the database stamps the role again and sets `edited_at`. The role is a record only: it is not used to decide who can read a message. Because the column is required, a user without a role in `app_metadata` cannot save messages (see [SETUP.md](./SETUP.md)).

### Only the minimum is saved: no chunk content
A message stores the question, the answer text, the source filenames, the model (A, B or C) and the role. Chunk content is not saved. This keeps restricted document text out of a second table and keeps stored data small. It is also why the "Chunk content stays in the /query response" decision above is unaffected: the evaluation metrics still read the live response, not chat history. Saving a message only after its answer has arrived means `answer` is never empty.

### Hard delete, no soft delete
Deleting a chat permanently removes the chat and all of its messages (`on delete cascade`). There is no trash, archive or undo. Deleting a group only ungroups its chats, which move to "Uncategorized"; the chats themselves are kept. A pinned chat keeps its group, so unpinning returns it to the old group.

Deleting a user from Supabase Auth also deletes all of their chat history (`on delete cascade` on `user_id`).

### Search runs as the caller and matches text literally
The All chats page uses the `list_chats` function. It runs with the caller's own rights (no `SECURITY DEFINER`), so the RLS policies apply inside the search and a person can only ever find their own chats. It matches the chat title, a question or an answer with `strpos()` instead of `ILIKE`, so `%` and `_` typed by the person are searched literally, and the `**` marks that underline keywords in answers are ignored.

Paging uses a keyset (the `updated_at` and `id` of the last row received) instead of an offset. A chat that moves to the top between two page loads then cannot cause duplicated or skipped rows. Page size is capped at 100 in the function.

### Narrow privileges on messages
The browser role can insert, read and delete messages, but can update only `question`, `answer`, `sources`, `model`, `answered_at` and `edited_at`. The `id`, `chat_id`, `user_id` and `asked_at` can never be changed, and `role` can only be set by the database trigger. The `anon` role has no access to any chat table. Group names are unique per person, ignoring capitals and outer spaces, and the app shows database error code `23505` as "A group with that name already exists."

---

## Known Limitations

- Small corpus size (30 documents) means per-document length variance has a measurable effect on per-domain chunk counts and, in turn, on cross-role Retrieval Precision comparisons. See the "Retrieval Precision" decision above.
- No statistical significance testing across evaluation runs (explicitly out of scope, see Scoping Document Section 11).
- Field or chunk-level encryption tied to role is deferred to future work. Encryption at rest plus RBAC and RLS-enforced retrieval is the current security thesis.
- Model B can return fewer than 5 chunks, while Model C always returns 5 permitted chunks. This affects the Precision@5 comparison and will be covered in the threats-to-validity note.
- The choice of model is not restricted by role: any signed-in user can pick Model B or C, and Model A where it is allowed. This suits the generated demo corpus. A deployment with real documents should limit the selectable models.
- Model A is a development baseline. Switching it on outside development is meant for generated demo data only.
- Because relevance is judged by the model, every unrelated question still costs one generation call.
- Similarity scores overlap between relevant and unrelated questions on this single-domain corpus, so no score cutoff is used. See "No similarity cutoff for no content" above.
- The partial-answer rule (see "Rule 1 loosened" above) trusts the model's judgment of what counts as "addressing the question." This is not independently verified per-answer, only tested against the fixed W5.5 question set.
- The prompt does not allow tables in the answer bubble. 
- Exact codes (for example a document ID) search poorly.
- The question length is limited (2000 characters)
- Deleted chats cannot be recovered as deletion is tied to hard delete.
- "Admin cannot read other people's chats" describes the application. Anyone with access to the Supabase dashboard or the secret key can still read the tables, because that access bypasses RLS. Chat text is not encrypted per user.
- A saved answer is a snapshot. If a person's role is later lowered, their old chats still contain answers that were generated under the earlier role. Chat history is owner-only, so this does not expose anything to other people, but it is not re-checked against the current role.
- Chat search compares text directly without an index. This is fine at the current scale but will slow down as stored chats grow.

---

## Future Work

- Count chunk size in tokens instead of characters. This needs a re-ingest and a rerun of the access-control tests.
- Detect "no content" more reliably, for example with a reranker or a structured found/not-found flag from the model. A score cutoff is worth revisiting only if the corpus grows or covers several domains.
- Field or chunk-level encryption tied to role.
- Soft delete (with a purge job) or a "recently deleted" view for chat history.
- A full-text search index on chat history if search becomes slow.
- A server setting that limits which models can be selected (for example Model C only) for deployments with real documents.

---

## Corpus Maintenance

When adding a new document to the corpus (Month 2/3 or later):

1. The file must be a PDF (FR-8).
2. Decide which department it belongs to (`admin` / `hr` / `legal` / `public`).
3. Add one row to `backend/corpus_manifest.csv` with its filename and `department`. Ingestion reads only these two fields.
4. Run ingestion, then re-run the chunk count per domain and update the chunk-count column in the Section 5D results tracking:
   ```sql
   select role, count(*) from chunks group by role order by role;
   ```
5. Re-run the access-control tests (see [TESTING.md](./TESTING.md)) if the new document changes what a role can retrieve.

---
