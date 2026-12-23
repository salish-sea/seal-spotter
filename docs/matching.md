# How matching works

Two methods score every known photo against a new one, because they fail on different photos.

- **Spots** finds small distinctive patches (SIFT keypoints) and compares them across the whole catalog. A patch counts for more when nothing else in the catalog looks like it. This is the HotSpotter method, which [Seal Codex](https://www.wildme.org/) also uses. It needs no training.
- **MiewID** is [WildMe's network](https://huggingface.co/conservationxlabs/miewid-msv3), trained on many species to put photos of the same animal close together.

A seal's score is the best of its photos: the MiewID score plus 0.2 times the spots score, after putting both on the same scale. A fitted curve turns that into the "Looks alike", "Possible" and "Weak suggestion" labels.

## How well it does

Each of the 276 catalog photos was hidden in turn, and the matcher had to find its seal among the 50.

| The right seal is | Spots alone | Both |
| --- | --- | --- |
| first | 51% | 65% |
| in the first 5 | 67% | 82% |
| in the first 12 | 79% | 90% |

Two things make these numbers flattering. Some photos of a seal were taken in the same encounter, so they look more alike than photos from different days. And the 0.2 was chosen on the same photos it was measured on. Expect new sightings to do somewhat worse.

This is why people decide and the matcher only suggests.

## How it improves

1. **Straight away.** A confirmed photo joins the catalog, so its seal can be found from one more angle. No training is involved.
2. **Settings.** Every suggestion is stored with the reviewer's decision. Run `python -m sealspotter.evaluate` from `service/` after a good number of confirmations, and keep a change to the matcher only if the numbers go up. `--calibrate` refits the labels.
3. **Training.** `/api/export/pairs.csv` gives reviewers every confirmed pair, matching and not. Fine-tuning MiewID on harbour seals becomes worth trying once there are a few hundred seals seen on several days each. Keep some seals out of training to measure it on.

## Adding MiewID

```sh
pip install './service[export,miewid]'
python tools/export_miewid.py data/miewid.onnx
```

The service uses the file at `MIEWID_ONNX` (default `data/miewid.onnx`) when it is there. It takes about 0.3 seconds a photo and 730 MB of memory with the current catalog.

The model's page and its code state no licence. Get its authors' permission before using it on the public site, and don't put the file in this repository. The deployed image leaves it out until `MIEWID` in `fly.toml` is set to `"1"`.
