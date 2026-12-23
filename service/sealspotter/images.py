"""Reading uploads safely, and cutting the seal out of them."""

import io

import numpy as np
from PIL import Image, ImageOps, UnidentifiedImageError

Image.MAX_IMAGE_PIXELS = 120_000_000
MIN_CROP = 80  # pixels on the short side; below this there is no pattern left to compare
WEB_SIZE = 1200


class BadImage(ValueError):
    """The message is shown to the person who uploaded the photo."""


def read(body: bytes) -> Image.Image:
    """Decode an upload, upright, with its metadata left behind."""
    try:
        image = Image.open(io.BytesIO(body))
        if image.format not in ("JPEG", "PNG", "WEBP"):
            raise BadImage("Please choose a JPEG, PNG or WebP photo.")
        return ImageOps.exif_transpose(image).convert("RGB")
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError) as error:
        raise BadImage("That file could not be read as a photo.") from error


def crop(image: Image.Image, box: tuple[float, float, float, float]) -> Image.Image:
    """Cut out a box given as fractions of the width and height: left, top, right, bottom."""
    left, top, right, bottom = (min(1.0, max(0.0, v)) for v in box)
    pixels = (
        round(left * image.width),
        round(top * image.height),
        round(right * image.width),
        round(bottom * image.height),
    )
    if min(pixels[2] - pixels[0], pixels[3] - pixels[1]) < MIN_CROP:
        raise BadImage(
            "The seal is too small in this photo to compare its spots. "
            "Try a closer photo, or the original file instead of a screenshot."
        )
    return image.crop(pixels)


def web_jpeg(image: Image.Image) -> bytes:
    small = image.copy()
    small.thumbnail((WEB_SIZE, WEB_SIZE), Image.Resampling.LANCZOS)
    out = io.BytesIO()
    small.save(out, "JPEG", quality=86)
    return out.getvalue()


def array(image: Image.Image) -> np.ndarray:
    return np.asarray(image)
