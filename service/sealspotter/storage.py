"""Photos, in S3 or in a local folder.

  originals/  exactly what was uploaded, GPS and all. Never public.
  web/        the seal, cropped, with no metadata. Public, under an unguessable name.
  features/   what the matcher computed from each photo. Safe to delete; it is rebuilt.
  backups/    copies of the SQLite file.
"""

from pathlib import Path

from .config import Settings


class LocalStorage:
    def __init__(self, root: Path):
        self.root = root

    def put(self, key: str, body: bytes, content_type: str = "application/octet-stream") -> None:
        path = self.root / key
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(body)

    def get(self, key: str) -> bytes | None:
        path = self.root / key
        return path.read_bytes() if path.exists() else None

    def url(self, key: str) -> str:
        return f"/media/{key}"


class S3Storage:
    def __init__(self, bucket: str, media_url: str):
        import boto3

        self.client = boto3.client("s3")
        self.bucket = bucket
        self.media_url = media_url or f"https://{bucket}.s3.amazonaws.com"

    def put(self, key: str, body: bytes, content_type: str = "application/octet-stream") -> None:
        extra = {"CacheControl": "public, max-age=31536000, immutable"} if key.startswith("web/") else {}
        self.client.put_object(Bucket=self.bucket, Key=key, Body=body, ContentType=content_type, **extra)

    def get(self, key: str) -> bytes | None:
        try:
            return self.client.get_object(Bucket=self.bucket, Key=key)["Body"].read()
        except self.client.exceptions.NoSuchKey:
            return None

    def url(self, key: str) -> str:
        return f"{self.media_url}/{key}"


def open_storage(settings: Settings) -> LocalStorage | S3Storage:
    if settings.s3_bucket:
        return S3Storage(settings.s3_bucket, settings.media_url)
    return LocalStorage(settings.data_dir / "media")
