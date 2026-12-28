from dataclasses import dataclass

from app.db.connection import get_connection

# Sized so that system prompt + excerpts + answer fit in the 8192-token context
# used for Ollama: a longer prompt is silently truncated.
OVERVIEW_MAX_CHUNKS = 20
OVERVIEW_MIN_CHUNKS = 8
OVERVIEW_CHUNK_CHARS = 900
MIN_CHUNK_CHARS = 120

OVERVIEW_SYSTEM_PROMPT = (
    "Tu es un enseignant qui rédige une fiche de révision approfondie à partir d'extraits de cours réels. "
    "La fiche doit APPRENDRE quelque chose de concret au lecteur, pas seulement lister des mots-clés. "
    "Interdiction stricte : ne te contente jamais de reformuler le nom du sujet ou de citer des termes sans "
    "les expliquer — ce serait inutile.\n\n"
    "Résumé (3 à 5 paragraphes) : explique les mécanismes, méthodes, définitions ou raisonnements réellement "
    "présents dans les extraits, pas un sommaire de titres. Si les extraits décrivent une méthode en plusieurs "
    "étapes, détaille ces étapes ; si un concept est défini, donne la définition précise ; si deux notions sont "
    "comparées ou opposées, explique la différence ; si un exemple concret apparaît, réutilise-le.\n\n"
    "Notions clés (4 à 8) : pour chaque notion, donne un concept court ET une explication de 2 à 4 phrases qui "
    "enseigne réellement ce que c'est, comment ça marche ou pourquoi c'est important — jamais une simple étiquette "
    "sans contenu.\n\n"
    "Ignore les passages techniques sans contenu de cours (dépendances, configuration, journaux, listes de "
    "réponses) : ne les résume pas. Si les extraits ne permettent pas d'expliquer une notion correctement, "
    "ne la retiens pas.\n\n"
    "Base-toi UNIQUEMENT sur les extraits fournis, dans la langue dominante des extraits, sans rien inventer au-delà."
)

OVERVIEW_SCHEMA = {
    "type": "object",
    "properties": {
        "summary": {
            "type": "string",
            "description": "Resume approfondi en 3-5 paragraphes expliquant les mecanismes/definitions "
            "reellement presents dans les extraits, pas un sommaire de titres",
        },
        "key_topics": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "concept": {"type": "string", "description": "Nom court de la notion"},
                    "explanation": {
                        "type": "string",
                        "description": "Explication concrete de 2 a 4 phrases qui enseigne reellement la notion",
                    },
                },
                "required": ["concept", "explanation"],
            },
            "minItems": 4,
            "maxItems": 8,
            "description": "Notions cles abordees, chacune avec une vraie explication",
        },
    },
    "required": ["summary", "key_topics"],
}


@dataclass
class SampledChunk:
    chunk_id: int
    text: str
    content_type: str
    relative_path: str
    page_start: int | None
    page_end: int | None
    line_start: int | None
    line_end: int | None


def _fetch_subject_rows(subject_id: int) -> list:
    with get_connection() as conn:
        return conn.execute(
            """
            SELECT c.id AS chunk_id, c.text, c.content_type, c.page_start, c.page_end,
                   c.line_start, c.line_end, sf.relative_path
            FROM chunks c
            JOIN source_files sf ON sf.id = c.source_file_id
            WHERE sf.subject_id = ?
            ORDER BY sf.id, c.chunk_index
            """,
            (subject_id,),
        ).fetchall()


def _to_sampled(r) -> SampledChunk:
    return SampledChunk(
        chunk_id=r["chunk_id"],
        text=r["text"],
        content_type=r["content_type"],
        relative_path=r["relative_path"],
        page_start=r["page_start"],
        page_end=r["page_end"],
        line_start=r["line_start"],
        line_end=r["line_end"],
    )


def _spread(items: list, n: int) -> list:
    """n items evenly spaced over the list (all of them if it is shorter)."""
    if len(items) <= n:
        return list(items)
    return [items[int(i * len(items) / n)] for i in range(n)]


