"""Ranks known seals by how much they look like a new photo.

Two methods look at each photo, because they fail on different ones:

  spots   SIFT keypoints compared across the whole catalog, scored as HotSpotter does (LNBNN:
          a spot counts for more when nothing else in the catalog looks like it). This is the
          method behind Seal Codex. It needs no training.
  miewid  WildMe's MiewID network, which turns a photo into a vector. Photos of the same animal
          land close together. Optional: without its file, spots runs alone.

docs/matching.md has the measurements behind the constants here.
"""

import io
import json
from dataclasses import dataclass
from pathlib import Path

import cv2
import numpy as np

SIZE = 480  # longest side, for spots
KEYPOINTS = 500
NEIGHBOURS = 6
SPOTS_WEIGHT = 0.2  # against 1 for miewid
MIEWID_SIZE = 440
FEATURES_VERSION = "f1"  # part of each cached file's name; change it when the features change

_mean = np.array([0.485, 0.456, 0.406], np.float32)
_std = np.array([0.229, 0.224, 0.225], np.float32)


@dataclass
class Features:
    spots: np.ndarray  # n x 128, unit length
    embedding: np.ndarray | None  # unit length

    def dump(self) -> bytes:
        out = io.BytesIO()
        embedding = np.zeros(0, np.float32) if self.embedding is None else self.embedding
        np.savez_compressed(out, spots=self.spots.astype(np.float16), embedding=embedding)
        return out.getvalue()

    @staticmethod
    def load(body: bytes) -> "Features":
        with np.load(io.BytesIO(body)) as z:
            embedding = z["embedding"]
            return Features(z["spots"].astype(np.float32), embedding if embedding.size else None)


@dataclass
class Candidate:
    seal_id: str
    photo_id: str  # the catalog photo that looked most alike
    score: float
    probability: float | None


def _spots(rgb: np.ndarray) -> np.ndarray:
    grey = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)
    scale = SIZE / max(grey.shape)
    grey = cv2.resize(
        grey, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA if scale < 1 else cv2.INTER_CUBIC
    )
    grey = cv2.createCLAHE(2.0, (8, 8)).apply(grey)
    _, found = cv2.SIFT_create(KEYPOINTS, contrastThreshold=0.02).detectAndCompute(grey, None)
    if found is None:
        return np.zeros((0, 128), np.float32)
    # RootSIFT: compares better than plain SIFT, and leaves every row unit length.
    return np.sqrt(found / (found.sum(axis=1, keepdims=True) + 1e-7)).astype(np.float32)


def _standardise(scores: np.ndarray) -> np.ndarray:
    spread = scores.std()
    return (scores - scores.mean()) / spread if spread > 1e-9 else np.zeros_like(scores)


class Matcher:
    def __init__(self, miewid_path: Path | None = None, calibration: dict | None = None):
        self.session = None
        if miewid_path and miewid_path.exists():
            import onnxruntime

            self.session = onnxruntime.InferenceSession(
                str(miewid_path), providers=["CPUExecutionProvider"]
            )
        if calibration is None:
            calibration = json.loads((Path(__file__).parent / "calibration.json").read_text())
        self.calibration = calibration.get(self.name)
        self._ids: list[tuple[str, str]] = []  # (photo, seal), one per catalog photo
        self._features: list[Features] = []
        self._stacked: tuple[np.ndarray, np.ndarray] | None = None

    @property
    def name(self) -> str:
        """Which methods are running. Stored with each suggestion, and keys the calibration."""
        return "miewid-msv3+spots" if self.session else "spots"

    @property
    def cache_name(self) -> str:
        return f"{FEATURES_VERSION}-{self.name}"

    def __len__(self) -> int:
        return len(self._ids)

    def features(self, rgb: np.ndarray) -> Features:
        embedding = None
        if self.session:
            x = cv2.resize(rgb, (MIEWID_SIZE, MIEWID_SIZE), interpolation=cv2.INTER_AREA)
            x = ((x.astype(np.float32) / 255 - _mean) / _std).transpose(2, 0, 1)[None]
            embedding = self.session.run(None, {self.session.get_inputs()[0].name: x})[0][0]
            embedding = (embedding / np.linalg.norm(embedding)).astype(np.float32)
        return Features(_spots(rgb), embedding)

    def add(self, photo_id: str, seal_id: str, features: Features) -> None:
        self.remove(photo_id)
        self._ids.append((photo_id, seal_id))
        self._features.append(features)
        self._stacked = None

    def remove(self, photo_id: str) -> None:
        keep = [i for i, (photo, _) in enumerate(self._ids) if photo != photo_id]
        if len(keep) != len(self._ids):
            self._ids = [self._ids[i] for i in keep]
            self._features = [self._features[i] for i in keep]
            self._stacked = None

    def photo_scores(self, query: Features, skip: int | None = None) -> np.ndarray:
        """How much each catalog photo looks like the query. `skip` hides one, for evaluation."""
        spots = self._spot_scores(query.spots, skip)
        others = np.array([i for i in range(len(self._ids)) if i != skip], int)
        scores = np.full(len(self._ids), -np.inf)
        if query.embedding is not None:
            alike = np.array(
                [0.0 if f.embedding is None else f.embedding @ query.embedding for f in self._features]
            )
            scores[others] = _standardise(alike[others]) + SPOTS_WEIGHT * _standardise(spots[others])
        else:
            scores[others] = _standardise(spots[others])
        return scores

    def _spot_scores(self, query: np.ndarray, skip: int | None) -> np.ndarray:
        if self._stacked is None:
            owner = np.concatenate(
                [np.full(len(f.spots), i) for i, f in enumerate(self._features)] or [np.zeros(0)]
            ).astype(int)
            self._stacked = np.vstack([f.spots for f in self._features] or [np.zeros((0, 128))]), owner
        spots, owner = self._stacked
        scores = np.zeros(len(self._ids))
        if not len(query) or len(spots) <= NEIGHBOURS + 1:
            return scores
        alike = query @ spots.T
        if skip is not None:
            alike[:, owner == skip] = -1
        nearest = np.argpartition(alike, -(NEIGHBOURS + 1), axis=1)[:, -(NEIGHBOURS + 1) :]
        values = np.take_along_axis(alike, nearest, axis=1)
        order = np.argsort(-values, axis=1)
        nearest = np.take_along_axis(nearest, order, axis=1)
        distance = np.sqrt(np.maximum(0, 2 - 2 * np.take_along_axis(values, order, axis=1)))
        weight = distance[:, -1:] - distance[:, :-1]
        np.add.at(scores, owner[nearest[:, :-1]], weight)
        return scores

    def probability(self, score: float) -> float | None:
        if not self.calibration:
            return None
        slope, intercept = self.calibration["slope"], self.calibration["intercept"]
        return float(1 / (1 + np.exp(-(slope * score + intercept))))

    def rank(self, query: Features, limit: int | None = None, skip: int | None = None) -> list[Candidate]:
        """Known seals, most alike first. A seal scores as well as its best photo does."""
        scores = self.photo_scores(query, skip)
        best: dict[str, Candidate] = {}
        for index in np.argsort(-scores):
            photo_id, seal_id = self._ids[index]
            if seal_id not in best and np.isfinite(scores[index]):
                score = float(scores[index])
                best[seal_id] = Candidate(seal_id, photo_id, score, self.probability(score))
        return list(best.values())[:limit]
