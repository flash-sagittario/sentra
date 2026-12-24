# Parser and chunker corpus test

Runs `parser.py` and `chunker.py` on the 30 PDFs in `backend/corpus/`.
It does not use Supabase or Gemini, and it does not change the database.

## Expectations

| Check | Expected | If not met |
|---|---|---|
| Every PDF is parsed and gives chunks | No errors | FAIL |
| One document title in every label of a file | Same title, not a section number | FAIL |
| Normal text chunks | 800 characters or less, label not counted | FAIL |
| Table chunks | Within 800 characters, with column names | WARN |
| PDF words | All present in the chunks | WARN |
| Parser warnings | None | WARN |

## What happened (results file of 24 December 2026, 10:05)

30 files processed: **0 FAIL, 30 WARN, 0 PASS**, 129 chunks, largest chunk text 786 characters.

| Group | Files | Chunks | Largest chunk text |
|---|---|---|---|
| A (admin) | 7 | 17 | 539 |
| E (employee) | 8 | 59 | 784 |
| H (HR) | 7 | 31 | 786 |
| L (legal) | 8 | 22 | 474 |

Every warning is about the company name missing from the chunks. The chunker replaces the
`Northlane Software Inc.` heading with the document title, so this is expected.
No table warnings or parser warnings were reported.

## Limitations

- **Retrieval and answers are not tested here.** A clean run does not show that search or Gemini's answers are correct.
- **The word check is approximate.** It skips the top and bottom 60 points of each page, and it does not check word order. Words repeated in labels can hide a loss.
- **The company name is not in the chunks** unless the body text mentions it.
- **Unnumbered headings lose the document title.** Use numbered headings.
- **Scanned pages, borderless tables and multi-column pages are not handled.**
- **A very long table row is kept whole,** so its chunk can exceed 800 characters.
- **Large PDFs need more memory and time.** A 330-page test copy took 139 s and 2.6 GB to parse and chunk.

## Document format to follow

- Start with the company name, then the document title, as headings.
- Number sections `1.0`, `2.0` and subsections `1.1`, `1.2`.
- Use text PDFs, not scans.
- Give tables borders and a bold header row.
- Avoid multi-column pages.

## Output

- `corpus_test_results_<date_time>.csv`: one row per PDF.
- `chunks_<date_time>\<pdf_name>.txt`: every chunk for that PDF.
