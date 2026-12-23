# Sentra PDF parser

**Status:** Parser finished and tested. `ingest.py` has not been run with it.

## Decision

PyMuPDF4LLM reads text and headings. `pdfplumber` re-reads bordered tables. All logic is in `parser.py`.

- PyMuPDF4LLM, `pymupdf`, `pymupdf_layout` 2.3. `pdfplumber` 0.11.11.
- OCR off. Headers and footers removed.
- Licence: PyMuPDF is AGPL-3.0 or commercial. `pymupdf_layout` terms still to be checked.
- A `pdfplumber` table is used only if both parsers read the same letters and digits.

## Handled by PyMuPDF4LLM

- Text from generated PDFs.
- Simple bordered tables.
- Heading detection.
- Header and footer removal.

## What PyMuPDF4LLM doesn't solve:
| Problem	| Effect |
|---|---|
|Wrapped table cells. | One row splits into several.
|Merged cells.| Rows lose their department or group.
|Tables across pages. | The second page gets a wrong header.
|Borderless tables.	| Flattened into one line.
|Hyphen at a line break. | "20-person" becomes "20person".
|Uneven heading levels, title joined to section 1.0. | Affects chunking.
|Scanned pages and images.	| Not read, with OCR off.

## Fixed by the combined parser and our rules

| Problem | Fix |
|---|---|
| Wrapped cells split into rows. | `pdfplumber`. |
| Merged cells losing their group. | `pdfplumber`, then fill down the first column. |
| Table split across two pages. | Join rows and drop a repeated header. |
| Merged cell cut by a page break. | Fill down after joining. |
| Two separate tables wrongly joined. | A different bold header starts a new table. |
| Lost hyphens ("20person"). | Restore from the PDF's line breaks. |
| Uneven headings, title joined to 1.0. | Set levels from section numbers. |
| Empty or scanned file. | Rejected: no readable text. |
| Half-saved document after an ingestion error. | `ingest.py` removes it. |

## Out of scope, and planned upload checks (not built)

| Case | Check to add at upload | Current behaviour |
|---|---|---|
| Fully scanned PDF. | Reject if there is no text. | Already rejected by `parse_pdf`. |
| Some pages scanned. | Reject any page with images and almost no text. | Not detected. |
| Borderless tables. | Flag aligned columns with no detected table. Needs research. | Silently flattened. |
| Multi-column pages. | Flag two separate text columns outside tables. Needs research. | Not tested. |

The last two checks can give false alarms or miss cases. Test them before blocking uploads.

## Limits

- Header rows must be bold, or separate tables may be joined. (S5)
- Only the first column is filled down for merged cells. (S6)
- A single row cut in half by a page break is untested.
- A stopped run (closed terminal) can leave a partial document. Needs a `status` column.
- ARM install on the free VM is untested.
- A sentence cut by a page break can end up as two paragraphs (E1, H2, S3).

## Test results

- 30 corpus PDFs, table logic (`combined.py`): no errors or warnings, no split rows, no text loss. The full final `parser.py` was spot-checked, not run on all 30.
- `S1` to `S3`: two-page, merged, wrapped and heading cases. Borderless stayed flattened.
- `S4` to `S6`: repeated header, merged cell across pages, back-to-back tables. All pass, on the laptop too.

