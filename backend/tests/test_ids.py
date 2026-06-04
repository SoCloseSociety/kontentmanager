from __future__ import annotations

from app.utils.ids import new_id, slugify


def test_slugify_accents_and_spaces() -> None:
    assert slugify("Sunset Villa") == "sunset-villa"
    assert slugify("Éléphants à Koh Samui") == "elephants-a-koh-samui"
    assert slugify("  ---  ") == "project"


def test_ids_unique_and_prefixed() -> None:
    a = new_id("prj_")
    b = new_id("prj_")
    assert a != b
    assert a.startswith("prj_")
