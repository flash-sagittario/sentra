"""Folders and helpers shared by the parser test scripts.

Every path is worked out from this file's location, so the scripts run from any folder.
Expected location: backend/test_results/test_scripts/parser_test/
"""
import csv
from pathlib import Path

HERE = Path(__file__).resolve().parent
BACKEND = HERE.parents[2]
PDFS = {"corpus": BACKEND / "corpus", "stress": HERE / "stress"}
RESULTS = BACKEND / "test_results" / "csv_files" / "parser_test"


def dataset():
    """Read "corpus" or "stress" from the command line."""
    import sys

    name = next((a for a in sys.argv[1:] if not a.startswith("--")), "")
    if name not in PDFS:
        raise SystemExit(f"Usage: python {sys.argv[0]} corpus|stress [--force]")
    pdfs = sorted(PDFS[name].glob("*.pdf"))
    if not pdfs:
        raise SystemExit(f"No PDFs found in {PDFS[name]}")
    return name, pdfs, "--force" in sys.argv


def write_summary(path, rows, fields):
    """Write summary.csv, keeping earlier rows for files that were not run this time."""
    merged = {}
    if path.exists():
        with path.open(newline="", encoding="utf-8") as f:
            merged = {r["filename"]: r for r in csv.DictReader(f)}
    merged.update({r["filename"]: r for r in rows})
    with path.open("w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=fields, extrasaction="ignore")
        writer.writeheader()
        writer.writerows(merged[k] for k in sorted(merged))
