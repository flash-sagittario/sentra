"""Compare pypdf and PyMuPDF4LLM.

Run:  python test_results/test_scripts/parser_test/run_pypdf_and_4llm.py corpus|stress
Files that already have results are skipped; add --force to rerun them.
"""
import csv
import re
import time

import pymupdf4llm
from pypdf import PdfReader

from shared_paths import BACKEND, RESULTS, dataset, write_summary

FOOTER_TEXT = "Internal / Confidential"


def with_pypdf(path):
    pages = PdfReader(path).pages
    return "\n".join(p.extract_text() or "" for p in pages), len(pages)


def with_pymupdf4llm(path):
    return pymupdf4llm.to_markdown(str(path), header=False, footer=False, use_ocr=False)


def numbers(text):
    """Every token containing a digit, ignoring Markdown symbols."""
    text = re.sub(r"<br>|[*_`|#]", " ", text)
    return {t.strip(".,;:()[]\"'") for t in text.split() if any(c.isdigit() for c in t)}


def main():
    name, pdfs, force = dataset()
    out = RESULTS / name / "1_pypdf_vs_4llm"
    out.mkdir(parents=True, exist_ok=True)
    manifest = BACKEND / "corpus_manifest.csv"
    roles = {}
    if manifest.exists():
        with manifest.open(newline="", encoding="utf-8-sig") as f:
            roles = {r["filename"]: r["department"] for r in csv.DictReader(f)}

    rows = []
    for path in pdfs:
        done = [out / f"{path.stem}.pypdf.txt", out / f"{path.stem}.llm.md"]
        if not force and all(p.exists() for p in done):
            print(f"{path.name}: already has results, skipped")
            continue
        row = {"filename": path.name, "role": roles.get(path.name, "")}
        try:
            start = time.perf_counter()
            old, row["pages"] = with_pypdf(path)
            row["pypdf_seconds"] = round(time.perf_counter() - start, 2)

            start = time.perf_counter()
            new = with_pymupdf4llm(path)
            row["llm_seconds"] = round(time.perf_counter() - start, 2)

            (out / f"{path.stem}.pypdf.txt").write_text(old, encoding="utf-8")
            (out / f"{path.stem}.llm.md").write_text(new, encoding="utf-8")

            lines = new.splitlines()
            missing = sorted(numbers(old) - numbers(new))
            row.update(
                pypdf_chars=len(old),
                llm_chars=len(new),
                headings=sum(line.startswith("#") for line in lines),
                table_rows=sum(line.startswith("|") and "---" not in line for line in lines),
                footers_left=new.count(FOOTER_TEXT),
                numbers_missing=" ".join(missing),
                error="" if new.strip() else "EMPTY OUTPUT",
            )
        except Exception as e:  # keep going so one bad file does not stop the run
            row["error"] = f"{type(e).__name__}: {e}"
        rows.append(row)
        print(f"{path.name}: {row.get('error') or 'done'}")

    fields = [
        "filename", "role", "pages", "pypdf_chars", "llm_chars", "headings",
        "table_rows", "footers_left", "numbers_missing", "pypdf_seconds",
        "llm_seconds", "error",
    ]
    write_summary(out / "summary.csv", rows, fields)
    print(f"\n{len(rows)} files run. Summary: {out / 'summary.csv'}")


if __name__ == "__main__":
    main()
