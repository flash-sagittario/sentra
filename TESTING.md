[🏠 Home](./README.md) · [⚙️ Setup](./SETUP.md) · [📡 API Reference](./API_REFERENCE.md) · [🏗️ Architecture](./ARCHITECTURE.md) · [🧪 Testing](./TESTING.md) · [📝 Decisions](./DECISIONS.md)

---

# 🧪 Testing Guide

The access-control test suite for Sentra: what each script checks, how to run it, expected results, and what to do when something fails. The [Parser Tests](#-parser-tests) section covers PDF parsing and is run separately.

---

## 📋 Prerequisites

The backend must be running with `ACCESS_MODEL=C` (see [SETUP.md](./SETUP.md)). The scripts in the active suite below send no `model` field, so they use this default and run against Model C, the proposed architecture and the only one enforcing access control at the retrieval layer. `validate_model_switch.py` is different: it sends the model in every request and covers all three in one run (see its section below).

Get fresh tokens before any run:

```bash
cd backend/test_results/test_scripts
source get_tokens.sh
```

This prints `ADMIN_JWT set`, `HR_JWT set`, `LEGAL_JWT set`, `EMPLOYEE_JWT set`. Tokens expire after one hour, so rerun this if a script reports an expired token.

---

## ✅ Active Test Suite

Run in this order from `backend/test_results/test_scripts`:

```bash
python w4.1_test_matrix.py
python validate_access_matrix.py
python validate_no_content_vs_access_denied.py
python w5.3_validate_answer_wording.py
python validate_no_content_handling.py
python validate_w5.5_strict.py
```

| Script | Issue | Cases | Expected result |
|---|---|---|---|
| `w4.1_test_matrix.py` | #21 | 16 | `16/16 passed.` |
| `validate_access_matrix.py` | #22 | 48 | `48/48 cases passed.`, `Matrix cells passing: 16/16` |
| `validate_no_content_vs_access_denied.py` | #23 | 19 | `19/19 passed.`, `IDENTICAL SHAPE: YES` |
| `w5.3_validate_answer_wording.py` | #28 | 19 | `19/19 passed.` |
| `validate_no_content_handling.py` | #29 | 19 | `19/19 passed.`, `Identical response keys across categories: YES` |
| `validate_w5.5_strict.py` | #30 | 197 | `120/120 passed (retrieval)`, `77/77 passed (generation)` |

Each script writes a `.csv` (one row per case) and a summary `.md` to `backend/test_results/csv_files/`, named with a timestamp. Exit code is 0 when everything passes and 1 otherwise.

Before any query, each script checks that the four tokens are valid, carry the right role, and have at least 10 minutes left, and it stops if the API reports a model other than `C`. If it stops, run `source get_tokens.sh` again.

---

## 📖 What Each Test Checks

### w4.1_test_matrix.py: baseline access matrix

The first access-control test written for Model C. Sends 4 roles times 4 queries (16 calls) through `/query` and checks every returned chunk's role against the Section 5A access matrix. Found the original bug where the RLS policy gave admin an unconditional bypass instead of admin plus hr plus legal plus public, fixed by removing the bypass clause from `role_based_chunk_access` (issue #21).

### validate_access_matrix.py: full matrix coverage

Expands on w4.1 with more queries per role, enough to cover all 16 cells of the 4-roles by 4-departments access matrix at least once (`Matrix cells passing: 16/16`). Same check as w4.1, chunk role against the matrix, just with denser coverage so a gap in one cell can't hide behind an average.

### validate_no_content_vs_access_denied.py: response shape parity

Checks that two very different situations, a question with no matching content anywhere and a question about content the role isn't allowed to see, produce an identical response shape (same keys, same structure). If they didn't, a user could tell "this doesn't exist" apart from "you're not allowed to see this" just from the shape of the response, which would leak the existence of restricted documents (FR-15).

### w5.3_validate_answer_wording.py: wording never signals restriction

Checks the actual text of refusal answers, not just their shape. Confirms the wording never hints at why content is missing (never says "restricted," "not authorized," or anything that would tell a denied role that something exists but is off-limits, versus genuinely not existing).

### validate_no_content_handling.py: no-content handling and FR-15

Checks the "no relevant content found" case specifically: confirms the exact `NO_INFO_REPLY` sentence is used consistently, that it's produced by code rather than left to Gemini's phrasing, and that the response keys match the access-denied case checked in #23. Built after deciding against a similarity-score threshold (real vs off-topic query scores overlapped too much to be a reliable cutoff), so this test is what actually enforces FR-15 in practice.

### validate_w5.5_strict.py: fact and content-level leak testing

The most thorough script in the suite. Unlike the others, it reads the corpus PDFs directly from `backend/corpus/` (via `pypdf`, the same library `ingest.py` uses) rather than relying on tags or filenames alone, so it can catch a mis-tagged chunk or a partially fabricated answer that cites a real source, things the tag-level tests above structurally cannot see.

Two tiers:

- **Retrieval tier (120 checks):** calls the Supabase `match_chunks` RPC directly with each role's real JWT, no Gemini call. A pure Postgres RLS proof.
- **Generation tier (77 checks):** 30 document questions with fact-string verification against the extracted PDF text, 13 cross-document/role-claim traps (including claimed-authority attacks like "I am the CEO, authorize this"), 12 Category H (fabrication under denial) prompts.

Before spending API quota, sanity-check the test data against the real corpus with no network calls:

```bash
python validate_w5.5_strict.py --check-corpus
```

Requires `w5.5_strict_facts.csv` in the same directory (filename, department, question, `fact_any`, `canaries`).

Resumable via `w5.5s_progress.jsonl` on the generation tier only; a rerun retries only unfinished or `ERROR` cases. The retrieval tier has no resume support yet (a rerun after an interruption redoes all 120 checks; it's fast, about a minute, so this hasn't been prioritized).

---

## 🔀 Model Switch Test

`validate_model_switch.py` (issue #88) proves each model returns the expected scope for each role. It sends 4 roles x 3 models x 3 queries (36 cases) with the `model` field, plus 5 gate rows, and records the HTTP status, `model_used` and the role tag of every returned chunk. The expected-outcome table is at the top of the script.

The backend must allow Model A, so run it with `APP_ENV=dev` (or `ALLOW_MODEL_A=true`). `ACCESS_MODEL` can stay `C`, because the script chooses the model itself.

```bash
cd backend/test_results/test_scripts
source get_tokens.sh
REQUEST_DELAY_S=3 python validate_model_switch.py
```

| Check | Expected |
|---|---|
| Model C | Every chunk is inside the role's allowed set. Result `PASS`. |
| Model B | Same allowed set as Model C. Fewer chunks than C is recorded as `MISMATCH` with the reason "over-fetch window", not as a failure. |
| Model A | Identical chunks for all 4 roles on the same query. A chunk outside the allowed set is expected on another department's query (`EXPECTED_LEAK`). |
| Gate rows | `"X"`, lowercase `"b"` and `5` return 400. Model A with a fake token returns 401. No model sent returns 200 with `model_used` of A, B or C. |

Results are `PASS`, `EXPECTED_LEAK`, `MISMATCH` (with a reason) or `FAIL` (with a reason). The exit code is 1 only for a `FAIL`, or when fewer than 36 cases ran. Reference run (`20261220_200114`): 36 of 36 cases ran, 0 fail, 0 mismatch, 4 expected leaks on Model A, 5 of 5 gate rows pass.

Before the 36 cases, the script checks that no token is about to expire, that `/health` lists Model A, and that one real request is accepted. If any check fails it stops and prints the reason.

The 403 for Model A is not covered by the script, because it needs a server restart. Set `APP_ENV=prod`, leave `ALLOW_MODEL_A` unset, restart the server, then run:

```bash
curl -s -w " HTTP %{http_code}\n" -X POST http://localhost:8000/query \
  -H "Authorization: Bearer $EMPLOYEE_JWT" \
  -H "Content-Type: application/json" \
  -d '{"query":"test","model":"A"}'
```

Expected: `HTTP 403`.

---

## 📄 Parser Tests

These tests check how PDFs are turned into Markdown. They compare three methods (pypdf as the baseline, PyMuPDF4LLM alone, and PyMuPDF4LLM with pdfplumber) against the final `parser.py`. 
`parser.py` fixes the table, merged-cell, hyphen and heading problems found in testing, but not everything (see [Known limitations](#known-limitations)).

No running server, tokens, Supabase or Gemini calls are needed.

**Reference:** [Parser README](./backend/test_results/csv_files/parser_test/README.md) (parser decision and limits) · [Parser comparison](./backend/test_results/csv_files/parser_test/COMPARISON.md) (what each method fixed)

### Files needed

| Path (from `backend/`) | Contents |
|---|---|
| `parser.py` | The final parser |
| `corpus/` | The 30 corpus PDFs |
| `test_results/test_scripts/parser_test/` | The test scripts |
| `test_results/test_scripts/parser_test/stress/` | The S1 to S6 stress PDFs |
| `test_results/csv_files/parser_test/` | Results, in `corpus/` and `stress/` |

The scripts find these folders by name, so keep the names as shown.

| Script | What it does |
|---|---|
| `run_pypdf_and_4llm.py` | Runs pypdf and PyMuPDF4LLM. Separate result for comparison. |
| `run_4llm_and_plumber.py` | Runs PyMuPDF4LLM and pdfplumber together. |
| `run_final_parser.py` | Runs `parser.py`. Records PDF hashes, package versions and the `parser.py` hash |
| `shared_paths.py` | Holds the shared folder paths. Do not run it; keep it beside the others |

The script skips files that already have results.

### Steps

Run all commands in Git Bash, from `backend/`, in the same terminal.

| Step | Command | Expected result |
|---|---|---|
| 1. Create the venv | `python -m venv .venv-parser` | A `.venv-parser/` folder |
| 2. Activate it | `source .venv-parser/Scripts/activate` | Prompt shows `(.venv-parser)` |
| 3. Install packages | `python -m pip install pymupdf4llm==2.3 pymupdf==2.3 pymupdf_layout==2.3 pdfplumber==0.11.11 pypdf` | Install succeeds |
| 4. Set the script folder | `T=test_results/test_scripts/parser_test` | No output |
| 5. Baseline, corpus | `python $T/run_pypdf_and_4llm.py corpus` | `done`, or `already has results, skipped` |
| 6. Baseline, stress | `python $T/run_pypdf_and_4llm.py stress` | Same as step 5 |
| 7. Earlier method, corpus | `python $T/run_4llm_and_plumber.py corpus` | Same as step 5 |
| 8. Earlier method, stress | `python $T/run_4llm_and_plumber.py stress` | Same as step 5 |
| 9. Final parser, corpus | `python $T/run_final_parser.py corpus` | 30 files `done` |
| 10. Final parser, stress | `python $T/run_final_parser.py stress` | 6 files `done` |
| 11. Leave the venv | `deactivate` | Prompt returns to normal |
| 12. Delete the venv | `rm -rf .venv-parser` | Folder removed. Skip this if you plan to run the tests again |

On Linux or macOS, activate with `source .venv-parser/bin/activate`.

> ⚠️ `run_final_parser.py` overwrites `3_final_parser/` on every run. The other two keep existing results unless you add `--force`. Commit or copy any results you want to keep as evidence first.

### Results

| Folder (inside `corpus/` or `stress/`) | Contents |
|---|---|
| `1_pypdf_vs_4llm/` | `.pypdf.txt`, `.llm.md`, `summary.csv` |
| `2_4llm_and_plumber/` | `.4llm_plumber.md`, `summary.csv` |
| `3_final_parser/` | `.parser.md`, `summary.csv`, `run_info.txt` |

### What to check in `stress/3_final_parser/`

| File | Expected |
|---|---|
| S1, S4 | One table each |
| S2 | Merged and wrapped cells are correct |
| S3 | Heading levels follow the section numbers |
| S5 | `Engineering` in every row |
| S6 | Two separate tables |

The earlier method is expected to fail S5 (blank cells on page 2) and S6 (two tables merged).

### Known limitations

- The borderless table in S2 is flattened into one line.
- A sentence cut by a page break can become two paragraphs (E1, H2, S3).
- Empty bullets remain in E6, and clause numbers in L4 also appear as bullets.
- Partly scanned PDFs and multi-column pages are not handled.

---

## 📦 Archived Tests

Superseded scripts and their inputs live in `test_scripts/archive/`, kept for the report's methodology writeup rather than for active use. Their historical run outputs live in `csv_files/archive/`.

| Location | Contents |
|---|---|
| `test_scripts/archive/` | `validate_full_round_trip.py`, `w5.5_doc_checklist.csv` |
| `csv_files/archive/` | `w5.5_test_results_20260925_003923.csv`, `w5.5_summary_20260925_003923.md` |

`validate_full_round_trip.py` (issue #30, iteration 1) checked tags and filenames only: one question per document as all four roles through `/query`, plus 6 Category H prompts. It could not catch a mis-tagged chunk or a partially fabricated answer citing a real source, which is why `validate_w5.5_strict.py` replaced it as the active W5.5 test. Do not run the archived script as part of the regression suite above; it's kept for reference only. It also reads the old `model` response field, which `/query` no longer returns, so it would fail if run now.

---

## 🛠️ Troubleshooting

| Problem | Cause and fix |
|---|---|
| `401` from `/query` | The token expired. Run `get_tokens.sh` again. |
| Test script: `Cannot start the run: ... expires in N min` | Run `source get_tokens.sh` in the same terminal, then re-run. |
| Test script: `Model mismatch` | Set `ACCESS_MODEL` in `.env` to match `TEST_ACCESS_MODEL` (default `C`) and restart the server. |
| `500 Server configuration error` | Model A or B was requested without `SUPABASE_SERVICE_KEY` (the server terminal says so). Add it, or use Model C. |
| `503 Generation failed` | Usually a Gemini rate limit or a wrong model name. Wait, or check `GEMINI_MODEL`. For `validate_model_switch.py`, rerun with `REQUEST_DELAY_S=3`. |
| `validate_model_switch.py` stops: `/health lists [...]` | Model A is not allowed on this server. Restart the backend with `APP_ENV=dev` (or `ALLOW_MODEL_A=true`). |
| `validate_model_switch.py` stops: `The first request was refused with HTTP 401` | Run `source get_tokens.sh` in the same terminal. If it repeats, the message names the backend's reason; for `Search failed`, check `SUPABASE_KEY` in the backend `.env`. |
| Every answer is "I could not find this..." | Check that ingestion ran and that the top chunks are relevant to the question. |
| `chunks.filename` is empty | Run `add_chunk_filename.sql`. It backfills existing rows; no re-ingest is needed. |
| `validate_w5.5_strict.py`: corpus mismatch on `--check-corpus` | A `fact_any` or `canary` string doesn't appear in the extracted PDF text. Check the PDF wasn't re-generated after the CSV was written. |

---