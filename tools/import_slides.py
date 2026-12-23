"""Load a catalog kept as slides, one seal to a slide, into Seal Spotter.

    pip install './service[import]'
    python tools/import_slides.py deck.pptx catalogs/shilshole.json

The deck is Google Slides' File > Download > PowerPoint. Each seal's slide has its name and code as
the title, its marks and encounters as the text, and its photos in three rows: right, front, left.
Settings come from the same environment variables as the service, so with S3_BUCKET set the photos
go to S3. Running it again updates the seals it made before; it never touches reviewers' work.
"""

import io
import json
import re
import sys
import uuid
from pathlib import Path

from PIL import Image
from pptx import Presentation
from pptx.enum.shapes import MSO_SHAPE_TYPE

sys.path.insert(0, str(Path(__file__).parent.parent / "service"))
from sealspotter import images  # noqa: E402
from sealspotter.config import Settings  # noqa: E402
from sealspotter.db import Store, seal_id as make_seal_id  # noqa: E402
from sealspotter.storage import open_storage  # noqa: E402

CODE = re.compile(r"\b[A-Z]?SB-\d{3}\b")
DATE = re.compile(r"^(\d{1,2})/(\d{1,2})/(\d{4}|\d{2})\b[\s,:]*(?:on\s+)?(.*)$")
COUNT = re.compile(r"^(encounters?\b|\d+ occurrences|source album)", re.IGNORECASE)
SECTIONS = {"dark w/": "dark", "brown w/": "brown", "mixed": "mixed", "light w/": "light"}
MIN_SIDE = 80


def lines(shape) -> list[str]:
    text = shape.text_frame.text.replace("\x0b", "\n")
    return [line.strip() for line in text.split("\n") if line.strip()]


def place_and_note(text: str) -> tuple[str, str]:
    """'Ballard locks (w/ Aero)' is the place Ballard Locks, and a note."""
    note = " ".join(re.findall(r"\(([^)]*)\)", text))
    place = re.sub(r"\([^)]*\)", "", text).strip(" ,;:")
    lower = place.lower()
    if "ballard" in lower or lower == "locks":
        return "Ballard Locks", note
    if "gg shallows" in lower or "bigg" in lower:
        return "Golden Gardens shallows", note
    if "jetty" in lower or "breakwater" in lower:
        return "Shilshole jetty", note or place
    if "shilshole" in lower or "shishole" in lower:
        return "Shilshole Bay", note or place
    return ("" if lower == "unknown" else place), note


def read_slide(slide, number: int, pelage: str, width: int, rules: dict) -> dict | None:
    texts = [s for s in slide.shapes if s.is_placeholder and s.has_text_frame]
    title = " ".join(lines(texts[0])) if texts else ""
    code = CODE.search(title)
    if not code:
        return None
    name = CODE.sub("", title).strip(" ?")
    codes = rules["codes"]
    key = f"{name} (slide {number})" if f"{name} (slide {number})" in codes else name
    marks, encounters = [], []
    for line in (line for shape in texts[1:] for line in lines(shape)):
        dated = DATE.match(line)
        if dated:
            month, day, year, rest = dated.groups()
            place, note = place_and_note(rest)
            encounters.append((f"{int(year) % 100 + 2000}-{int(month):02}-{int(day):02}", place, note))
        elif not COUNT.match(line):
            marks.append(line)
    photos = []
    skip = rules["skip_images"].get(str(number), [])
    for index, shape in enumerate(s for s in slide.shapes if s.shape_type == MSO_SHAPE_TYPE.PICTURE):
        if index in skip:
            continue
        image = Image.open(io.BytesIO(shape.image.blob)).convert("RGB")
        box = (
            max(0, shape.crop_left) * image.width,
            max(0, shape.crop_top) * image.height,
            (1 - max(0, shape.crop_right)) * image.width,
            (1 - max(0, shape.crop_bottom)) * image.height,
        )
        if min(box[2] - box[0], box[3] - box[1]) < MIN_SIDE:
            continue
        middle = (shape.top + shape.height / 2) / width
        side = "right" if middle < 0.18 else "front" if middle < 0.355 else "left"
        photos.append((index, side, image.crop([round(v) for v in box])))
    return {
        "slide": number,
        "name": name,
        "code": codes.get(key, code.group()),
        "pelage": pelage,
        "marks": "\n".join(marks),
        "encounters": encounters,
        "photos": photos,
    }


