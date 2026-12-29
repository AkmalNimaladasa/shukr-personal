# Shukr Personal

This private repository was generated from `AkmalNimaladasa/shukr-app` main at `b005d9ec229f14a05c4bb4602be7a09e2581ccce`. It has an independent history and should never deploy to, or share credentials or storage with, the original Shukr instance.

## Run locally

Use Node.js 24 and Bash. Run `npm ci`, `npm run build:bundle`, then `npm start` in this checkout. Follow the sample environment file and use a fresh local data directory. Do not copy production credentials or data into this checkout. The server must run: GitHub Pages alone cannot serve the Express API. Use `npm test` for the test suite.

## Separate hosted app

Create a new server deployment from this repository, using its own persistent database or persistent storage, its own URL and access control. Keep real payments, external email, notifications, and paid AI integrations disabled until configured specifically for this instance. Use a new storage bucket; never point the copy at the production S3/B2 bucket. Existing production user accounts and their data are not part of this repository snapshot. Review the existing source configuration and smoke-test registration, persistence, and the PWA before relying on the new app.

**Do not run `tools/deploy-roar.sh` or the original production migration scripts from this copy.** They contain paths and procedures specific to the original deployment. The copied README describes the original app, not the personal instance. This file takes precedence for personal deployment.

## Free device-local edition

The `personal/` directory builds an independent, installable static PWA using the original Shukr design and supported worship/learning screens. GitHub Pages serves the files; the device stores the journal, blessings, prayers, dhikr, adhkar, fasting, habits, Quran reading, bookmarks, Hifz and settings. No login, remote database, production API, cloud sync or account is required. Back up regularly via Personal settings; clearing browser storage can erase progress. Only the same device/browser can access that progress. Background push, live community, jobs/marketplace, payments, AI, and online translation/audio services are not supported in this edition. Prayer times are calculated on-device and the Qibla bearing is approximate. City search is limited to three Sri Lankan cities; GPS or manual coordinates are supported worldwide.

Build: `python3 personal/build.py personal-dist` (Node and npm required). A static web server must serve the output under the project path; do not open it with file://. The original Node server source is retained for reference, not used by this edition.
