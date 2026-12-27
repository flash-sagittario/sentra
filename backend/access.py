"""Document access label, worked out from the chunks an answer cited.

Levels: "all" (public documents only), "hr", "legal", "admin". Admin can always view.
"""

PUBLIC = "all"


def file_level(chunk_role: str | None) -> str:
    """Level needed to view one file. An unknown tag counts as "admin", the strictest."""
    if chunk_role == "public":
        return PUBLIC
    return chunk_role if chunk_role in ("hr", "legal", "admin") else "admin"


def describe_sources(filenames: list[str], chunks: list[dict]) -> tuple[list[dict], str | None]:
    """Return ([{"filename", "access"}], answer level). The level is None without sources."""
    roles = {c.get("filename") or "unknown": c.get("role") for c in chunks}
    sources = [{"filename": n, "access": file_level(roles.get(n))} for n in filenames]
    if not sources:
        return [], None
    restricted = {s["access"] for s in sources} - {PUBLIC}
    if not restricted:
        level = PUBLIC
    elif len(restricted) == 1:
        level = restricted.pop()
    else:
        level = "admin"  # for example hr and legal together: only Admin can view both
    return sources, level
