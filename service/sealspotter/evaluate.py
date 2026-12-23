"""How good is the matcher on the catalog we have? Hide each photo in turn and look for its seal.

    python -m sealspotter.evaluate              # report
    python -m sealspotter.evaluate --calibrate  # and refit calibration.json

Run it whenever the matcher changes or reviewers have confirmed a good number of new photos, and
keep a change only if these numbers go up. Photos of one encounter look alike, so the catalog
flatters the matcher: real sightings will do somewhat worse.
"""

import argparse
import json
import time
from pathlib import Path

import numpy as np

from .app import fill_matcher
from .config import Settings
from .db import Store
from .matcher import Matcher
from .storage import open_storage


def fit_logistic(x: np.ndarray, y: np.ndarray, steps: int = 50) -> tuple[float, float]:
    """Slope and intercept of P(y) = 1 / (1 + exp(-(slope * x + intercept))), by Newton's method."""
    design = np.stack([x, np.ones_like(x)], axis=1)
    w = np.zeros(2)
    for _ in range(steps):
        p = 1 / (1 + np.exp(-design @ w))
        hessian = (design * (p * (1 - p))[:, None]).T @ design + 1e-6 * np.eye(2)
        w += np.linalg.solve(hessian, design.T @ (y - p))
    return float(w[0]), float(w[1])


def hide_and_seek(matcher: Matcher) -> list[tuple[int | None, list]]:
    """For each photo whose seal has another: where its own seal came, and the whole ranking."""
    results = []
    seals = [seal for _, seal in matcher._ids]
    for index, seal in enumerate(seals):
        if seals.count(seal) < 2:
            continue
        ranking = matcher.rank(matcher._features[index], skip=index)
        place = next(i for i, c in enumerate(ranking, 1) if c.seal_id == seal)
        results.append((place, [(c.score, c.seal_id == seal) for c in ranking]))
    return results


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--calibrate", action="store_true", help="refit the probabilities")
    parser.add_argument("--spots-only", action="store_true", help="leave MiewID out")
    args = parser.parse_args()

    settings = Settings()
    matcher = Matcher(None if args.spots_only else settings.miewid_path)
    fill_matcher(Store(settings.data_dir / "sealspotter.db"), open_storage(settings), matcher)
    started = time.time()
    results = hide_and_seek(matcher)
    places = np.array([place for place, _ in results])
    seals = len({seal for _, seal in matcher._ids})
    print(f"{matcher.name}: {len(places)} photos of {seals} seals, {(time.time() - started) / len(places):.2f} s each")
    for k in (1, 5, 10, 12):
        print(f"  right seal in the top {k:2}: {(places <= k).mean():.0%}")

    # Probabilities are for the candidates people actually see.
    shown = [pair for _, ranking in results for pair in ranking[:12]]
    x, y = np.array([s for s, _ in shown]), np.array([same for _, same in shown], float)
    slope, intercept = fit_logistic(x, y)
    p = 1 / (1 + np.exp(-(slope * x + intercept)))
    print("  calibration: said / was right / how many")
    for low, high in ((0, 0.1), (0.1, 0.3), (0.3, 0.6), (0.6, 0.85), (0.85, 1.01)):
        inside = (p >= low) & (p < high)
        if inside.any():
            print(f"    {p[inside].mean():4.0%} {y[inside].mean():4.0%} {inside.sum():5}")
    if args.calibrate:
        path = Path(__file__).parent / "calibration.json"
        saved = json.loads(path.read_text())
        saved[matcher.name] = {"slope": round(slope, 4), "intercept": round(intercept, 4), "photos": len(places)}
        path.write_text(json.dumps(saved, indent=2) + "\n")
        print(f"  wrote {path}")


if __name__ == "__main__":
    main()
