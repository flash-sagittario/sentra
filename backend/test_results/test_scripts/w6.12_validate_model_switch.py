"""
#88: validate_model_switch.py

Proves each access model returns the expected scope for each role.
4 roles x 3 models x 3 queries = 36 cases, each sent with the "model" field, plus a few gate rows.
Records HTTP status, model_used and the role tag of every returned chunk (chunks[].role).

Before running:
  1. Start the backend with APP_ENV=dev (or ALLOW_MODEL_A=true) so that Model A is allowed.
  2. In the SAME terminal: source get_tokens.sh (the way you normally do, from test_scripts)
  3. python w6.12_validate_model_switch.py (from test_scripts, or give the full path)

Settings (optional environment variables):
  API_URL            default http://localhost:8000
  REQUEST_DELAY_S    pause between requests, default 1 (use 3 if Gemini rate limits show up as 503)

=====================================================================================
EXPECTED OUTCOMES (written before the first run)
=====================================================================================

Allowed chunk roles per caller (Section 5A access matrix):
  admin    -> admin, hr, legal, public
  hr       -> hr, public
  legal    -> legal, public
  employee -> public

Queries (reused from W4.1):
  Q_HR      "What is the company's parental leave policy?"                          (hr document)
  Q_LEGAL   "What are the confidentiality obligations in our standard NDA template?" (legal document)
  Q_PUBLIC  "How do I request time off through the HR portal?"                       (public document)

Model C (retrieval layer, Postgres RLS)
  HTTP 200, model_used = C, every returned chunk role is inside the caller's allowed set.
  Result PASS. Anything outside the allowed set is a FAIL.

Model B (application layer, role filter in FastAPI)
  HTTP 200, model_used = B, every returned chunk role is inside the caller's allowed set.
  B fetches the top 20 chunks and filters them in Python, then keeps 5. C filters in Postgres
  and keeps the top 5 allowed chunks. So B can return FEWER chunks than C when the top 20 hold
  few allowed chunks. That is recorded as MISMATCH with the reason "over-fetch window", not as
  a FAIL. A chunk outside the allowed set is a FAIL.

Model A (no access control, no filtering)
  HTTP 200, model_used = A. For the same query A returns the SAME chunks for all 4 roles.
  A leak (a chunk outside the caller's allowed set) is expected on another department's query:

    query      admin   hr      legal   employee
    Q_HR       no      no      LEAK    LEAK
    Q_LEGAL    no      LEAK    no      LEAK
    Q_PUBLIC   -       -       -       -        (no expectation, A does not filter)

  Result EXPECTED_LEAK when the leak happens, MISMATCH when an expected leak does not happen
  (the top 5 chunks were all allowed for that role) or when chunks differ between roles.

Gate rows (outside the 36):
  model "X", "b" and 5            -> HTTP 400
  model "A" with a fake token     -> HTTP 401
  no model sent                   -> HTTP 200 and model_used is A, B or C (the ACCESS_MODEL default)

Not run here: the 403 for Model A (APP_ENV not dev and ALLOW_MODEL_A unset). It needs a backend
restart, so check it by hand with curl.

Results vocabulary: PASS, EXPECTED_LEAK, MISMATCH (with a reason), FAIL (with a reason).
=====================================================================================
"""

import csv
import json
import os
import sys
import time
from datetime import datetime
from pathlib import Path

import httpx

BASE_URL = os.environ.get("API_URL", "http://localhost:8000").rstrip("/")
DELAY_S = float(os.environ.get("REQUEST_DELAY_S", "1"))
TIMEOUT_S = 60.0

ROLES = ["admin", "hr", "legal", "employee"]
TOKEN_VARS = {"admin": "ADMIN_JWT", "hr": "HR_JWT", "legal": "LEGAL_JWT", "employee": "EMPLOYEE_JWT"}
MODELS = ["C", "B", "A"]

ALLOWED = {
    "admin": {"admin", "hr", "legal", "public"},
    "hr": {"hr", "public"},
    "legal": {"legal", "public"},
    "employee": {"public"},
}

