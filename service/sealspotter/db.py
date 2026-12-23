"""The SQLite store, and the few questions asked of it from more than one place."""

import hashlib
import sqlite3
import threading
import uuid
from contextlib import contextmanager
from pathlib import Path

# As github.com/salish-sea/animals names the species. Its spelling is the project's spelling.
SPECIES = {
    "id": "SSA:0000904",
    "taxon": "NCBITaxon:9720",
    "scientificName": "Phoca vitulina",
    "commonName": "Harbour seal",
}

SCHEMA = (Path(__file__).parent / "schema.sql").read_text()


def new_id() -> str:
    return uuid.uuid4().hex


def seal_id(seed: uuid.UUID | None = None) -> str:
    """A permanent id for an individual, short enough to read aloud: no 0, 1, I, L, O or U in it."""
    number = (seed or uuid.uuid4()).int
    letters = "23456789ABCDEFGHJKMNPQRSTVWXYZ"
    return "HS-" + "".join(letters[number // len(letters) ** i % len(letters)] for i in range(5))


def digest(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


class Store:
    """One connection behind a lock. Writes are rare and small, so nothing needs to be cleverer."""

    def __init__(self, path: Path):
        path.parent.mkdir(parents=True, exist_ok=True)
        self.lock = threading.RLock()
        self.db = sqlite3.connect(path, check_same_thread=False, isolation_level=None)
        self.db.row_factory = sqlite3.Row
        self.db.execute("PRAGMA journal_mode = WAL")
        self.db.execute("PRAGMA foreign_keys = ON")
        self.db.executescript(SCHEMA)

    @contextmanager
    def write(self):
        """Everything inside happens, or none of it does."""
        with self.lock:
            self.db.execute("BEGIN IMMEDIATE")
            try:
                yield self.db
                self.db.execute("COMMIT")
            except BaseException:
                self.db.execute("ROLLBACK")
                raise

    def all(self, sql: str, *args) -> list[dict]:
        with self.lock:
            return [dict(row) for row in self.db.execute(sql, args)]

    def one(self, sql: str, *args) -> dict | None:
        rows = self.all(sql, *args)
        return rows[0] if rows else None

    def backup(self, path: Path) -> None:
        with self.lock:
            path.unlink(missing_ok=True)
            self.db.execute("VACUUM INTO ?", (str(path),))

    def seals(self, media_url) -> list[dict]:
        """The catalog as the site shows it: every seal, its photos and where it has been seen."""
        photos: dict[str, list] = {}
        for p in self.all("SELECT * FROM photos WHERE seal_id IS NOT NULL ORDER BY created_at, rowid"):
            photos.setdefault(p["seal_id"], []).append(photo_view(p, media_url))
        encounters: dict[str, list] = {}
        for e in self.all("SELECT * FROM encounters ORDER BY observed_on, rowid"):
            encounters.setdefault(e["seal_id"], []).append(
                {"date": e["observed_on"], "place": e["place"], "note": e["note"]}
            )
        return [
            {
                **{key: s[key] for key in ("id", "catalog", "code", "name", "pelage", "marks")},
                "registerId": s["register_id"],
                "photos": photos.get(s["id"], []),
                "encounters": encounters.get(s["id"], []),
            }
            for s in self.all("SELECT * FROM seals ORDER BY code IS NULL, code, name")
        ]


def photo_view(photo: dict, media_url) -> dict:
    keys = ("id", "side", "width", "height", "credit", "license")
    return {**{key: photo[key] for key in keys}, "url": media_url(f"web/{photo['id']}.jpg")}