def sample_subject_chunks(subject_id: int, limit: int = 32) -> list[SampledChunk]:
    """Structural sampling (not similarity search): spreads across the whole
    subject, code included. Used for quizzes; summaries use
    sample_overview_chunks instead."""
    return [_to_sampled(r) for r in _spread(_fetch_subject_rows(subject_id), limit)]


def _source_tier(relative_path: str) -> int:
    """0 = course documents, 1 = written notes, 2 = everything else (code,
    config, data). Based on the extension rather than content_type because
    .json/.csv/.xml files are stored as 'prose'."""
    path = relative_path.lower()
    if path.endswith((".pdf", ".docx", ".doc")):
        return 0
    if path.endswith((".md", ".txt")):
        return 1
    return 2


def _balanced_by_file(rows: list, limit: int) -> list:
    """Gives each file an equal share, so a 300-page PDF doesn't crowd out the
    others. Each file's share is spread from its beginning to its end."""
    by_file: dict[str, list] = {}
    for r in rows:
        by_file.setdefault(r["relative_path"], []).append(r)
    files = _spread(list(by_file.values()), limit)

    quotas = [0] * len(files)
    remaining = min(limit, sum(len(f) for f in files))
    while remaining:
        for i, f in enumerate(files):
            if remaining and quotas[i] < len(f):
                quotas[i] += 1
                remaining -= 1
    return [r for f, quota in zip(files, quotas) for r in _spread(f, quota)]


def sample_overview_chunks(subject_id: int, limit: int = OVERVIEW_MAX_CHUNKS) -> list[SampledChunk]:
    """Sampling for summaries: course documents first. Notes, then code, are
    only used to reach OVERVIEW_MIN_CHUNKS when the subject has too few."""
    seen_texts: set[str] = set()
    tiers: list[list] = [[], [], []]
    for r in _fetch_subject_rows(subject_id):
        text = " ".join(r["text"].split())
        # Title slides teach nothing; the same handout is often saved twice.
        if len(text) < MIN_CHUNK_CHARS or text in seen_texts:
            continue
        seen_texts.add(text)
        tiers[_source_tier(r["relative_path"])].append(r)

    picked: list = []
    for rows in tiers:
        target = OVERVIEW_MIN_CHUNKS if picked else limit
        if len(picked) < target:
            picked += _balanced_by_file(rows, target - len(picked))
    return [_to_sampled(r) for r in picked]


def is_usable_overview(result: dict) -> bool:
    """Small local models sometimes return schema-shaped garbage (a summary
    reduced to ':[{'). Better to report a failure than to store it."""
    summary = result.get("summary")
    topics = result.get("key_topics")
    if not isinstance(summary, str) or len(summary.split()) < 40:
        return False
    if not isinstance(topics, list) or len(topics) < 3:
        return False
    return all(
        isinstance(t, dict) and str(t.get("concept", "")).strip() and len(str(t.get("explanation", "")).split()) >= 8
        for t in topics
    )


def pick_examples(chunks: list[SampledChunk], n: int = 4) -> list[SampledChunk]:
    """Verbatim excerpts straight from the corpus (no LLM paraphrasing) so
    citations are guaranteed accurate. Prefers substantial prose, one per
    distinct file, falling back to code if there isn't enough prose."""
    prose = [c for c in chunks if c.content_type == "prose" and len(c.text) > 120]
    code = [c for c in chunks if c.content_type == "code" and len(c.text) > 60]

    examples: list[SampledChunk] = []
    seen_files: set[str] = set()
    for chunk in [*prose, *code]:
        if chunk.relative_path in seen_files:
            continue
        examples.append(chunk)
        seen_files.add(chunk.relative_path)
        if len(examples) >= n:
            break
    return examples


def build_overview_prompt(subject_name: str, chunks: list[SampledChunk]) -> str:
    context = "\n\n".join(f"[{i}] ({c.relative_path})\n{c.text[:OVERVIEW_CHUNK_CHARS]}" for i, c in enumerate(chunks, start=1))
    return f"Sujet : {subject_name}\n\nExtraits de cours :\n\n{context}"
