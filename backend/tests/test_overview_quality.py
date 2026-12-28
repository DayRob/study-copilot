import asyncio

import pytest
from fastapi import HTTPException

from app.api import subjects
from app.config import get_settings
from app.db.connection import get_connection, init_db
from app.ingestion.walker import discover_files
from app.obsidian.export import export_to_obsidian
from app.rag import overview

GOOD = {
    "summary": "mot " * 60,
    "key_topics": [{"concept": f"Notion {i}", "explanation": "une explication assez longue pour être utile ici"} for i in range(4)],
}


@pytest.fixture
def db(tmp_path, monkeypatch):
    monkeypatch.setenv("DB_PATH", str(tmp_path / "t.db"))
    monkeypatch.setenv("OBSIDIAN_VAULT_PATH", str(tmp_path / "vault"))
    get_settings.cache_clear()
    init_db()
    yield tmp_path
    get_settings.cache_clear()


def add_subject(name, files):
    """files: {relative_path: number of chunks, or list of texts}"""
    with get_connection() as conn:
        sid = conn.execute("INSERT INTO subjects (year, name, root_path) VALUES ('4A', ?, '')", (name,)).lastrowid
        for path, content in files.items():
            texts = content if isinstance(content, list) else [f"{path} passage {i} " + "x" * 150 for i in range(content)]
            fid = conn.execute(
                "INSERT INTO source_files (subject_id, relative_path, absolute_path, file_type, content_hash, last_ingested_at)"
                " VALUES (?, ?, ?, 'x', 'h', 'd')", (sid, path, f"{name}/{path}"),
            ).lastrowid
            for i, t in enumerate(texts):
                conn.execute("INSERT INTO chunks (source_file_id, content_type, text, chunk_index) VALUES (?, 'prose', ?, ?)", (fid, t, i))
        conn.commit()
    return sid


def sources(chunks):
    return [c.relative_path for c in chunks]


def test_walker_skips_tooling_files_but_keeps_course_files(tmp_path):
    root = tmp_path / "4A" / "DevNet"
    keep = ["cours.pdf", "inventaire.json", "app.py", "notes.md"]
    for name in [*keep, "package-lock.json", "Package.json", "locales/fr.json"]:
        path = root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text("x")
    assert sorted(f.absolute_path.name for f in discover_files([tmp_path / "4A"])) == sorted(keep)


def test_course_documents_are_not_drowned_by_code(db):
    sid = add_subject("DevNet", {"data.json": 300, "README.md": 50, "TP.pdf": 30})
    assert set(sources(overview.sample_overview_chunks(sid))) == {"TP.pdf"}


def test_short_subject_is_topped_up_without_drowning(db):
    sid = add_subject("Projet", {"src.py": 300, "sujet.pdf": 3, "notes.md": 2})
    picked = sources(overview.sample_overview_chunks(sid))
    assert picked.count("sujet.pdf") == 3
    assert picked.count("notes.md") == 2
    assert len(picked) == overview.OVERVIEW_MIN_CHUNKS


def test_notes_or_code_only_subjects_still_work(db):
    assert len(overview.sample_overview_chunks(add_subject("Notes", {"a.md": 40}))) == overview.OVERVIEW_MAX_CHUNKS
    assert len(overview.sample_overview_chunks(add_subject("Code", {"a.py": 5}))) == 5
    assert overview.sample_overview_chunks(add_subject("Vide", {})) == []


def test_large_pdf_does_not_crowd_out_small_ones(db):
    picked = sources(overview.sample_overview_chunks(add_subject("Ports", {"gros.pdf": 400, "petit.pdf": 5, "moyen.pdf": 30})))
    assert len(picked) == 20
    assert picked.count("petit.pdf") == 5


def test_duplicates_and_title_slides_are_dropped(db):
    text = "contenu de cours " * 20
    sid = add_subject("Double", {"CR/TP.pdf": [text, "Titre"], "CODE/TP.pdf": [text]})
    assert len(overview.sample_overview_chunks(sid)) == 1


def test_quiz_sampling_still_includes_code(db):
    sid = add_subject("DevOps", {"cours.pdf": 20, "main.py": 20})
    assert "main.py" in sources(overview.sample_subject_chunks(sid, limit=10))


@pytest.mark.parametrize("bad", [
    {}, {**GOOD, "summary": ":[{"}, {**GOOD, "key_topics": []},
    {**GOOD, "key_topics": [{"concept": "a", "explanation": "trop court"}] * 4},
])
def test_garbage_is_rejected(bad):
    assert not overview.is_usable_overview(bad)
    assert overview.is_usable_overview(GOOD)


def test_garbage_does_not_replace_the_stored_overview(db, monkeypatch):
    sid = add_subject("Cyber", {"cours.pdf": 10})

    class Provider:
        result = GOOD

        async def complete_structured(self, *args, **kwargs):
            return self.result

    monkeypatch.setattr(subjects, "get_llm_provider", Provider)
    asyncio.run(subjects.regenerate_subject_overview(sid))
    Provider.result = {**GOOD, "summary": ":[{"}
    with pytest.raises(HTTPException) as err:
        asyncio.run(subjects.regenerate_subject_overview(sid))
    assert err.value.status_code == 502
    assert asyncio.run(subjects.get_subject_overview(sid))["summary"] == GOOD["summary"]


def test_export_merges_case_variants_and_removes_only_generated_leftovers(db):
    import json

    ids = [add_subject("A", {"a.pdf": 1}), add_subject("B", {"b.pdf": 1})]
    with get_connection() as conn:
        for sid, concept in zip(ids, ["Security", "security"]):
            conn.execute(
                "INSERT INTO subject_overviews VALUES (?, 's', ?, '[]', '[]', 'd', 'm')",
                (sid, json.dumps([{"concept": concept, "explanation": f"explication {sid}"}])),
            )
        conn.commit()
    concepts = db / "vault" / "Cours CPE" / "_Concepts"
    concepts.mkdir(parents=True)
    (concepts / "Ancien.md").write_text("# Ancien\n\n*Abordé dans 1 sujet(s).*\n", encoding="utf-8")
    (concepts / "Perso.md").write_text("# Ma note\n\nÀ garder\n", encoding="utf-8")

    export_to_obsidian()

    assert sorted(p.name for p in concepts.iterdir()) == ["Perso.md", "Security.md"]
    card = (concepts / "Security.md").read_text(encoding="utf-8")
    assert all(f"explication {sid}" in card for sid in ids)


def test_subject_list_tells_which_subjects_have_a_summary(db, monkeypatch):
    with_summary = add_subject("Avec", {"a.pdf": 10})
    add_subject("Sans", {"b.pdf": 10})

    class Provider:
        async def complete_structured(self, *args, **kwargs):
            return GOOD

    monkeypatch.setattr(subjects, "get_llm_provider", Provider)
    asyncio.run(subjects.regenerate_subject_overview(with_summary))
    assert {s["name"]: s["has_overview"] for s in subjects.list_subjects()} == {"Avec": True, "Sans": False}
