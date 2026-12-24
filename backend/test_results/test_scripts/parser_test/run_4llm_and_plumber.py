"""PyMuPDF4LLM for text and headings, pdfplumber for bordered table rows.

This is the earlier experiment, kept unchanged in how it parses.
Run:  python test_results/test_scripts/parser_test/run_4llm_and_plumber.py corpus|stress
Files that already have results are skipped; add --force to rerun them.
"""
import csv
import re
import time
from collections import Counter

import pdfplumber
import pymupdf4llm

from shared_paths import RESULTS, dataset, write_summary

TABLE = re.compile(r"(?:^\|.*\n?)+", re.M)


def chars(text):
    """Letters and digits only, so layout differences are ignored."""
    return Counter(c for c in text.replace("<br>", "") if c.isalnum() or c in "$%")


def cell_text(cell):
    if cell is None:
        return None
    cell = re.sub(r"([-/])\n", r"\1", cell)  # keep "20-person" and "drop-off" whole
    return " ".join(cell.split()).replace("|", "\\|")


def to_markdown(rows):
    lines = ["|" + "|".join(c or "" for c in row) + "|" for row in rows]
    lines.insert(1, "|" + "---|" * len(rows[0]))
    return "\n".join(lines) + "\n"


def parse(path):
    """Return (markdown, stats) for one PDF."""
    chunks = pymupdf4llm.to_markdown(
        str(path), header=False, footer=False, use_ocr=False, page_chunks=True
    )
    stats = {"tables_replaced": 0, "tables_joined": 0, "warnings": []}
    parts = []  # ("text", str) or ("table", rows)

    with pdfplumber.open(path) as pdf:
        for number, (chunk, page) in enumerate(zip(chunks, pdf.pages), 1):
            text = chunk["text"].strip() + "\n"
            blocks = list(TABLE.finditer(text))
            tables = [
                [[cell_text(c) for c in row] for row in t.extract()]
                for t in sorted(page.find_tables(), key=lambda t: t.bbox[1])
            ]
            if len(blocks) != len(tables):
                stats["warnings"].append(
                    f"page {number}: {len(blocks)} vs {len(tables)} tables, kept original"
                )
                parts.append(("text", text))
                continue

            end = 0
            for block, rows in zip(blocks, tables):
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
                        and len(previous[1][0]) == len(rows[0])):
                    if rows[0] == previous[1][0]:  # repeated header
                        rows = rows[1:]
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
    return "\n\n".join(output) + "\n", stats


def main():
    name, pdfs, force = dataset()
    out = RESULTS / name / "2_4llm_and_plumber"
    out.mkdir(parents=True, exist_ok=True)

    results = []
    for path in pdfs:
        target = out / f"{path.stem}.4llm_plumber.md"
        if not force and target.exists():
            print(f"{path.name}: already has results, skipped")
            continue
        row = {"filename": path.name}
        try:
            start = time.perf_counter()
            markdown, stats = parse(path)
            row["seconds"] = round(time.perf_counter() - start, 2)
            target.write_text(markdown, encoding="utf-8")
            row.update(stats)
            row["warnings"] = "; ".join(stats["warnings"])
        except Exception as e:
            row["error"] = f"{type(e).__name__}: {e}"
        results.append(row)
        print(f"{path.name}: {row.get('error') or row.get('warnings') or 'done'}")

    fields = ["filename", "seconds", "tables_replaced", "tables_joined", "warnings", "error"]
    write_summary(out / "summary.csv", results, fields)


if __name__ == "__main__":
    main()
