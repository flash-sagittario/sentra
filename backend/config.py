import os
from dotenv import load_dotenv

load_dotenv(override=True)  # .env always wins over any pre-existing shell var

VALID_MODELS = {"A", "B", "C"}

# Default model for a request that sends no "model" field. A blank or missing value means C.
# The env value forgives capitals and outer spaces ("b " works as B). The request field does not:
# /query accepts only exactly "A", "B" or "C".
ACCESS_MODEL = (os.getenv("ACCESS_MODEL") or "C").strip().upper()

if ACCESS_MODEL not in VALID_MODELS:
    raise ValueError(f"ACCESS_MODEL must be one of {VALID_MODELS}, got '{ACCESS_MODEL}'")

# Only APP_ENV=dev counts as dev. Anything else, or unset, is not dev.
APP_ENV = (os.getenv("APP_ENV") or "").strip().lower()
IS_DEV = APP_ENV == "dev"

# Model A has no access control. It is allowed in dev, or anywhere when ALLOW_MODEL_A is exactly
# "true" (any capitals). "yes", "1" and typos count as off.
ALLOW_MODEL_A = (os.getenv("ALLOW_MODEL_A") or "").strip().lower() == "true"
MODEL_A_ALLOWED = IS_DEV or ALLOW_MODEL_A

# The models /query accepts right now. /health reports this list to the frontend picker.
ALLOWED_MODELS = ["A", "B", "C"] if MODEL_A_ALLOWED else ["B", "C"]

# A server whose default model is A must not start where A is not allowed, or every request
# that sends no "model" would run without access control.
if ACCESS_MODEL == "A" and not MODEL_A_ALLOWED:
    raise ValueError(
        "ACCESS_MODEL=A is not allowed here. Set APP_ENV=dev or ALLOW_MODEL_A=true, "
        "or choose B or C as the default."
    )

FRONTEND_ORIGINS = [
    o.strip()
    for o in os.getenv("FRONTEND_ORIGINS", "http://localhost:5173").split(",")
    if o.strip()
]

# Longest question /query accepts, in characters. gemini-embedding-001 silently truncates
# input past 2048 tokens; 2000 characters stays under that even for symbol-heavy or
# non-English text. Keep in sync with MAX_QUERY_CHARS in the frontend Composer.tsx.
MAX_QUERY_CHARS = 2000
