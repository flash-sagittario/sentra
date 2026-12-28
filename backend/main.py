import logging
import os

import httpx
import jwt
from jwt import PyJWKClient
from dotenv import load_dotenv
from fastapi import FastAPI, Header, HTTPException, Request
from fastapi.responses import JSONResponse
from google import genai

from config import (
    ACCESS_MODEL,
    ALLOWED_MODELS,
    FRONTEND_ORIGINS,
    MAX_QUERY_CHARS,
    MODEL_A_ALLOWED,
    VALID_MODELS,
)
from fastapi.middleware.cors import CORSMiddleware
from prompts import build_prompt, append_sources, cited_filenames, NO_INFO_REPLY
from access import describe_sources

load_dotenv()

app = FastAPI()

logger = logging.getLogger("uvicorn.error")


# Turns any crash nobody caught into a normal 500 response. It must stay ABOVE the
# CORS middleware: the one added last runs outermost, so CORS wraps this one and adds
# its headers to the 500. Without them the browser reports "cannot reach the server".
@app.middleware("http")
async def catch_unhandled_errors(request: Request, call_next):
    try:
        return await call_next(request)
    except Exception:
        # Full traceback goes to the server terminal only, never to the browser.
        logger.exception("Unhandled error on %s %s", request.method, request.url.path)
        return JSONResponse(status_code=500, content={"detail": "Internal server error"})


app.add_middleware(
    CORSMiddleware,
    allow_origins=FRONTEND_ORIGINS,
    allow_methods=["GET", "POST"],
    allow_headers=["Authorization", "Content-Type"],
)

# Time limits for the outside calls, in seconds. They only stop a call that is stuck; a normal
# answer is not slowed down. Gemini rejects limits under 10 s. Together they match the browser's 30 s.
EMBED_TIMEOUT_S = 10
SEARCH_TIMEOUT_S = 5
GENERATE_TIMEOUT_S = 15

SUPABASE_URL = os.environ["SUPABASE_URL"]
SUPABASE_PUBLISHABLE_KEY = os.environ["SUPABASE_KEY"]
SUPABASE_SERVICE_KEY = os.environ.get("SUPABASE_SERVICE_KEY")  # only required for Model A/B
GEMINI_API_KEY = os.environ["GEMINI_API_KEY"]
GEMINI_MODEL = os.environ["GEMINI_MODEL"]

gemini_client = genai.Client(api_key=GEMINI_API_KEY)

# Section 5A access matrix: which chunk tags each role may read.
# Must match backend/sql/rls_chunks_policy.sql.
ALLOWED_TAGS = {
    "admin": {"admin", "hr", "legal", "public"},
    "hr": {"hr", "public"},
    "legal": {"legal", "public"},
    "employee": {"public"},
}


# Public keys used to verify Supabase tokens. Fetched once and cached, so
# verification adds no network call per request.
_jwks_client = PyJWKClient(
    f"{SUPABASE_URL}/auth/v1/.well-known/jwks.json",
    headers={"apikey": SUPABASE_PUBLISHABLE_KEY},
)


def decode_role_from_jwt(access_token: str) -> str:
    """Verify the JWT signature and expiry, then read the role claim.
    Reads app_metadata (admin-only) to match the RLS policy, never
    user_metadata (user-editable)."""
    try:
        signing_key = _jwks_client.get_signing_key_from_jwt(access_token)
        payload = jwt.decode(
            access_token,
            signing_key.key,
            algorithms=["ES256"],
            audience="authenticated",
        )
    except Exception:
        raise HTTPException(status_code=401, detail="Invalid or expired token")
    return payload.get("app_metadata", {}).get("role", "")


# What each model does, for the one log line per request.
MODEL_PATHS = {"A": "no_filter", "B": "app_filter", "C": "rls"}


def resolve_model(payload: dict) -> str:
    """Pick the model for this request. No "model" field means the ACCESS_MODEL default.
    Only exactly "A", "B" or "C" is accepted; Model A is refused where it is not allowed."""
    requested = payload.get("model")
    if requested is None:
        model = ACCESS_MODEL
    elif isinstance(requested, str) and requested in VALID_MODELS:
        model = requested
    else:
        raise HTTPException(status_code=400, detail="Invalid 'model' field")
    if model == "A" and not MODEL_A_ALLOWED:
        raise HTTPException(status_code=403, detail="Model not available")
    return model


@app.get("/health")
def health_check():
    # "models" is what the frontend picker lists right now.
    return {"status": "ok", "models": ALLOWED_MODELS}


