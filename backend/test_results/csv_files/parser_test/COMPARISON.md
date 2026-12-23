# Parser comparison: what fixed what

Methods:
- **pypdf**: plain text only. Baseline: no headings or tables, keeps headers and footers.
- **4llm**: PyMuPDF4LLM alone. Adds headings and Markdown tables, removes headers and footers.
- **4llm + plumber**: earlier combined script (`run_4llm_and_plumber.py`).
- **Final**: `parser.py` with the slash and "1-year" fixes.

## Corpus (30 PDFs)

| Problem in 4llm alone | Files | 4llm + plumber | Final |
|---|---|---|---|
| Wrapped cell split into two rows | A1 | Fixed | Fixed |
| `<br>` inside table cells | E5, H1, H4, H6 | Fixed | Fixed |
| Hyphen lost or damaged at a line wrap | A2, E7, H3, H4, H6, L6 | Not fixed | Fixed |
| Title and company name at uneven heading levels | Several | Not fixed | Fixed (both top level) |
| "/Engineer II" missing a space (caused by the combined script) | H1 | New problem | Fixed |
| Sentence split into two paragraphs | E1, H2 | Not fixed | Not fixed |
| Empty bullets | E6 | Not fixed | Not fixed |
| Clause numbers also shown as bullets | L4 | Not fixed | Not fixed |

## Stress files (S1 to S6)

| File | Test | 4llm | 4llm + plumber | Final |
|---|---|---|---|---|
| S1 | Table over two pages | 2 separate tables | 1 table | 1 table |
| S2 | Merged cells | 2 blank cells | Filled | Filled |
| S2 | Wrapped cells | Split into 3 rows | 1 row | 1 row |
| S2 | Borderless table | Flattened | Flattened | **Flattened** |
| S3 | Heading levels | Title joined to 1.0, levels uneven | Same as 4llm | Levels follow section numbers |
| S3 | Paragraphs cut by page breaks | 6 | 6 | **6** |
| S4 | Repeated header | 3 pieces, rule number moved into Limit cell | 1 table | 1 table |
| S5 | Merged cell across pages | 2 pieces, blank cells | 1 table, page 2 cells blank | 1 table, all filled |
| S6 | Two back-to-back tables | First table left in 2 pieces | **Wrongly merged into 1** | 2 tables |

## Still not handled

Borderless tables, paragraphs cut by page breaks, partly scanned pages and multi-column pages.
`ingest.py` has not been run with this parser.
