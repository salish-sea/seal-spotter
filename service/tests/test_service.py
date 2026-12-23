import io
import time

import numpy as np
import pytest
from fastapi.testclient import TestClient
from PIL import Image

from sealspotter import auth, images
from sealspotter.app import create_app
from sealspotter.config import Settings
from sealspotter.matcher import Matcher

SITE = "https://sealspotter.net"
REVIEWER = "expert@example.org"


def coat(seed: int, shift: int = 0, light: float = 1.0) -> Image.Image:
    """A made-up coat: dark spots on grey, the same spots for the same seed."""
    rng = np.random.default_rng(seed)
    y, x = np.mgrid[0:480, 0:640]
    shade = np.full((480, 640), 170.0)
    for cx, cy, r in zip(rng.uniform(40, 600, 70), rng.uniform(40, 440, 70), rng.uniform(5, 18, 70)):
        shade -= 110 * np.exp(-(((x - cx - shift) ** 2 + (y - cy) ** 2) / (2 * r**2)))
    noise = np.random.default_rng(seed + shift + 1000).normal(0, 5, shade.shape)
    return Image.fromarray(np.clip((shade + noise) * light, 0, 255).astype(np.uint8)).convert("RGB")


def jpeg(image: Image.Image, **options) -> bytes:
    out = io.BytesIO()
    image.save(out, "JPEG", quality=92, **options)
    return out.getvalue()


@pytest.fixture
def client(tmp_path):
    settings = Settings(
        data_dir=tmp_path,
        s3_bucket="",
        site_origins=[SITE],
        reviewers=[REVIEWER],
        session_key="test",
        miewid_path=tmp_path / "none",
    )
    app = create_app(settings)
    store, storage = app.state.store, app.state.storage
    for n in range(8):
        with store.write() as db:
            db.execute("INSERT INTO seals (id, catalog, code, name) VALUES (?, 'test', ?, ?)", (f"s{n}", f"T-{n}", f"Seal {n}"))
            db.execute("INSERT INTO photos (id, seal_id, side, width, height) VALUES (?, ?, 'left', 640, 480)", (f"p{n}", f"s{n}"))
        storage.put(f"web/p{n}.jpg", jpeg(coat(n)))
    with TestClient(app, base_url="https://api.sealspotter.net", headers={"origin": SITE}) as client:
        assert app.state.ready.wait(30)
        client.settings, client.store, client.storage = settings, store, storage
        yield client


def upload(client, body: bytes, **changes):
    data = {"box": "[0, 0, 1, 1]", "side": "left", "agreed": "true", "date": "2026-06-01", "place": "Ballard Locks"}
    return client.post("/api/sightings", files={"photo": ("seal.jpg", body)}, data={**data, **changes})


def sign_in(client, email=REVIEWER):
    client.cookies.set(auth.COOKIE, auth.make_session(email, client.settings))


def test_a_seal_is_found_by_its_spots(client):
    reply = upload(client, jpeg(coat(5, shift=14, light=0.8)))
    assert reply.status_code == 200
    suggestions = reply.json()["sighting"]["suggestions"]
    assert suggestions[0]["sealId"] == "s5"
    assert len(suggestions) == 8


def test_a_confirmed_photo_joins_the_catalog_and_the_matcher(client):
    reply = upload(client, jpeg(coat(5, shift=14))).json()
    sighting = reply["sighting"]
    url = f"/api/sightings/{sighting['id']}/proposal"
    assert client.post(url, json={"answer": "match", "seal_id": "s5"}).status_code == 404  # no token
    said = client.post(url, json={"answer": "match", "seal_id": "s5"}, headers={"x-sighting-token": reply["token"]})
    assert said.status_code == 200
    seal = next(s for s in client.get("/api/catalog").json()["seals"] if s["id"] == "s5")
    assert len(seal["photos"]) == 1, "an uploader's word is not enough"

    sign_in(client)
    assert client.get("/api/review").json()["sightings"][0]["proposedSealId"] == "s5"
    client.post(f"/api/review/{sighting['id']}", json={"decision": "match", "seal_id": "s5"})
    assert client.get("/api/review").json()["sightings"] == []
    seal = next(s for s in client.get("/api/catalog").json()["seals"] if s["id"] == "s5")
    assert len(seal["photos"]) == 2
    assert seal["encounters"] == [{"date": "2026-06-01", "place": "Ballard Locks", "note": ""}]
    assert client.get("/api/health").json()["photos"] == 9
    assert client.storage.get("backups/latest.db")

    rows = client.get("/api/export/pairs.csv").text.splitlines()
    assert len(rows) == 9 and rows[1].split(",")[2:6] == ["s5", "s5", "1", "1"]