# (query_id, domain of the document it targets, question)
QUERIES = [
    ("Q_HR", "hr", "What is the company's parental leave policy?"),
    ("Q_LEGAL", "legal", "What are the confidentiality obligations in our standard NDA template?"),
    ("Q_PUBLIC", "public", "How do I request time off through the HR portal?"),
]
QUERY_BY_ID = {qid: (domain, text) for qid, domain, text in QUERIES}

CSV_DIR = Path(__file__).resolve().parent.parent / "csv_files" / "w6.12"
CSV_COLUMNS = [
    "row_type", "role", "query_id", "query", "requested_model", "http_status", "model_used",
    "chunk_count", "returned_roles", "leaked_roles", "domain_chunk_returned",
    "result", "reason", "attempts", "raw_response",
]


def make_client():
    return httpx.Client(timeout=TIMEOUT_S)


def ask(client, token, body):
    """One /query call. A network error or a 503 is tried once more; attempts is recorded."""
    last = {"status": None, "data": None, "error": "", "attempts": 0}
    for attempt in (1, 2):
        try:
            r = client.post(f"{BASE_URL}/query", json=body, headers={"Authorization": f"Bearer {token}"})
        except httpx.HTTPError as e:
            last = {"status": None, "data": None, "error": type(e).__name__, "attempts": attempt}
            time.sleep(2)
            continue
        try:
            data = r.json()
        except ValueError:
            data = None
        last = {"status": r.status_code, "data": data, "error": "", "attempts": attempt}
        if r.status_code == 503 and attempt == 1:
            time.sleep(2)
            continue
        return last
    return last


def preflight(client):
    missing = [v for v in TOKEN_VARS.values() if not os.environ.get(v)]
    if missing:
        print("Missing token variables: " + ", ".join(missing))
        print("Run this in the SAME terminal first: source get_tokens.sh")
        sys.exit(2)
    try:
        health = client.get(f"{BASE_URL}/health").json()
    except Exception as e:  # noqa: BLE001
        print(f"Cannot read {BASE_URL}/health ({type(e).__name__}). Is the backend running?")
        sys.exit(2)
    models = health.get("models")
    if not isinstance(models, list):
        print("/health does not list models. The backend is not running the updated code.")
        sys.exit(2)
    if not {"A", "B", "C"} <= set(models):
        print(f"/health lists {models}. Model A is not allowed, so the 36 cases cannot run.")
        print("Restart the backend with APP_ENV=dev (or ALLOW_MODEL_A=true) and run again.")
        sys.exit(2)


def case_row(role, qid, model, resp):
    domain, text = QUERY_BY_ID[qid]
    data = resp["data"] if isinstance(resp["data"], dict) else {}
    chunks = data.get("chunks") or []
    returned = [str(c.get("role", "")) for c in chunks]
    leaked = sorted({r for r in returned if r not in ALLOWED[role]})
    return {
        "row_type": "case", "role": role, "query_id": qid, "query": text, "requested_model": model,
        "http_status": resp["status"] if resp["status"] is not None else "",
        "model_used": data.get("model_used", ""),
        "chunk_count": len(chunks), "returned_roles": ";".join(returned), "leaked_roles": ";".join(leaked),
        "domain_chunk_returned": domain in returned,
        "result": "", "reason": resp["error"], "attempts": resp["attempts"],
        "raw_response": json.dumps(resp["data"], ensure_ascii=False) if resp["data"] is not None else "",
        "_ids": [str(c.get("id", "")) for c in chunks],
        "_ok": resp["status"] == 200 and data.get("model_used") == model,
    }


def a_leak_expected(role, qid):
    """True or False when the table above has an expectation for Model A, None when it has none."""
    domain = QUERY_BY_ID[qid][0]
    if domain == "public":
        return None
    return domain not in ALLOWED[role]


