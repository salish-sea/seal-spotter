# Seal Spotter

Seal Spotter helps people identify individual harbour seals (*Phoca vitulina*) in the Salish Sea by their spots. Someone uploads a photo, the app suggests which known seal it might be, they compare the two by eye, and a seal expert confirms the answer. Each confirmed photo joins the catalog and helps match the next one.

It will live at [sealspotter.net](https://sealspotter.net). The first catalog has 50 seals photographed at Shilshole Bay and the Ballard Locks in Seattle.

## How it fits together

| Part | What it is | Where it runs |
| --- | --- | --- |
| `web/` | The site: matching, the catalog, and the review page. TypeScript and Lit. | GitHub Pages |
| `service/` | Takes uploads, ranks known seals, and records decisions. Python and FastAPI, with one SQLite file. | A container on Fly.io |
| Photos | Originals stay private. Cropped copies without metadata are public. | An S3 bucket (`infra/storage.yaml`) |
| `catalogs/`, `tools/` | Settings and scripts for loading an existing catalog. | Your computer |

If the matching model is missing, or a photo gets no suggestions, people match by stepping through the catalog themselves.

- [How matching works, and how well](docs/matching.md)
- [How seals are named and numbered](docs/names.md)
- [Setting it up on the internet](docs/deploy.md)

## Run it on your computer

You need Python 3.12 or newer, Node 22 or newer, and pnpm.

```sh
pip install -e './service[dev,import,miewid]'
python tools/import_slides.py deck.pptx catalogs/shilshole.json   # the catalog, downloaded as PowerPoint
python -m uvicorn sealspotter.app:app --port 8000
```

In a second terminal:

```sh
cd web
pnpm install
VITE_API_URL=http://localhost:8000 pnpm dev
```

This uses the spot matcher alone. [docs/matching.md](docs/matching.md) says how to add the model.

To run the site without the service, write a copy of the catalog into it with `python tools/export_preview.py web/public/catalog`, then run `pnpm dev` without `VITE_API_URL`. Nothing is sent or saved in that mode.

## Tests

```sh
(cd service && python -m pytest)
(cd web && pnpm test && pnpm build)
```

## Photos and privacy

Photos are never committed to this repository. The code is under the MIT licence; the photos are not, and belong to the people credited with them. New uploads are shared under CC BY 4.0 with the uploader's agreement.

Public pages and the public data feed give the name of a place, never coordinates. An original photo's GPS location stays in the private part of the bucket.
