"""PDF to Markdown: PyMuPDF4LLM for text, pdfplumber for bordered tables.

Not handled: scanned pages, borderless tables, multi-column pages.
"""
import re
from collections import Counter

import pdfplumber
import pymupdf4llm

def _bold_first_row(page, table):
    """True if the whole first row is bold, which marks a header row."""
    chars_in_row = [c for c in page.within_bbox(table.rows[0].bbox).chars if c["text"].strip()]
    return bool(chars_in_row) and all("Bold" in c["fontname"] for c in chars_in_row)


TABLE = re.compile(r"(?:^\|.*\n?)+", re.M)


def chars(text):
    """Letters and digits only, so layout differences are ignored."""
    return Counter(c for c in text.replace("<br>", "") if c.isalnum() or c in "$%")


def cell_text(cell):
    if cell is None:
        return None
    cell = re.sub(r"(?<=\S)([-/])\n", r"\1", cell)  # keep "20-person" and "drop-off" whole
    return " ".join(cell.split()).replace("|", "\\|")


def to_markdown(rows):
    lines = ["|" + "|".join(c or "" for c in row) + "|" for row in rows]
    lines.insert(1, "|" + "---|" * len(rows[0]))
    return "\n".join(lines) + "\n"


def _parse_tables(path):
    chunks = pymupdf4llm.to_markdown(
        str(path), header=False, footer=False, use_ocr=False, page_chunks=True
    )
    stats = {"tables_replaced": 0, "tables_joined": 0, "warnings": []}
    parts = []  # ("text", str) or ("table", rows)

    with pdfplumber.open(path) as pdf:
        plain = "\n".join(p.extract_text() or "" for p in pdf.pages)
        for number, (chunk, page) in enumerate(zip(chunks, pdf.pages), 1):
            text = chunk["text"].strip() + "\n"
            blocks = list(TABLE.finditer(text))
            found = sorted(page.find_tables(), key=lambda t: t.bbox[1])
            tables = [[[cell_text(c) for c in row] for row in t.extract()] for t in found]
            headers = [_bold_first_row(page, t) for t in found]
            if len(blocks) != len(tables):
                stats["warnings"].append(
                    f"page {number}: {len(blocks)} vs {len(tables)} tables, kept original"
                )
                parts.append(("text", text))
                continue

            end = 0
            for block, rows, bold in zip(blocks, tables, headers):
                before = text[end:block.start()]
                end = block.end()
                if before.strip():
                    parts.append(("text", before))

                # Replace only if both parsers read the same characters.
                original = re.sub(r"<br>|---", "", block.group())
                if chars(original) != chars(" ".join(c or "" for r in rows for c in r)):
                    stats["warnings"].append(f"page {number}: table text differs, kept original")
                    parts.append(("text", block.group()))
                    continue
                stats["tables_replaced"] += 1

                # A table opening this page, straight after a table closing the last one.
                first_on_page = not text[:block.start()].strip()
                previous = parts[-1] if parts else None
                if (number > 1 and first_on_page and previous and previous[0] == "table"
                        and len(previous[1][0]) == len(rows[0])
                        # A different bold header means a new table, not a continuation.
                        and (rows[0] == previous[1][0] or not bold)):
                    if rows[0] == previous[1][0]:  # repeated header
                        rows = rows[1:]
                    # A merged cell cut by the page break arrives blank: fill it later.
                    for row in rows:
                        if row[0]:
                            break
                        row[0] = None
                    previous[1].extend(rows)
                    stats["tables_joined"] += 1
                else:
                    parts.append(("table", rows))
            if text[end:].strip():
                parts.append(("text", text[end:]))

    output = []
    for kind, value in parts:
        if kind == "table":
            # Merged cells are None. Fill only the first column downwards.
            for i in range(2, len(value)):
                if value[i][0] is None:
                    value[i][0] = value[i - 1][0]
            value = to_markdown(value)
        output.append(value.strip())
    return "\n\n".join(output) + "\n", plain, stats["warnings"]


def _restore_hyphens(markdown, plain):
    """Put back hyphens dropped where a line broke, e.g. "20-person"."""
    for left, right in set(re.findall(r"(\w+)-[ \t]*\n[ \t]*(\w+)", plain)):
        joined = left + right
        if left.isdigit():
            markdown = re.sub(rf"\b{left}- {right}\b", f"{left}-{right}", markdown)
        # Skip if the PDF also writes the word without a hyphen.
        if not re.search(rf"\b{joined}\b", plain):
            markdown = re.sub(rf"\b{joined}\b", f"{left}-{right}", markdown)
    return markdown


def _fix_headings(markdown):
    """Set heading levels from section numbers: 1.0 is ##, 1.1 is ###, 1.1.1 is ####."""
    lines, seen_section = [], False
    for line in markdown.splitlines():
        match = re.match(r"#+\s+(.*)", line)
        if not match:
            lines.append(line)
            continue
        title = match.group(1).replace("**", "").strip().strip("_").strip()
        # A document title sometimes arrives joined to section 1.0.
        joined = re.match(r"(.+?)\s+(1\.0\s+.+)", title)
        if joined and not seen_section:
            lines += [f"# {joined.group(1)}", ""]
            title = joined.group(2)
        if re.match(r"\d+\.0\s", title):
            level, seen_section = 2, True
        elif re.match(r"\d+\.\d+\.\d+", title):
            level = 4
        elif re.match(r"Q?\d+\.", title):
            level = 3
        else:
            level = 3 if seen_section else 1
        lines.append("#" * level + " " + title)
    return "\n".join(lines) + "\n"


def parse_pdf(path):
    """Return (markdown, warnings). Raises ValueError if there is no readable text."""
    markdown, plain, warnings = _parse_tables(str(path))
    if not plain.strip() or not markdown.strip():
        raise ValueError("no readable text (scanned or empty PDF)")
    return _fix_headings(_restore_hyphens(markdown, plain)), warnings