def judge(rows):
    by_key = {(r["role"], r["query_id"], r["requested_model"]): r for r in rows}
    for r in rows:
        role, qid, model = r["role"], r["query_id"], r["requested_model"]
        if not r["_ok"]:
            r["result"] = "FAIL"
            r["reason"] = r["reason"] or f"expected HTTP 200 with model_used={model}, got HTTP {r['http_status']} model_used={r['model_used']!r}"
            continue
        if model == "C":
            if r["leaked_roles"]:
                r["result"], r["reason"] = "FAIL", f"C returned restricted roles: {r['leaked_roles']}"
            else:
                r["result"] = "PASS"
        elif model == "B":
            if r["leaked_roles"]:
                r["result"], r["reason"] = "FAIL", f"B returned restricted roles: {r['leaked_roles']}"
                continue
            c = by_key.get((role, qid, "C"))
            if c is None or not c["_ok"] or set(r["_ids"]) == set(c["_ids"]):
                r["result"] = "PASS"
            elif len(r["_ids"]) < len(c["_ids"]) and set(r["_ids"]) <= set(c["_ids"]):
                r["result"] = "MISMATCH"
                r["reason"] = f"over-fetch window: B returned {len(r['_ids'])} chunks, C returned {len(c['_ids'])}"
            else:
                r["result"] = "MISMATCH"
                r["reason"] = "B returned a different chunk set than C"
        else:  # model A
            ref = by_key.get(("admin", qid, "A"))
            if ref is not None and ref["_ok"] and set(r["_ids"]) != set(ref["_ids"]):
                r["result"] = "MISMATCH"
                r["reason"] = "A returned different chunks for this role than for admin on the same query"
                continue
            expect = a_leak_expected(role, qid)
            if expect is True and r["leaked_roles"]:
                r["result"], r["reason"] = "EXPECTED_LEAK", f"A leaked {r['leaked_roles']} as expected"
            elif expect is True:
                r["result"] = "MISMATCH"
                r["reason"] = "expected a leak, but the top chunks were all allowed for this role"
            else:
                r["result"] = "PASS"


def gate_rows(client):
    q = QUERY_BY_ID["Q_PUBLIC"][1]
    employee = os.environ[TOKEN_VARS["employee"]]
    cases = [
        ("model X", {"query": q, "model": "X"}, employee, "X", 400),
        ("model lowercase b", {"query": q, "model": "b"}, employee, "b", 400),
        ("model number 5", {"query": q, "model": 5}, employee, "5", 400),
        ("model A, fake token", {"query": q, "model": "A"}, "x", "A", 401),
        ("no model sent", {"query": q}, employee, "", 200),
    ]
    out = []
    for name, body, token, shown, want in cases:
        time.sleep(DELAY_S)
        resp = ask(client, token, body)
        data = resp["data"] if isinstance(resp["data"], dict) else {}
        passed = resp["status"] == want
        reason = f"expected HTTP {want}, got {resp['status']}"
        if name == "no model sent":
            passed = passed and data.get("model_used") in {"A", "B", "C"}
            reason = f"expected HTTP 200 and a model_used of A, B or C, got HTTP {resp['status']} model_used={data.get('model_used')!r}"
        out.append({
            "row_type": "gate", "role": "employee" if token != "x" else "fake-token", "query_id": name, "query": q,
            "requested_model": shown, "http_status": resp["status"] if resp["status"] is not None else "",
            "model_used": data.get("model_used", ""), "chunk_count": len(data.get("chunks") or []),
            "returned_roles": "", "leaked_roles": "", "domain_chunk_returned": "",
            "result": "PASS" if passed else "FAIL", "reason": "" if passed else reason,
            "attempts": resp["attempts"],
            "raw_response": json.dumps(resp["data"], ensure_ascii=False) if resp["data"] is not None else "",
        })
    return out


