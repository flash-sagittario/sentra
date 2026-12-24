# Parser and chunker stress test

Checks `parser.py` and `chunker.py` against five difficult PDFs. It does not use Supabase or Gemini.
Do not add these PDFs to `corpus/` and do not run `ingest.py` on them.

## Expected results

| File | Passes when | Expected | Chunks |
|---|---|---|---|
| T1 long manual | extension 8842 is found under section 5.0 | PASS | 199 |
| T2 unnumbered headings | locker deposit is found under its section | PASS | 6 |
| T3 plain memo | B20 fact found, no words lost, chunks within 800 characters | PASS | 6 |
| T4 big table | Net-90 fact found, column names on every piece, all 45 rows | PASS | 8 |
| T5 short notice | door code found under the document's title | PASS | 2 |

Chunk counts come from a trial run on Linux. Other library versions may give different counts.
A different count alone is not a failure, but read the chunks to see why.

## Known limitations (these still show PASS)

- **T2 label has no document title.** Unnumbered headings are read as titles. Real documents use numbered headings, so this is accepted.
- **T2 rupee sign is broken in the PDF.** It shows as a black box and is read as `I 750`. Regenerate the PDF with a font that has the sign.
- **T4 has one chunk of about 1,223 characters.** It is the VND-024 row, which is kept whole. The size limit is only checked for T3.
- **T1 repeats its text.** It tests length and structure, not precise search.

## Document format to follow

- Start with the company name, then the document title, as headings.
- Number sections `1.0`, `2.0` and subsections `1.1`, `1.2`.
- Use text PDFs, not scans.
- Give tables borders and a bold header row.
- Avoid multi-column pages.

## Output

- `chunker_test_results_<date_time>.csv`: one row per PDF.
- `<pdf_name>_<date_time>.chunks.txt`: every chunk for that PDF.
