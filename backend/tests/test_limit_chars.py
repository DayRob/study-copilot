from types import SimpleNamespace

from app.rag.qa import limit_chars

CHUNKS = [SimpleNamespace(text="a" * 60), SimpleNamespace(text="b" * 30), SimpleNamespace(text="c" * 30)]


def test_keeps_the_closest_excerpts_that_fit():
    assert limit_chars(CHUNKS, 100) == CHUNKS[:2]


def test_always_keeps_one():
    assert limit_chars(CHUNKS, 10) == CHUNKS[:1]


def test_zero_means_no_limit():
    assert limit_chars(CHUNKS, 0) == CHUNKS
