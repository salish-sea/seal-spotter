"""Write a catalog the site can run on by itself, with no service: for a preview or a demo.

    python tools/export_preview.py web/public/catalog --samples 6

Each sample is a catalog photo held back from the seals, with the suggestions the matcher gives
when it has never seen that photo. In a preview, people's own photos are matched by eye.
"""

import argparse
import io
import json
import random
import sys
from pathlib import Path

from PIL import Image

sys.path.insert(0, str(Path(__file__).parent.parent / "service"))
from sealspotter.app import SUGGESTIONS, load_features, fill_matcher  # noqa: E402
from sealspotter.config import Settings  # noqa: E402
from sealspotter.db import SPECIES, Store  # noqa: E402
from sealspotter.matcher import Matcher  # noqa: E402
from sealspotter.storage import open_storage  # noqa: E402

SIZE = 640


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("out", type=Path)
    parser.add_argument("--samples", type=int, default=6)
    parser.add_argument("--seed", type=int, default=1, help="which photos become samples")
    args = parser.parse_args()

    settings = Settings()
    store, storage = Store(settings.data_dir / "sealspotter.db"), open_storage(settings)
    seals = store.seals(lambda key: key.removeprefix("web/"))
    matcher = Matcher(settings.miewid_path)
    fill_matcher(store, storage, matcher)

    # Chosen at random, not for how well they match, so the preview is a fair picture.
    chance = random.Random(args.seed)
    picks = [
        (seal, chance.choice(seal["photos"]))
        for seal in chance.sample([s for s in seals if len(s["photos"]) >= 5], args.samples)
    ]
    photo_ids = [p["id"] for s in seals for p in s["photos"]]
    for seal, photo in picks:
        seal["photos"].remove(photo)
        matcher.remove(photo["id"])
    samples = []
    for seal, photo in picks:
        ranking = matcher.rank(load_features(storage, matcher, photo["id"]))
        print(f"{seal['name']}: number {[c.seal_id for c in ranking].index(seal['id']) + 1}")
        suggestions = [
            {"sealId": c.seal_id, "photoId": c.photo_id, "probability": c.probability}
            for c in ranking[:SUGGESTIONS]
        ]
        sample = {"id": f"sample-{photo['id']}", "photo": photo, "date": None, "place": ""}
        samples.append({**sample, "suggestions": suggestions})

    args.out.mkdir(parents=True, exist_ok=True)
    for photo_id in photo_ids:
        image = Image.open(io.BytesIO(storage.get(f"web/{photo_id}.jpg")))
        image.thumbnail((SIZE, SIZE), Image.Resampling.LANCZOS)
        image.save(args.out / f"{photo_id}.jpg", quality=80)
    catalog = {"species": SPECIES, "seals": seals, "samples": samples}
    (args.out / "catalog.json").write_text(json.dumps(catalog, ensure_ascii=False))
    print(f"{len(photo_ids)} photos and catalog.json in {args.out}")


if __name__ == "__main__":
    main()
