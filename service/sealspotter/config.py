"""Settings, all from the environment. The defaults run everything on one computer."""

import os
import secrets
from dataclasses import dataclass, field
from pathlib import Path


def _list(name: str) -> list[str]:
    return [x.strip() for x in os.environ.get(name, "").split(",") if x.strip()]


@dataclass
class Settings:
    data_dir: Path = field(default_factory=lambda: Path(os.environ.get("DATA_DIR", "data")))
    # Set S3_BUCKET to keep photos in S3; without it they are files under data_dir.
    s3_bucket: str = field(default_factory=lambda: os.environ.get("S3_BUCKET", ""))
    # Where browsers load the bucket's web/ photos from, for example https://<bucket>.s3.us-west-2.amazonaws.com
    media_url: str = field(default_factory=lambda: os.environ.get("MEDIA_URL", "").rstrip("/"))
    site_origins: list[str] = field(
        default_factory=lambda: _list("SITE_ORIGINS") or ["http://localhost:5173"]
    )
    google_client_id: str = field(default_factory=lambda: os.environ.get("GOOGLE_CLIENT_ID", ""))
    reviewers: list[str] = field(default_factory=lambda: [e.lower() for e in _list("REVIEWERS")])
    session_key: str = field(
        default_factory=lambda: os.environ.get("SESSION_KEY") or secrets.token_hex(32)
    )
    miewid_path: Path = field(
        default_factory=lambda: Path(os.environ.get("MIEWID_ONNX", "data/miewid.onnx"))
    )
    max_upload_bytes: int = 25 * 1024 * 1024
    uploads_per_hour: int = 40
