"""The HTTP service behind sealspotter.net. Run it with: uvicorn sealspotter.app:app"""

import csv
import datetime
import hmac
import io
import json
import logging
import math
import secrets
import tempfile
import threading
import time
from collections import defaultdict, deque
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Annotated, Literal

import numpy as np
from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, Request, Response, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from PIL import Image
from pydantic import BaseModel, Field

from . import auth, images
from .config import Settings
from .db import SPECIES, Store, digest, new_id, photo_view, seal_id as new_seal_id
from .matcher import Features, Matcher
from .storage import open_storage

log = logging.getLogger("sealspotter")

Side = Literal["left", "right", "front", "other"]
SUGGESTIONS = 12
STATUS = {"match": "matched", "new": "new", "unresolved": "unresolved", "reject": "rejected"}


class Proposal(BaseModel):
    answer: Literal["match", "new", "unsure"]
    seal_id: str | None = None


class SignIn(BaseModel):
    credential: str
    nonce: str


class Decision(BaseModel):
    decision: Literal["match", "new", "unresolved", "reject"]
    seal_id: str | None = None
    name: str = Field("", max_length=80)
    pelage: Literal["dark", "brown", "mixed", "light"] | None = None
    marks: str = Field("", max_length=2000)
    catalog: str = Field("shilshole", pattern=r"^[a-z0-9-]{1,40}$")
    note: str = Field("", max_length=2000)


def load_features(storage, matcher: Matcher, photo_id: str) -> Features:
    """From the cache, or computed from the public crop and then cached."""
    key = f"features/{matcher.cache_name}/{photo_id}.npz"
    cached = storage.get(key)
    if cached:
        return Features.load(cached)
    body = storage.get(f"web/{photo_id}.jpg")
    if body is None:
        raise FileNotFoundError(photo_id)
    features = matcher.features(np.asarray(Image.open(io.BytesIO(body)).convert("RGB")))
    storage.put(key, features.dump())
    return features


def fill_matcher(store: Store, storage, matcher: Matcher) -> None:
    for photo in store.all("SELECT id, seal_id FROM photos WHERE seal_id IS NOT NULL"):
        try:
            matcher.add(photo["id"], photo["seal_id"], load_features(storage, matcher, photo["id"]))
        except FileNotFoundError:
            log.warning("photo %s has no image, so it is left out of matching", photo["id"])


def parse_box(text: str) -> tuple[float, float, float, float]:
    try:
        left, top, right, bottom = (float(v) for v in json.loads(text))
    except (ValueError, TypeError) as error:
        raise HTTPException(422, "The box around the seal is missing.") from error
    if not all(map(math.isfinite, (left, top, right, bottom))):
        raise HTTPException(422, "The box around the seal is missing.")
    return left, top, right, bottom


def check_date(text: str) -> str | None:
    if not text:
        return None
    try:
        date = datetime.date.fromisoformat(text)
    except ValueError as error:
        raise HTTPException(422, "The date should look like 2026-05-31.") from error
    if date > datetime.date.today() + datetime.timedelta(days=1):
        raise HTTPException(422, "That date is in the future.")
    return date.isoformat()


