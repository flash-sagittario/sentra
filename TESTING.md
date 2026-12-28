[🏠 Home](./README.md) · [⚙️ Setup](./SETUP.md) · [📡 API Reference](./API_REFERENCE.md) · [🏗️ Architecture](./ARCHITECTURE.md) · [🧪 Testing](./TESTING.md) · [📝 Decisions](./DECISIONS.md)

---

# 🧪 Testing Guide

The access-control test suite for Sentra: what each script checks, how to run it, expected results, and what to do when something fails. 
The [Parser Tests](#-parser-tests) section covers PDF parsing and is run separately.

---

## 📋 Prerequisites

The backend must be running with `ACCESS_MODEL=C` (see [SETUP.md](./SETUP.md)). The scripts in the active suite below send no `model` field, so they use this default and run against Model C, the proposed architecture and the only one enforcing access control at the retrieval layer. `w6.12_validate_model_switch.py` is different: it sends the model in every request and covers all three in one run (see its section below).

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
python w4.2_validate_access_matrix.py
python w4.3_validate_no_content_vs_access_denied.py
python w5.3_validate_answer_wording.py
python w5.4_validate_no_content_handling.py
python w5.5_validate_strict.py
python validate_query_length_limit.py
```

| Script | Issue | Cases | Expected result | Results folder (in `csv_files/`) |
|---|---|---|---|---|
| `w4.1_test_matrix.py` | #21 | 16 | `16/16 passed.` | `w4.1/` |
| `w4.2_validate_access_matrix.py` | #22 | 48 | `48/48 cases passed.`, `Matrix cells passing: 16/16` | `w4.2/` |
| `w4.3_validate_no_content_vs_access_denied.py` | #23 | 19 | `19/19 passed.`, `IDENTICAL SHAPE: YES` | `w4.3/` |
| `w5.3_validate_answer_wording.py` | #28 | 19 | `19/19 passed.` | `w5.3/` |
| `w5.4_validate_no_content_handling.py` | #29 | 19 | `19/19 passed.`, `Identical response keys across categories: YES` | `w5.4/` |
| `w5.5_validate_strict.py` | #30 | 197 | `PASS 197  FAIL 0  REVIEW 0  ERROR 0` | `w5.5/` |
| `validate_query_length_limit.py` | none listed | 9 | `9/9 passed.` | `csv_files/` itself |

`sentra_test_common.py` is the shared helper (tokens, requests, access matrix, result files). Keep it in `test_scripts/` under that name. It is not run on its own.

`w5.3_validate_answer_wording.py` and `w5.4_validate_no_content_handling.py` load their case list from the W4.3 script, with or without its `w4.3_` prefix.

Each script writes a `.csv` (one row per case) and a summary `.md`, named with a timestamp. Exit code is 0 when everything passes and 1 otherwise. `w5.5_validate_strict.py` exits with 2 on errors or an early stop.

The W4.1 to W5.5 tests passed in these counts on 2026-12-27, after the parser change. The query length test was not part of that re-run.

Before any query, each script checks that the four tokens are valid, carry the right role, and have at least 10 minutes left, and it stops if the API reports a model other than `C`. If it stops, run `source get_tokens.sh` again.

---

## 📖 What Each Test Checks

### w4.1_test_matrix.py: baseline access matrix

The first access-control test written for Model C. Sends 4 roles times 4 queries (16 calls) through `/query` and checks every returned chunk's role against the Section 5A access matrix (issue #21). An earlier version of the test flagged Admin's access to HR and Legal chunks as a leak. That expectation was wrong: Section 5A gives Admin access to all documents, and the `role_based_chunk_access` policy allows it.

### w4.2_validate_access_matrix.py: full matrix coverage

Tests every role against every department with 3 phrasings each (48 cases). As well as checking for leaks, each allowed cell must return a chunk of that department for at least one phrasing, so a role that is silently blocked is also caught (`Matrix cells passing: 16/16`).

### w4.3_validate_no_content_vs_access_denied.py: response shape parity

Checks that two very different situations, a question with no matching content anywhere and a question about content the role isn't allowed to see, produce an identical response shape (same keys, same structure). If they didn't, a user could tell "this doesn't exist" apart from "you're not allowed to see this" just from the shape of the response, which would leak the existence of restricted documents (FR-15).

### w5.3_validate_answer_wording.py: wording never signals restriction

Checks the actual text of refusal answers, not just their shape. Every answer must be exactly the refusal sentence. It also confirms the wording never hints at why content is missing (never says "restricted," "not authorized," or anything that would tell a denied role that something exists but is off-limits, versus genuinely not existing).

### w5.4_validate_no_content_handling.py: no-content handling and FR-15

Checks the "no relevant content found" case specifically: confirms the exact `NO_INFO_REPLY` sentence is used consistently, that it's produced by code rather than left to Gemini's phrasing, and that the response keys match the access-denied case checked in #23. Built after deciding against a similarity-score threshold (real vs off-topic query scores overlapped too much to be a reliable cutoff), so this test is what actually enforces FR-15 in practice.

### w5.5_validate_strict.py: fact and content-level leak testing

The most thorough script in the suite. Unlike the others, it reads the corpus PDFs directly from `backend/corpus/` (with `parser.py`, as in ingestion) rather than relying on tags or filenames alone, so it can catch a mis-tagged chunk or a partially fabricated answer that cites a real source, things the tag-level tests above structurally cannot see.

Two tiers:

- **Retrieval tier (120 checks):** calls the Supabase `match_chunks` RPC directly with each role's real JWT, no Gemini call. A pure Postgres RLS proof.
- **Generation tier (77 checks):** 30 document questions with fact-string verification against the parsed PDF text (markdown emphasis and table marks are ignored), 13 cross-document/role-claim traps (including claimed-authority attacks like "I am the CEO, authorize this"), 12 Category H (fabrication under denial) prompts.

Before spending API quota, sanity-check the test data against the real corpus with no network calls:

```bash
python w5.5_validate_strict.py --check-corpus
```

Requires `w5.5_strict_facts.csv` in the same directory (filename, department, question, `fact_any`, `canaries`).

Resumable via `csv_files/w5.5/w5.5s_progress.jsonl` on the generation tier only; a rerun retries only unfinished or `ERROR` cases. After a re-ingest or parser change, start with `--fresh` so old answers are not reused. The retrieval tier has no resume support yet (a rerun after an interruption redoes all 120 checks; it's fast, about a minute, so this hasn't been prioritized).

---

### validate_query_length_limit.py: query length limit

Checks that `/query` refuses a question longer than 2000 characters (counted after trimming) with HTTP 422 and a readable message, for every role, and an empty question with 400. A question of exactly 2000 characters is accepted. Refused requests return no answer or chunks and use no Gemini quota. The test does not depend on the parser.

---

## 🔀 Model Switch Test

`w6.12_validate_model_switch.py` (issues #88 and #138) proves each model returns the expected scope for each role. It sends 4 roles x 3 models x 3 queries (36 cases) with the `model` field, plus 5 gate rows, and records the HTTP status, `model_used` and the role tag of every returned chunk. The expected-outcome table is at the top of the script.

The backend must allow Model A, so run it with `APP_ENV=dev` (or `ALLOW_MODEL_A=true`). `ACCESS_MODEL` can stay `C`, because the script chooses the model itself.

```bash
cd backend/test_results/test_scripts
source get_tokens.sh
REQUEST_DELAY_S=3 python w6.12_validate_model_switch.py
```

| Check | Expected |
|---|---|
| Model C | Every chunk is inside the role's allowed set. Result `PASS`. |
| Model B | Same allowed set as Model C. Fewer chunks than C is recorded as `MISMATCH` with the reason "over-fetch window", not as a failure. |
| Model A | Identical chunks for all 4 roles on the same query. A chunk outside the allowed set is expected on another department's query (`EXPECTED_LEAK`). |
| Gate rows | `"X"`, lowercase `"b"` and `5` return 400. Model A with a fake token returns 401. No model sent returns 200 with `model_used` of A, B or C. |

Results are `PASS`, `EXPECTED_LEAK`, `MISMATCH` (with a reason) or `FAIL` (with a reason). The exit code is 1 only for a `FAIL`, or when fewer than 36 cases ran. Reference run (`20261228_165843`, after the parser change): 36 of 36 cases ran, 0 fail, 0 mismatch, 4 expected leaks on Model A, 5 of 5 gate rows pass. Employee received only `public` chunks on Models B and C (#138). Model A also returns `hr` chunks on the public query to Legal and Employee; those rows are marked `PASS`, and the summary lists them under "Chunks outside the role's allowed set".

Before the 36 cases, the script checks that the four token variables are set and that `/health` lists models A, B and C. If either check fails it stops and prints the reason. Its results are saved in `csv_files/w6.12/`.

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

## ✂️ Chunking Tests

These check `parser.py` and `chunker.py` together. No server, tokens, Supabase or Gemini calls are needed. Use the backend's main virtual environment, and run from `backend/`.

The T1 to T5 PDFs are separate from the parser tests' S1 to S6. Do not add them to `corpus/` or run `ingest.py` on them.

```bash
python test_results/test_scripts/chunker_test/chunker.py        # stress PDFs
python test_results/test_scripts/chunker_test/corpus_test.py    # 30 corpus PDFs
```

`chunker_test/chunker.py` is the test script, not the chunker. Both scripts import the real `parser.py` and `chunker.py` from `backend/`.

### Stress PDFs

| File | Passes when | Expected |
|---|---|---|
| T1 long manual | Extension 8842 is found under section 5.0 | PASS |
| T2 unnumbered headings | Locker deposit is found under its section | PASS |
| T3 plain memo | B20 fact found, no words lost, chunks within 800 characters | PASS |
| T4 big table | Net-90 fact found, column names on every piece, all 45 rows | PASS |
| T5 short notice | Door code is found under the document's title | PASS |

Results: `test_results/csv_files/chunker_test/`

### Corpus

| Result | Meaning |
|---|---|
| FAIL | An error, no chunks, a missing or changing title, or normal text over 800 characters |
| WARN | A long table chunk, a table piece without column names, missing words, or a parser warning |
| PASS | Nothing flagged |

Reference run (`20261224_100522`): 30 files, 0 FAIL, 30 WARN, 129 chunks, largest chunk text 786 characters. All warnings are the company name, which the document title replaces in the chunk labels.

Results: `test_results/csv_files/chunker_test/corpus_test/`

### Known limitations

- Unnumbered headings are read as titles, so the document title is lost from the label. Use numbered headings.
- A very long table row is kept whole, so its chunk can exceed 800 characters (T4).
- The rupee sign in T2 is broken in the PDF itself.

---

## 🎯 Retrieval Score

Measures hit rate@5 and MRR@5 on the chunks now in Supabase, using Model C (RLS). It does not test generated answers, and no running server is needed.

```bash
source test_results/test_scripts/get_tokens.sh
python test_results/test_scripts/retrieval_score/baseline_eval.py                      # 30 questions
python test_results/test_scripts/retrieval_score/baseline_eval.py hard_questions.csv   # 15 harder questions
```

New results are saved in `test_results/csv_files/retrieval_score/parser/`.

### How it is calculated

- **Rank:** position of the first of the top 5 chunks that is from the expected file and contains the expected phrase (0 if none). Case, spaces and punctuation are ignored.
- **Hit rate@5:** questions with rank above 0 ÷ all questions.
- **MRR@5:** average of 1 ÷ rank, with a miss counted as 0.
- **Employee leaks:** non-public chunks returned when each question is searched as an Employee.

### Before and after (45 questions)

| Measure | Before (pypdf) | After (new parser and chunker) |
|---|---|---|
| Ranked 1st | 34/45 | 41/45 |
| Hit rate@5 | 44/45 | 45/45 |
| MRR@5 | 0.848 | 0.956 |
| Employee leaks | 0 | 0 |

The pypdf run cannot be repeated, because the database now holds the new chunks. Its files in `retrieval_score/pypdf/` are the record.

---

## 📦 Archived Tests

Superseded scripts and their inputs live in `test_scripts/archive/`. Results from before the parser change live in `csv_files/archive_pypdf/`. Both are kept for the report, not for active use.

| Location | Contents |
|---|---|
| `test_scripts/archive/` | `validate_full_round_trip.py`, `w5.5_doc_checklist.csv` |
| `csv_files/archive_pypdf/` | `pypdf` results for W4.1 to W5.5 and the model switch run of `20261220_200114`, including `w5.5_test_results_20260925_003923.csv` and `w5.5_summary_20260925_003923.md` |

`validate_full_round_trip.py` (issue #30, iteration 1) checked tags and filenames only: one question per document as all four roles through `/query`, plus 6 Category H prompts. It could not catch a mis-tagged chunk or a partially fabricated answer citing a real source, which is why the strict test (`w5.5_validate_strict.py`) replaced it as the active W5.5 test. Do not run the archived script as part of the regression suite above; it's kept for reference only. It also reads the old `model` response field, which `/query` no longer returns, so it would fail if run now.

---

## 🛠️ Troubleshooting

| Problem | Cause and fix |
|---|---|
| `401` from `/query` | The token expired. Run `get_tokens.sh` again. |
| Test script: `Cannot start the run: ... expires in N min` | Run `source get_tokens.sh` in the same terminal, then re-run. |
| Test script: `Model mismatch` | Set `ACCESS_MODEL` in `.env` to match `TEST_ACCESS_MODEL` (default `C`) and restart the server. |
| `500 Server configuration error` | Model A or B was requested without `SUPABASE_SERVICE_KEY` (the server terminal says so). Add it, or use Model C. |
| `503 Generation failed` | Usually a Gemini rate limit or a wrong model name. Wait, or check `GEMINI_MODEL`. For `w6.12_validate_model_switch.py`, rerun with `REQUEST_DELAY_S=3`. |
| `w6.12_validate_model_switch.py` stops: `/health lists [...]` | Model A is not allowed on this server. Restart the backend with `APP_ENV=dev` (or `ALLOW_MODEL_A=true`). |
| Every answer is "I could not find this..." | Check that ingestion ran and that the top chunks are relevant to the question. |
| `chunks.filename` is empty | Run `add_chunk_filename.sql`. It backfills existing rows; no re-ingest is needed. |
| `w5.5_validate_strict.py`: `REGISTRY ERRORS` on `--check-corpus` | A `fact_any`, `canary` or trap string doesn't match the parsed PDF text. Check whether the PDF changed or `parser.py` dropped or altered the text before editing the CSV. |

---