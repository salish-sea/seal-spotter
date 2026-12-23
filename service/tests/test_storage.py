import boto3
import pytest
from moto import mock_aws

from sealspotter.config import Settings
from sealspotter.storage import open_storage


@pytest.fixture(params=["local", "s3"])
def storage(request, tmp_path, monkeypatch):
    if request.param == "local":
        yield open_storage(Settings(data_dir=tmp_path, s3_bucket=""))
        return
    for name in ("AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY"):
        monkeypatch.setenv(name, "test")
    monkeypatch.setenv("AWS_DEFAULT_REGION", "us-west-2")
    with mock_aws():
        boto3.client("s3").create_bucket(
            Bucket="seals", CreateBucketConfiguration={"LocationConstraint": "us-west-2"}
        )
        yield open_storage(Settings(data_dir=tmp_path, s3_bucket="seals", media_url="https://photos.test"))


def test_gives_back_what_was_stored(storage):
    storage.put("web/a.jpg", b"photo", "image/jpeg")
    assert storage.get("web/a.jpg") == b"photo"
    assert storage.url("web/a.jpg").endswith("/web/a.jpg")


def test_a_missing_file_is_none(storage):
    assert storage.get("features/none") is None
