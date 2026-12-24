"""Run the real parser.py and chunker.py on every PDF in backend/corpus. No Supabase, no Gemini.

Script:  backend/test_results/test_scripts/chunker_test
Results: backend/test_results/csv_files/chunker_test/corpus_test
"""
import csv
import re
import sys
from collections import Counter
from datetime import datetime
from pathlib import Path

HERE = Path(__file__).resolve().parent
BACKEND = next((p for p in HERE.parents
                if (p / "corpus").is_dir() and (p / "parser.py").exists()), None)
if BACKEND is None:
    sys.exit("No folder above this script has both corpus/ and parser.py")
OUT = BACKEND / "test_results" / "csv_files" / "chunker_test" / "corpus_test"
sys.path.insert(0, str(BACKEND))

import pdfplumber
from chunker import CHUNK_SIZE, chunk_markdown
from parser import parse_pdf

EXPECTED_FILES = 30


def words(text):
    return Counter(re.findall(r"[a-z0-9]+", text.lower()))


def missing_words(path, chunks):
    """PDF words that no chunk has. The top and bottom 60 pt are left out."""
    with pdfplumber.open(path) as pdf:
        source = "\n".join(p.crop((0, 60, p.width, p.height - 60)).extract_text() or ""
                           for p in pdf.pages)
    return words(source) - words("\n".join(chunks))


def test(path, chunk_file):
    markdown, warnings = parse_pdf(path)
    chunks = chunk_markdown(markdown)
    chunk_file.write_text("\n\n-----\n\n".join(chunks), encoding="utf-8")
    labels = [c.split("\n\n", 1)[0] for c in chunks]
    bodies = [c.split("\n\n", 1)[-1] for c in chunks]
    titles = {label.split(" > ")[0] for label in labels}
    lost = missing_words(path, chunks)

    fails, warns = [], []
    if not chunks:
        fails.append("no chunks")
    if len(titles) > 1 or any(re.match(r"\d+\.", t) for t in titles):
        fails.append("title missing or changing in labels")
    # A long single table row is kept whole on purpose, so tables only warn.
    long_text = [b for b in bodies if len(b) > CHUNK_SIZE and "|---" not in b]
    if long_text:
        fails.append(f"{len(long_text)} text chunk(s) over {CHUNK_SIZE}")
    if any(len(b) > CHUNK_SIZE and "|---" in b for b in bodies):
        warns.append("long table chunk")
    if any(re.search(r"^\|", b, re.M) and "|---" not in b for b in bodies):
        warns.append("table piece without column names")
    if lost:
        warns.append("words not found: " + " ".join(list(lost)[:10]))
    warns += warnings

    return {
        "file": path.name,
        "result": "FAIL" if fails else "WARN" if warns else "PASS",
        "failed_checks": "; ".join(fails),
        "warnings": "; ".join(warns),
        "chunks": len(chunks),
        "largest_chunk_text": max(map(len, bodies), default=0),
        "title": " / ".join(sorted(titles)),
    }


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    chunk_dir = OUT / f"chunks_{stamp}"
    chunk_dir.mkdir()
    pdfs = sorted((BACKEND / "corpus").glob("*.pdf"))
    rows = []
    for path in pdfs:
        try:
            row = test(path, chunk_dir / f"{path.stem}.txt")
        except Exception as e:
            row = {"file": path.name, "result": "FAIL", "failed_checks": f"error: {e}"}
        rows.append(row)
        print(f"{row['result']:4}  {path.name}  {row.get('failed_checks', '')}")

    out_csv = OUT / f"corpus_test_results_{stamp}.csv"
    fields = ["file", "result", "failed_checks", "warnings", "chunks", "largest_chunk_text", "title"]
    with open(out_csv, "w", newline="", encoding="utf-8-sig") as f:
        writer = csv.DictWriter(f, fieldnames=fields)
        writer.writeheader()
        writer.writerows(rows)

    totals = Counter(r["result"] for r in rows)
    print(f"\nFiles: {len(pdfs)} (expected {EXPECTED_FILES})  "
          f"PASS {totals['PASS']}  WARN {totals['WARN']}  FAIL {totals['FAIL']}")
    print(f"Chunks: {sum(r.get('chunks', 0) for r in rows)}")
    print(f"Saved: {out_csv}")


if __name__ == "__main__":
    main()
