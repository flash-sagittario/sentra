"""Stress test for parser.py and chunker.py. No Supabase, no embeddings.

Script and PDFs: backend/test_results/test_scripts/<folder>
Results:         backend/test_results/csv_files/<same folder name>
"""
import csv
import re
import sys
from collections import Counter
from datetime import datetime
from pathlib import Path

HERE = Path(__file__).resolve().parent         # test_scripts/<folder>
# the first folder above this one that holds parser.py and chunker.py
BACKEND = next((p for p in HERE.parents
                if (p / "parser.py").exists() and (p / "chunker.py").exists()), None)
if BACKEND is None:
    sys.exit("parser.py and chunker.py were not found in any folder above this script")
OUT = BACKEND / "test_results" / "csv_files" / HERE.name  # same folder name as the test
sys.path.insert(0, str(BACKEND))

import pdfplumber
from chunker import CHUNK_SIZE, chunk_markdown
from parser import parse_pdf

FACTS = {"T1": "satellite phone extension is 8842", "T2": "Locker deposit is",
         "T3": "B20 biodiesel", "T4": "receives Net-90", "T5": "4912#"}
# Text that must appear in the label of the chunk holding the fact
LABELS = {"T1": "5.0 INCIDENT RESPONSE", "T2": "WORKSTATION, LOCKER",
          "T3": "MEMORANDUM", "T4": "REGISTRY", "T5": "SERVER ROOM ACCESS"}


def words(text):
    return Counter(re.findall(r"[a-z0-9]+", text.lower()))


def missing_words(path, chunks):
    """Words in the PDF body (top and bottom 60 pt left out) that no chunk has."""
    with pdfplumber.open(path) as pdf:
        source = "\n".join(p.crop((0, 60, p.width, p.height - 60)).extract_text() or ""
                           for p in pdf.pages)
    return words(source) - words("\n".join(chunks))


def test(path, chunk_file):
    key = path.name[:2]
    markdown, warnings = parse_pdf(path)
    chunks = chunk_markdown(markdown)
    chunk_file.write_text("\n\n-----\n\n".join(chunks), encoding="utf-8")

    bodies = [c.split("\n\n", 1)[-1] for c in chunks]
    hits = [c for c in chunks if FACTS[key] in " ".join(c.split())]
    checks = {
        "fact_found": bool(hits),
        "label_correct": any(LABELS[key] in c.split("\n\n", 1)[0] for c in hits),
    }
    if key == "T3":
        checks["all_text_kept"] = not missing_words(path, chunks)
        checks["within_size"] = all(len(b) <= CHUNK_SIZE for b in bodies)
    if key == "T4":
        tables = [c for c in chunks if "|VND-" in c]
        checks["column_names_on_every_piece"] = bool(tables) and all(
            "Vendor Name" in c and "Risk Tier" in c for c in tables)
        checks["all_45_rows"] = len(set(re.findall(r"\|(VND-\d{3})\|", "\n".join(tables)))) == 45

    failed = [name for name, ok in checks.items() if not ok]
    return {
        "file": path.name,
        "result": "FAIL" if failed else "PASS",
        "failed_checks": "; ".join(failed),
        "chunks": len(chunks),
        "largest_chunk_text": max(map(len, bodies), default=0),
        "fact_chunks": len(hits),
        "fact_label": hits[0].split("\n\n", 1)[0] if hits else "",
        "warnings": "; ".join(warnings),
    }


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    rows = []
    for key in FACTS:
        found = sorted(HERE.glob(f"{key}_*.pdf"))
        if not found:
            rows.append({"file": key, "result": "FAIL", "failed_checks": "PDF not found"})
            continue
        path = found[0]
        try:
            rows.append(test(path, OUT / f"{path.stem}_{stamp}.chunks.txt"))
        except Exception as e:
            rows.append({"file": path.name, "result": "FAIL", "failed_checks": f"error: {e}"})

    out_csv = OUT / f"{HERE.name}_results_{stamp}.csv"
    fields = ["file", "result", "failed_checks", "chunks", "largest_chunk_text",
              "fact_chunks", "fact_label", "warnings"]
    with open(out_csv, "w", newline="", encoding="utf-8-sig") as f:
        writer = csv.DictWriter(f, fieldnames=fields)
        writer.writeheader()
        writer.writerows(rows)

    for r in rows:
        print(f"{r['result']}  {r['file']}  {r['failed_checks']}")
    print(f"Saved: {out_csv}")


if __name__ == "__main__":
    main()
