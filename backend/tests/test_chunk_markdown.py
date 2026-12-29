from app.ingestion.chunking import chunk_markdown

NOTE = """---
tags: [reseau]
---
# Routage

Vue d'ensemble du routage et du NAT.

## NAT

- **PAT** : plusieurs machines derrière une seule adresse

```bash
# pas un titre
ip route
```

## Liens

- [[04 - Commutation et VLAN]]
- Retour à la [[00 - Carte]]
"""


def test_one_chunk_per_section_with_its_title():
    texts = [c.text for c in chunk_markdown(NOTE)]
    assert [t.split("\n")[0] for t in texts] == ["Routage", "Routage > NAT"]
    assert "# pas un titre" in texts[1]


def test_frontmatter_and_link_lists_are_dropped():
    joined = "\n".join(c.text for c in chunk_markdown(NOTE))
    assert "tags:" not in joined
    assert "[[" not in joined


def test_note_without_heading_is_kept():
    assert [c.text for c in chunk_markdown("Une phrase.")] == ["Une phrase."]
