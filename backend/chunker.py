"""Split parser Markdown by heading first, then by size. Each chunk starts with "title > section"."""
import re

from langchain_text_splitters import RecursiveCharacterTextSplitter

CHUNK_SIZE = 800  # size of the text, the label is added on top
splitter = RecursiveCharacterTextSplitter(chunk_size=CHUNK_SIZE, chunk_overlap=100)

HEADING = re.compile(r"^(#+)\s+(.*)")
TABLE = re.compile(r"((?:^\|.*(?:\n|$))+)", re.M)


def _sections(markdown):
    """Yield (label, body) for the text under each heading."""
    title, path, body = "", {}, []

    def flush():
        text = "\n".join(body).strip()
        body.clear()
        if text:
            yield " > ".join([title] + [path[k] for k in sorted(path)]).strip(" >"), text

    for line in markdown.splitlines():
        match = HEADING.match(line)
        if not match:
            body.append(line)
            continue
        yield from flush()
        level, name = len(match.group(1)), match.group(2).strip()
        if level == 1:  # company name, then document title: the last one wins
            title, path = name, {}
        else:
            path = {k: v for k, v in path.items() if k < level}
            path[level] = name
    yield from flush()


def _split_table(table):
    """Cut a long table between rows and repeat the column names on every piece."""
    lines = table.strip().splitlines()
    head, rows = lines[:2], lines[2:]
    pieces, current = [], []
    for row in rows:
        if current and len("\n".join(head + current + [row])) > CHUNK_SIZE:
            pieces.append("\n".join(head + current))
            current = []
        current.append(row)
    pieces.append("\n".join(head + current))
    return pieces


def _split_body(body):
    if len(body) <= CHUNK_SIZE:
        return [body]
    pieces, text = [], ""
    for part in TABLE.split(body):
        if part.startswith("|") and len(part) > CHUNK_SIZE:
            pieces += splitter.split_text(text) + _split_table(part)
            text = ""
        else:
            text += part
    return pieces + splitter.split_text(text)


def chunk_markdown(markdown):
    return [f"{label}\n\n{piece}" if label else piece
            for label, body in _sections(markdown)
            for piece in _split_body(body)]
