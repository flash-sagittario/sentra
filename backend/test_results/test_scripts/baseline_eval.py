"""
Retrieval baseline: hit rate@5 and MRR@5 on the current chunks (Model C, RLS).
Read only. It embeds each question once and calls match_chunks. No answer generation.

Put this file and the question CSVs in backend/test_results/test_scripts, then:
    source get_tokens.sh
    python baseline_eval.py                      # first 30 questions
    python baseline_eval.py hard_questions.csv   # 15 harder questions
"""
import csv
import os
import re
import sys
import time

import requests
from dotenv import load_dotenv
from google import genai

from sentra_test_common import (
    SCRIPT_DIR, find_leaks, load_tokens, timestamp, write_csv,
)

load_dotenv(os.path.join(SCRIPT_DIR, "..", "..", ".env"))
SUPABASE_URL = os.environ["SUPABASE_URL"]
SUPABASE_KEY = os.environ["SUPABASE_KEY"]
client = genai.Client(api_key=os.environ["GEMINI_API_KEY"])
TOP_K = 5


def clean(text):
    """Lowercase letters and digits only, so line breaks and punctuation do not matter."""
    return re.sub(r"[^a-z0-9]", "", text.lower())


def embed(question):
    # Same settings as /query in main.py.
    for attempt in range(1, 4):
        try:
            result = client.models.embed_content(
                model="gemini-embedding-001",
                contents=question,
                config={"task_type": "RETRIEVAL_QUERY", "output_dimensionality": 768},
            )
            return result.embeddings[0].values
        except Exception as error:
            if attempt == 3:
                raise
            print(f"  embedding failed ({error}), retrying")
            time.sleep(20 * attempt)


def search(token, vector):
    response = requests.post(
        f"{SUPABASE_URL}/rest/v1/rpc/match_chunks",
        headers={"apikey": SUPABASE_KEY, "Authorization": f"Bearer {token}"},
        json={"query_embedding": vector, "match_count": TOP_K},
        timeout=30,
    )
    if response.status_code != 200:
        sys.exit(f"Search failed: {response.status_code} {response.text}")
    chunks = response.json()
    for chunk in chunks:
        missing = {"filename", "content", "role"} - set(chunk)
        if missing:
            sys.exit(f"match_chunks has no {missing}. It returns: {sorted(chunk)}")
    return chunks


def main():
    tokens = load_tokens()
    name = sys.argv[1] if len(sys.argv) > 1 else "baseline_questions.csv"
    path = os.path.join(SCRIPT_DIR, name)
    with open(path, newline="", encoding="utf-8") as f:
        questions = list(csv.DictReader(f))

    rows, leaks = [], 0
    for q in questions:
        vector = embed(q["question"])
        chunks = search(tokens[q["role"]], vector)
        rank = 0  # 0 means not in the top 5
        for position, chunk in enumerate(chunks, 1):
            if (chunk["filename"] == q["expected_file"]
                    and clean(q["expected_phrase"]) in clean(chunk["content"])):
                rank = position
                break
        file_found = any(c["filename"] == q["expected_file"] for c in chunks)

        # Leak check: the same question as an Employee must return public chunks only.
        employee = chunks if q["role"] == "employee" else search(tokens["employee"], vector)
        bad = find_leaks("employee", [c["role"] for c in employee])
        leaks += len(bad)

        rows.append({
            "id": q["id"], "role": q["role"], "expected_file": q["expected_file"],
            "question": q["question"], "rank": rank, "file_in_top5": file_found,
            "employee_leaks": len(bad),
            "top_files": ";".join(c["filename"] for c in chunks),
        })
        print(f"{q['id']} rank={rank or '-'} file={'yes' if file_found else 'no'} leaks={len(bad)}")

    total = len(rows)
    hits = sum(1 for r in rows if r["rank"])
    mrr = sum(1 / r["rank"] for r in rows if r["rank"]) / total
    files = sum(1 for r in rows if r["file_in_top5"])
    out = write_csv(f"{name.removesuffix('_questions.csv')}_results_{timestamp()}.csv", rows)
    print(f"\nHit rate@5: {hits}/{total} = {hits / total:.1%}")
    print(f"MRR@5:      {mrr:.3f}")
    for k in (1, 3):
        print(f"Answer in top {k}: {sum(1 for r in rows if 0 < r['rank'] <= k)}/{total}")
    print(f"Right file in top 5: {files}/{total}")
    print(f"Employee leaks: {leaks}")
    print(f"Saved: {out}")


if __name__ == "__main__":
    main()
