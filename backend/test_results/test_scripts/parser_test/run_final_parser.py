"""Run the final parser (backend/parser.py) and record what was tested.

Run:  python test_results/test_scripts/parser_test/run_final_parser.py corpus|stress
"""
import hashlib
import sys
import time
from datetime import datetime
from importlib.metadata import version

from shared_paths import BACKEND, RESULTS, dataset, write_summary

sys.path.insert(0, str(BACKEND))
from parser import parse_pdf  # noqa: E402


def sha256(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def main():
    name, pdfs, _ = dataset()
    out = RESULTS / name / "3_final_parser"
    out.mkdir(parents=True, exist_ok=True)

    rows = []
    for path in pdfs:
        row = {"filename": path.name, "pdf_sha256": sha256(path)}
        target = out / f"{path.stem}.parser.md"
        target.unlink(missing_ok=True)  # a failed run must not leave an old result
        try:
            start = time.perf_counter()
            markdown, warnings = parse_pdf(path)
            row["seconds"] = round(time.perf_counter() - start, 2)
            target.write_text(markdown, encoding="utf-8")
            row["warnings"] = "; ".join(warnings)
        except Exception as e:  # keep going so one bad file does not stop the run
            row["error"] = f"{type(e).__name__}: {e}"
        rows.append(row)
        print(f"{path.name}: {row.get('error') or row.get('warnings') or 'done'}")

    (out / "summary.csv").unlink(missing_ok=True)  # every file is rerun each time
    write_summary(out / "summary.csv", rows,
                  ["filename", "seconds", "warnings", "error", "pdf_sha256"])

    packages = ["pymupdf4llm", "pymupdf", "pymupdf_layout", "pdfplumber", "pypdf"]
    info = [f"run: {datetime.now():%Y-%m-%d %H:%M}",
            f"python: {sys.version.split()[0]}",
            f"parser.py sha256: {sha256(BACKEND / 'parser.py')}"]
    info += [f"{p}: {version(p)}" for p in packages]
    (out / "run_info.txt").write_text("\n".join(info) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