def create_app(settings: Settings | None = None, matcher: Matcher | None = None) -> FastAPI:
    settings = settings or Settings()
    store = Store(settings.data_dir / "sealspotter.db")
    storage = open_storage(settings)
    matcher = matcher or Matcher(settings.miewid_path)
    matching = threading.Lock()  # one photo at a time: each uses every core and a lot of memory
    ready = threading.Event()
    uploads: dict[str, deque] = defaultdict(deque)

    def fill() -> None:
        started = time.time()
        try:
            with matching:
                fill_matcher(store, storage, matcher)
        except Exception:
            log.exception("the matcher did not load; people can still match by eye")
            return
        ready.set()
        log.info("%s ready with %d photos after %.0f s", matcher.name, len(matcher), time.time() - started)

    @asynccontextmanager
    async def lifespan(_: FastAPI):
        threading.Thread(target=fill, daemon=True).start()
        yield

    app = FastAPI(title="Seal Spotter", lifespan=lifespan)
    app.state.store, app.state.storage, app.state.matcher = store, storage, matcher
    app.state.ready = ready
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.site_origins,
        allow_credentials=True,
        allow_methods=["GET", "POST"],
        allow_headers=["content-type", "x-sighting-token"],
    )

    def from_site(origin: Annotated[str | None, Header()] = None) -> None:
        if origin not in settings.site_origins:
            raise HTTPException(403, "Requests that change something must come from the site.")

    def reviewer(request: Request) -> str:
        email = auth.read_session(request.cookies.get(auth.COOKIE), settings)
        if not email:
            raise HTTPException(401, "Sign in as a reviewer first.")
        return email

    def limit_uploads(request: Request) -> None:
        who = request.headers.get("fly-client-ip") or (request.client.host if request.client else "")
        recent = uploads[who]
        while recent and recent[0] < time.time() - 3600:
            recent.popleft()
        if len(recent) >= settings.uploads_per_hour:
            raise HTTPException(429, "That is a lot of photos in one hour. Please try again later.")
        recent.append(time.time())

    def find_sighting(sighting_id: str) -> dict:
        row = store.one("SELECT * FROM sightings WHERE id = ?", sighting_id)
        if not row:
            raise HTTPException(404, "That sighting was not found.")
        return row

    def check_seal(seal_id: str | None) -> str:
        if not seal_id or not store.one("SELECT 1 FROM seals WHERE id = ?", seal_id):
            raise HTTPException(422, "Choose which seal it matches.")
        return seal_id

    def sighting_view(row: dict) -> dict:
        photo = store.one("SELECT * FROM photos WHERE id = ?", row["photo_id"])
        suggestions = store.all("SELECT * FROM suggestions WHERE sighting_id = ? ORDER BY rank", row["id"])
        return {
            **{key: row[key] for key in ("id", "place", "source", "contributor", "comment", "proposal", "status")},
            "date": row["observed_on"],
            "proposedSealId": row["proposed_seal_id"],
            "createdAt": row["created_at"],
            "photo": photo_view(photo, storage.url),
            "suggestions": [
                {"sealId": s["seal_id"], "photoId": s["photo_id"], "probability": s["probability"]}
                for s in suggestions
            ],
        }

    def suggest(sighting_id: str, photo_id: str) -> None:
        """Suggestions are a help, not a requirement: without them people still match by eye."""
        if not ready.is_set() or not len(matcher):
            return
        try:
            with matching:
                found = matcher.rank(load_features(storage, matcher, photo_id), SUGGESTIONS)
        except Exception:
            log.exception("no suggestions for sighting %s", sighting_id)
            return
        with store.write() as db:
            db.executemany(
                "INSERT INTO suggestions (sighting_id, rank, seal_id, photo_id, score, probability, matcher)"
                " VALUES (?, ?, ?, ?, ?, ?, ?)",
                [
                    (sighting_id, rank, c.seal_id, c.photo_id, c.score, c.probability, matcher.name)
                    for rank, c in enumerate(found, 1)
                ],
            )

    def backup() -> None:
        """Copy the store beside the photos: once as today's, once as the latest."""
        with tempfile.TemporaryDirectory() as folder:
            copy = Path(folder) / "copy.db"
            store.backup(copy)
            body = copy.read_bytes()
        for name in ("latest", datetime.date.today().isoformat()):
            storage.put(f"backups/{name}.db", body)

    @app.get("/api/health")
    def health() -> dict:
        return {"ok": True, "matcher": matcher.name if ready.is_set() else None, "photos": len(matcher)}

    @app.get("/api/catalog")
    def catalog() -> dict:
        return {"species": SPECIES, "seals": store.seals(storage.url)}

    @app.post("/api/sightings", dependencies=[Depends(from_site), Depends(limit_uploads)])
    def create_sighting(
        photo: Annotated[UploadFile, File()],
        box: Annotated[str, Form()],
        side: Annotated[Side, Form()],
        agreed: Annotated[bool, Form()],
        date: Annotated[str, Form(max_length=10)] = "",
        place: Annotated[str, Form(max_length=120)] = "",
        source: Annotated[Literal["person", "camera-trap"], Form()] = "person",
        contributor: Annotated[str, Form(max_length=80)] = "",
        comment: Annotated[str, Form(max_length=2000)] = "",
    ) -> dict:
        if not agreed:
            raise HTTPException(422, "Please agree to share the photo first.")
        observed_on, edges = check_date(date), parse_box(box)
        body = photo.file.read(settings.max_upload_bytes + 1)
        if len(body) > settings.max_upload_bytes:
            raise HTTPException(413, "That photo is over 25 MB. Please choose a smaller one.")
        try:
            seal = images.crop(images.read(body), edges)
        except images.BadImage as error:
            raise HTTPException(422, str(error)) from error

        photo_id, sighting_id, token = new_id(), new_id(), secrets.token_urlsafe(24)
        storage.put(f"originals/{photo_id}", body)
        storage.put(f"web/{photo_id}.jpg", images.web_jpeg(seal), "image/jpeg")
        with store.write() as db:
            db.execute(
                "INSERT INTO photos (id, side, width, height, credit) VALUES (?, ?, ?, ?, ?)",
                (photo_id, side, seal.width, seal.height, contributor),
            )
            db.execute(
                "INSERT INTO sightings (id, photo_id, token_hash, observed_on, place, source, contributor, comment)"
                " VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                (sighting_id, photo_id, digest(token), observed_on, place, source, contributor, comment),
            )
        suggest(sighting_id, photo_id)
        return {"token": token, "sighting": sighting_view(find_sighting(sighting_id))}

    @app.post("/api/sightings/{sighting_id}/proposal", dependencies=[Depends(from_site)])
    def propose(
        sighting_id: str, proposal: Proposal, x_sighting_token: Annotated[str, Header()] = ""
    ) -> dict:
        row = find_sighting(sighting_id)
        if not hmac.compare_digest(row["token_hash"], digest(x_sighting_token)):
            raise HTTPException(404, "That sighting was not found.")
        if row["status"] != "pending":
            raise HTTPException(409, "A reviewer has already looked at this sighting.")
        seal_id = check_seal(proposal.seal_id) if proposal.answer == "match" else None
        with store.write() as db:
            db.execute(
                "UPDATE sightings SET proposal = ?, proposed_seal_id = ? WHERE id = ?",
                (proposal.answer, seal_id, sighting_id),
            )
        return {"ok": True}

    @app.get("/api/session")
    def session(request: Request) -> dict:
        return {
            "email": auth.read_session(request.cookies.get(auth.COOKIE), settings),
            "googleClientId": settings.google_client_id,
        }

    @app.post("/api/session", dependencies=[Depends(from_site)])
    def sign_in(body: SignIn, response: Response) -> dict:
        try:
            email = auth.verify_google(body.credential, body.nonce, settings)
        except Exception as error:
            log.info("sign-in refused: %s", error)
            raise HTTPException(401, "Google sign-in did not work. Please try again.") from error
        if email not in settings.reviewers:
            raise HTTPException(403, f"{email} is not on the list of reviewers yet.")
        response.set_cookie(
            auth.COOKIE,
            auth.make_session(email, settings),
            max_age=auth.LIFETIME,
            httponly=True,
            secure=settings.site_origins[0].startswith("https://"),
            samesite="lax",
        )
        return {"email": email}

    @app.post("/api/session/end", dependencies=[Depends(from_site)])
    def sign_out(response: Response) -> dict:
        response.delete_cookie(auth.COOKIE)
        return {"ok": True}

    @app.get("/api/review")
    def review_queue(_: Annotated[str, Depends(reviewer)]) -> dict:
        rows = store.all("SELECT * FROM sightings WHERE status = 'pending' ORDER BY created_at LIMIT 200")
        return {"sightings": [sighting_view(row) for row in rows]}

    @app.post("/api/review/{sighting_id}", dependencies=[Depends(from_site)])
    def decide(sighting_id: str, body: Decision, email: Annotated[str, Depends(reviewer)]) -> dict:
        row = find_sighting(sighting_id)
        seal_id = check_seal(body.seal_id) if body.decision == "match" else None
        if body.decision == "new" and not body.name.strip():
            raise HTTPException(422, "Give the new seal a name.")
        if body.decision == "new" and store.one(
            "SELECT 1 FROM seals WHERE lower(name) = lower(?)", body.name.strip()
        ):
            raise HTTPException(422, "Another seal already has that name. Please choose a different one.")
        with store.write() as db:
            # A second decision replaces the first one's effect. The reviews table keeps both.
            db.execute("DELETE FROM encounters WHERE sighting_id = ?", (sighting_id,))
            if body.decision == "new":
                seal_id = new_seal_id()
                db.execute(
                    "INSERT INTO seals (id, catalog, name, pelage, marks) VALUES (?, ?, ?, ?, ?)",
                    (seal_id, body.catalog, body.name.strip(), body.pelage, body.marks.strip()),
                )
            db.execute("UPDATE photos SET seal_id = ? WHERE id = ?", (seal_id, row["photo_id"]))
            if seal_id:
                db.execute(
                    "INSERT INTO encounters (id, seal_id, observed_on, place, sighting_id) VALUES (?, ?, ?, ?, ?)",
                    (new_id(), seal_id, row["observed_on"], row["place"], sighting_id),
                )
            db.execute("UPDATE sightings SET status = ? WHERE id = ?", (STATUS[body.decision], sighting_id))
            db.execute(
                "INSERT INTO reviews (sighting_id, reviewer, decision, seal_id, note) VALUES (?, ?, ?, ?, ?)",
                (sighting_id, email, body.decision, seal_id, body.note),
            )
        # The decision is saved. What follows helps the next one, and must not undo this one.
        try:
            with matching:
                if seal_id:  # a confirmed photo helps find the seal next time, straight away
                    matcher.add(row["photo_id"], seal_id, load_features(storage, matcher, row["photo_id"]))
                else:
                    matcher.remove(row["photo_id"])
            backup()
        except Exception:
            log.exception("after deciding sighting %s", sighting_id)
        return {"ok": True, "sealId": seal_id}

    @app.get("/api/export/pairs.csv")
    def pairs(_: Annotated[str, Depends(reviewer)]) -> Response:
        """Every suggestion a reviewer has settled, right or wrong: what the next model trains on."""
        rows = store.all(
            """SELECT g.photo_id AS query_photo, s.photo_id AS catalog_photo, s.seal_id AS suggested_seal,
                      p.seal_id AS true_seal, s.seal_id = p.seal_id AS same, s.rank, s.score, s.matcher
               FROM suggestions s JOIN sightings g ON g.id = s.sighting_id JOIN photos p ON p.id = g.photo_id
               WHERE g.status IN ('matched', 'new') ORDER BY g.created_at, g.id, s.rank"""
        )
        out = io.StringIO()
        fields = ["query_photo", "catalog_photo", "suggested_seal", "true_seal", "same", "rank", "score", "matcher"]
        writer = csv.DictWriter(out, fields)
        writer.writeheader()
        writer.writerows(rows)
        return Response(out.getvalue(), media_type="text/csv")

    @app.get("/api/encounters")
    def encounters() -> dict:
        """Confirmed encounters, for salishsea.io to map. Places are names, never coordinates."""
        rows = store.all(
            """SELECT e.id, e.observed_on AS date, e.place, s.id AS sealId, s.register_id AS registerId, s.code, s.name, s.catalog
               FROM encounters e JOIN seals s ON s.id = e.seal_id ORDER BY e.observed_on, e.rowid"""
        )
        return {"species": SPECIES, "encounters": rows}

    if not settings.s3_bucket:
        web = settings.data_dir / "media" / "web"
        web.mkdir(parents=True, exist_ok=True)
        app.mount("/media/web", StaticFiles(directory=web))
    return app


def __getattr__(name: str):
    # Built on first use, so that importing this module in a test doesn't open the real store.
    if name == "app":
        logging.basicConfig(level=logging.INFO)
        globals()["app"] = create_app()
        return globals()["app"]
    raise AttributeError(name)