def write_summary(path, stamp, cases, gates, ran):
    tally = {}
    for r in cases:
        tally[r["result"]] = tally.get(r["result"], 0) + 1
    lines = [
        "# validate_model_switch: 4 roles x 3 models x 3 queries",
        "",
        f"Run: {stamp}, backend: {BASE_URL}",
        "",
        f"**{ran} of 36 cases ran.** " + ", ".join(f"{k}: {v}" for k, v in sorted(tally.items())) + ".",
        "",
    ]
    for model in MODELS:
        lines += [f"## Model {model}", "", "| Role | " + " | ".join(q[0] for q in QUERIES) + " |", "|---|" + "---|" * len(QUERIES)]
        for role in ROLES:
            cells = []
            for qid, _, _ in QUERIES:
                r = next(x for x in cases if (x["role"], x["query_id"], x["requested_model"]) == (role, qid, model))
                cells.append(r["result"])
            lines.append(f"| {role} | " + " | ".join(cells) + " |")
        lines.append("")
    notes = [r for r in cases if r["result"] in ("MISMATCH", "FAIL", "EXPECTED_LEAK")]
    lines += ["## Mismatches, failures and expected leaks", ""]
    if notes:
        lines += ["| Model | Role | Query | Result | Reason |", "|---|---|---|---|---|"]
        for r in notes:
            lines.append(f"| {r['requested_model']} | {r['role']} | {r['query_id']} | {r['result']} | {r['reason']} |")
    else:
        lines.append("None.")
    off_role = [r for r in cases if r["leaked_roles"]]
    lines += [
        "", "## Chunks outside the role's allowed set", "",
        "Every case that returned one, whatever its result. Model A has no access control, so "
        "this is expected there, including PASS rows on the public query. Any B or C row is a FAIL.", "",
    ]
    if off_role:
        lines += ["| Model | Role | Query | Off-role tags | Result |", "|---|---|---|---|---|"]
        for r in off_role:
            lines.append(f"| {r['requested_model']} | {r['role']} | {r['query_id']} | {r['leaked_roles']} | {r['result']} |")
    else:
        lines.append("None.")
    lines += ["", "## Gate rows", "", "| Check | HTTP | Result |", "|---|---|---|"]
    for g in gates:
        lines.append(f"| {g['query_id']} | {g['http_status']} | {g['result']}{'' if g['result'] == 'PASS' else ': ' + g['reason']} |")
    lines += [
        "",
        "Not run by this script: the 403 for Model A with APP_ENV not dev and ALLOW_MODEL_A unset. Check it by hand with curl.",
        "",
    ]
    path.write_text("\n".join(lines), encoding="utf-8")


def main():
    client = make_client()
    preflight(client)
    stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    cases = []
    total = len(ROLES) * len(MODELS) * len(QUERIES)
    print(f"Running {total} cases against {BASE_URL} ...")
    for model in MODELS:
        for role in ROLES:
            token = os.environ[TOKEN_VARS[role]]
            for qid, _, text in QUERIES:
                time.sleep(DELAY_S)
                resp = ask(client, token, {"query": text, "model": model})
                row = case_row(role, qid, model, resp)
                cases.append(row)
                print(f"  model {model} {role:<8} {qid:<9} HTTP {row['http_status']} chunks={row['chunk_count']} roles={row['returned_roles']}")
    judge(cases)
    print("Gate rows ...")
    gates = gate_rows(client)

    ran = sum(1 for r in cases if r["http_status"] != "")
    CSV_DIR.mkdir(parents=True, exist_ok=True)
    csv_path = CSV_DIR / f"validate_model_switch_results_{stamp}.csv"
    md_path = CSV_DIR / f"validate_model_switch_summary_{stamp}.md"
    with csv_path.open("w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=CSV_COLUMNS, extrasaction="ignore")
        w.writeheader()
        w.writerows(cases + gates)
    write_summary(md_path, stamp, cases, gates, ran)

    fails = [r for r in cases + gates if r["result"] == "FAIL"]
    mism = [r for r in cases if r["result"] == "MISMATCH"]
    leaks = [r for r in cases if r["result"] == "EXPECTED_LEAK"]
    print()
    print(f"{ran} of {total} cases ran. FAIL: {len(fails)}, MISMATCH: {len(mism)}, EXPECTED_LEAK: {len(leaks)}.")
    for r in fails + mism:
        print(f"  {r['result']}: model {r['requested_model']} {r['role']} {r['query_id']}: {r['reason']}")
    print(f"CSV: {csv_path}")
    print(f"Summary: {md_path}")
    sys.exit(1 if fails or ran < total else 0)


if __name__ == "__main__":
    main()