def read_deck(path: str, rules: dict) -> list[dict]:
    deck = Presentation(path)
    seals, pelage = [], None
    for number, slide in enumerate(deck.slides, 1):
        titles = [lines(s) for s in slide.shapes if s.is_placeholder and s.has_text_frame]
        heading = " ".join(titles[0]).lower() if titles else ""
        for start, value in SECTIONS.items():
            if heading.startswith(start):
                pelage = value
        if pelage:
            seal = read_slide(slide, number, pelage, deck.slide_width, rules)
            if seal:
                seals.append(seal)
    return seals


def main(deck: str, rules_path: str) -> None:
    rules = json.loads(Path(rules_path).read_text())
    seals = read_deck(deck, rules)
    codes = [s["code"] for s in seals if s["code"]]
    clashes = {code for code in codes if codes.count(code) > 1}
    if clashes:
        sys.exit(f"Two slides share a code. Settle it in {rules_path}: {', '.join(sorted(clashes))}")

    settings = Settings()
    store, storage = Store(settings.data_dir / "sealspotter.db"), open_storage(settings)
    catalog = rules["catalog"]

    def seed(*parts) -> uuid.UUID:
        """The same thing gets the same id on every import."""
        return uuid.uuid5(uuid.NAMESPACE_URL, "/".join(["sealspotter.net", catalog, *map(str, parts)]))

    def stable(*parts) -> str:
        return seed(*parts).hex

    for seal in seals:
        # A seal with a code is known by it; one without is known by its name and slide.
        seal_id = make_seal_id(seed(seal["code"] or f"{seal['name']}@{seal['slide']}"))
        for index, _, image in seal["photos"]:
            storage.put(f"web/{stable(seal_id, index)}.jpg", images.web_jpeg(image), "image/jpeg")
        with store.write() as db:
            db.execute(
                "INSERT INTO seals (id, catalog, code, name, pelage, marks) VALUES (?, ?, ?, ?, ?, ?)"
                " ON CONFLICT (id) DO UPDATE SET name = excluded.name, pelage = excluded.pelage, marks = excluded.marks",
                (seal_id, catalog, seal["code"], seal["name"], seal["pelage"], seal["marks"]),
            )
            for index, side, image in seal["photos"]:
                db.execute(
                    "INSERT INTO photos (id, seal_id, side, width, height, credit, license) VALUES (?, ?, ?, ?, ?, ?, ?)"
                    " ON CONFLICT (id) DO UPDATE SET side = excluded.side, license = excluded.license",
                    (stable(seal_id, index), seal_id, side, image.width, image.height, rules["credit"], rules["license"]),
                )
            db.execute("DELETE FROM encounters WHERE seal_id = ? AND sighting_id IS NULL", (seal_id,))
            for index, (date, place, note) in enumerate(seal["encounters"]):
                db.execute(
                    "INSERT INTO encounters (id, seal_id, observed_on, place, note) VALUES (?, ?, ?, ?, ?)",
                    (stable(seal_id, "encounter", index), seal_id, date, place, note),
                )
    photos = sum(len(s["photos"]) for s in seals)
    encounters = sum(len(s["encounters"]) for s in seals)
    print(f"{len(seals)} seals, {photos} photos, {encounters} encounters")
    print("without a code:", ", ".join(f"{s['name']} (slide {s['slide']})" for s in seals if not s["code"]) or "none")


if __name__ == "__main__":
    main(*sys.argv[1:3])