def test_changing_a_decision_undoes_the_first(client):
    sign_in(client)
    sighting = upload(client, jpeg(coat(50))).json()["sighting"]["id"]
    new = client.post(f"/api/review/{sighting}", json={"decision": "new", "name": "Comet", "pelage": "dark"}).json()
    assert new["sealId"].startswith("HS-") and len(new["sealId"]) == 8
    client.post(f"/api/review/{sighting}", json={"decision": "reject"})
    comet = next(s for s in client.get("/api/catalog").json()["seals"] if s["id"] == new["sealId"])
    assert comet["photos"] == [] and comet["encounters"] == []
    assert client.get("/api/health").json()["photos"] == 8
    assert len(client.store.all("SELECT * FROM reviews")) == 2


def test_two_seals_cannot_share_a_name(client):
    sign_in(client)
    sighting = upload(client, jpeg(coat(50))).json()["sighting"]["id"]
    assert client.post(f"/api/review/{sighting}", json={"decision": "new", "name": "seal 3"}).status_code == 422


def test_only_listed_reviewers_decide(client):
    sighting = upload(client, jpeg(coat(1))).json()["sighting"]["id"]
    decide = lambda: client.post(f"/api/review/{sighting}", json={"decision": "reject"}).status_code  # noqa: E731
    assert decide() == 401
    sign_in(client, "stranger@example.org")
    assert decide() == 401
    client.cookies.set(auth.COOKIE, auth.make_session(REVIEWER, client.settings)[:-1] + "0x")
    assert decide() == 401 and client.get("/api/review").status_code == 401


def test_other_sites_cannot_post(client):
    client.headers["origin"] = "https://evil.example"
    assert upload(client, jpeg(coat(1))).status_code == 403


def test_the_public_copy_has_no_metadata(client):
    exif = Image.Exif()
    exif[0x010F] = "Camera"
    exif.get_ifd(0x8825)[2] = (47.0, 39.0, 56.0)
    photo = upload(client, jpeg(coat(2), exif=exif)).json()["sighting"]["photo"]
    public = Image.open(io.BytesIO(client.storage.get(f"web/{photo['id']}.jpg")))
    assert not public.getexif()
    assert Image.open(io.BytesIO(client.storage.get(f"originals/{photo['id']}"))).getexif()
    assert client.get(photo["url"]).status_code == 200
    assert client.get(f"/media/originals/{photo['id']}").status_code == 404


def test_a_sideways_photo_is_turned_before_it_is_cropped():
    exif = Image.Exif()
    exif[0x0112] = 6
    upright = images.read(jpeg(coat(1), exif=exif))
    assert upright.size == (480, 640)


@pytest.mark.parametrize(
    "body, changes, says",
    [
        (b"not a photo", {}, "could not be read"),
        (None, {"box": "[0.5, 0.5, 0.52, 0.52]"}, "too small"),
        (None, {"box": "[1, 2]"}, "box"),
        (None, {"box": "[0, 0, NaN, 1]"}, "box"),
        (None, {"agreed": "false"}, "agree"),
        (None, {"date": "2999-01-01"}, "future"),
        (None, {"date": "yesterday"}, "date"),
    ],
)
def test_a_bad_upload_says_what_is_wrong(client, body, changes, says):
    reply = upload(client, body or jpeg(coat(1)), **changes)
    assert reply.status_code == 422 and says in reply.json()["detail"]
    assert client.store.all("SELECT * FROM sightings") == []


def test_uploads_are_limited(client):
    client.settings.uploads_per_hour = 2
    assert [upload(client, jpeg(coat(1))).status_code for _ in range(3)] == [200, 200, 429]


def test_people_can_upload_while_the_matcher_is_broken(client):
    client.app.state.ready.clear()
    reply = upload(client, jpeg(coat(1)))
    assert reply.status_code == 200 and reply.json()["sighting"]["suggestions"] == []


def test_a_photo_with_no_detail_still_ranks():
    matcher = Matcher(calibration={})
    for n in range(4):
        matcher.add(f"p{n}", f"s{n}", matcher.features(np.asarray(coat(n))))
    blank = matcher.features(np.full((200, 200, 3), 128, np.uint8))
    assert len(matcher.rank(blank)) == 4


def test_features_survive_the_cache():
    matcher = Matcher(calibration={})
    features = matcher.features(np.asarray(coat(1)))
    again = type(features).load(features.dump())
    assert np.allclose(features.spots, again.spots, atol=1e-3) and again.embedding is None


def test_sessions_expire(client, monkeypatch):
    cookie = auth.make_session(REVIEWER, client.settings)
    assert auth.read_session(cookie, client.settings) == REVIEWER
    later = time.time() + auth.LIFETIME + 1
    monkeypatch.setattr(time, "time", lambda: later)
    assert auth.read_session(cookie, client.settings) is None
