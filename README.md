# Shukr — source backup

This repository is the source-code backup of the Shukr PWA (live at https://shukr-1467.roarai.app).
It is **not** a website — the app is served by Roar AI, not GitHub Pages.

## What is here
- `server.js`, `lib/` — Express + PGlite server and feature plug-ins
- `public/` — the web app (JS, CSS, data files, icons, videos)
- `scripts/`, `tests/`, `build.sh`

## What is NOT here
- Secrets (`.env*`) — re-enter them in Roar → Environment after a restore
- User data (accounts, posts, progress) — stored in the app's private S3 bucket

## Restore
1. `npm install && bash build.sh`
2. Deploy to Roar AI (deploy from this GitHub repo, or upload the folder).
3. Add storage to the app (S3 bucket) and set the environment variables.
4. Point your domain at the new app.

## Version control

- **This repo (`AkmalNimaladasa/shukr-app`, private) is the source of truth.** Every change to the live app is committed and pushed to `main` here, and the live app is deployed from the same commit.
- **Pull requests:** branch from `main` → open a PR → CI (`.github/workflows/ci.yml`) runs syntax checks, the bundle build and the full test suite → merge once CI is green. (Branch protection needs GitHub Pro on a private repo; CI still checks every push and PR.)
- **Deploy:** `tools/deploy-roar.sh` uploads a clean archive (no `.env*`, `node_modules`, uploads) to Roar. Each deploy commit message describes the change.
- **Secrets** are never committed: see `.env.example` for the variable names; real values live in Roar → Environment.
- **User data** is not in git: daily snapshots go to the app's S3 (`db/daily/`, 30 days) and can be downloaded from the admin dashboard → Backups.
- **Data-build scripts** that generated the Arabic, tajweed, Seerah-trials and Istighfar content live in `tools/data-build/` so the content can be regenerated and audited.