@app.post("/query")
def query_chunks(payload: dict, authorization: str = Header(...)):
    if not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Missing or malformed Authorization header")
    access_token = authorization.removeprefix("Bearer ")

    query_text = payload.get("query")
    if not isinstance(query_text, str) or not query_text.strip():
        raise HTTPException(status_code=400, detail="Missing 'query' field")
    query_text = query_text.strip()
    # Reject instead of letting the embedding model silently cut the question short.
    if len(query_text) > MAX_QUERY_CHARS:
        raise HTTPException(
            status_code=422,
            detail=f"Question is too long: {len(query_text)} characters, the limit is {MAX_QUERY_CHARS}.",
        )

    # Checked before any outside call, so a refused request costs nothing.
    model = resolve_model(payload)
    if model == "A":
        # Model A skips role filtering but still needs a real login.
        decode_role_from_jwt(access_token)
    logger.info("query model=%s path=%s", model, MODEL_PATHS[model])

    try:
        embed_response = gemini_client.models.embed_content(
            model="gemini-embedding-001",
            contents=query_text,
            config={
                "task_type": "RETRIEVAL_QUERY",
                "output_dimensionality": 768,
                "http_options": {"timeout": EMBED_TIMEOUT_S * 1000},  # milliseconds
            },
        )
    except Exception:
        logger.exception("Embedding failed")
        raise HTTPException(status_code=503, detail="Search failed")
    query_embedding = embed_response.embeddings[0].values

    if model == "C":
        # Retrieval-layer enforcement: pass the user's own JWT, Postgres RLS
        # on `chunks` filters results by role before they reach us.
        apikey = SUPABASE_PUBLISHABLE_KEY
        auth_header = f"Bearer {access_token}"
        match_count = 5
    else:
        # Models A and B bypass RLS with the service key; enforcement (or
        # the lack of it) happens here in Python instead of in Postgres.
        if not SUPABASE_SERVICE_KEY:
            logger.error("SUPABASE_SERVICE_KEY is not set, it is required for Model %s", model)
            raise HTTPException(status_code=500, detail="Server configuration error")
        apikey = SUPABASE_SERVICE_KEY
        auth_header = f"Bearer {SUPABASE_SERVICE_KEY}"
        # over-fetch for Model B since it discards non-matching roles after the call
        match_count = 20 if model == "B" else 5

    try:
        response = httpx.post(
            f"{SUPABASE_URL}/rest/v1/rpc/match_chunks",
            headers={
                "apikey": apikey,
                "Authorization": auth_header,
                "Content-Type": "application/json",
            },
            json={"query_embedding": query_embedding, "match_count": match_count},
            timeout=SEARCH_TIMEOUT_S,
        )
    except httpx.HTTPError:
        logger.exception("Database search failed")
        raise HTTPException(status_code=503, detail="Search failed")
    if response.status_code != 200:
        logger.error("Database search returned %s: %s", response.status_code, response.text)
        # Keep the status code: a 401 here is what signs the person out in Model C.
        raise HTTPException(status_code=response.status_code, detail="Search failed")

    chunks = response.json()

    if model == "B":
        # Application-layer enforcement: filter to the caller's role (or
        # public docs) in Python, then trim back down to the usual top 5.
        user_role = decode_role_from_jwt(access_token)
        allowed = ALLOWED_TAGS.get(user_role, {"public"})
        chunks = [c for c in chunks if c.get("role") in allowed][:5]

    # Model A: no filtering at all, whatever comes back goes out (dev-only, insecure by design)

    if not chunks:
        return {"answer": NO_INFO_REPLY, "chunks": [], "sources": [], "access": None, "model_used": model}
 
    prompt = build_prompt(query_text, chunks)
    try:
        gen = gemini_client.models.generate_content(
            model=GEMINI_MODEL,
            contents=prompt,
            config={"http_options": {"timeout": GENERATE_TIMEOUT_S * 1000}},
        )
    except Exception:
        logger.exception("Generation failed")
        raise HTTPException(status_code=503, detail="Generation failed")

    generated = gen.text or NO_INFO_REPLY
    answer = append_sources(generated, chunks)
    sources, access = describe_sources(cited_filenames(generated, chunks), chunks)
    if NO_INFO_REPLY in answer:
        answer = NO_INFO_REPLY

    return {"answer": answer, "chunks": chunks, "sources": sources, "access": access, "model_used": model}