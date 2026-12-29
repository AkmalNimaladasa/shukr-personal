# Shukr in the app stores

The store apps are thin native shells around the live Shukr web app, so every web deploy updates them too.
Owner today: **Terminus (Pvt) Ltd** (org accounts). Later: app-transfer both listings to the owner's own business.
Nothing here is tied to Terminus except env values, so the move is config only.

## Fixed forever (never change these)
| Thing | Value | Why |
|---|---|---|
| Android package / iOS bundle id | `app.shukr` | Can never change; moves with the app on transfer. No company name in it. |
| App name | Shukr | |

## Before building: decide the domain
The Android shell is bound to one domain (Digital Asset Links). Put Shukr on its own domain first
(e.g. `shukr.app` → Roar custom domain), then build. Building on `shukr-1467.roarai.app` works but moving
domain later needs a new store release.

## Env (Roar) — switch these when moving from Terminus to your business
| Env | Now | Later |
|---|---|---|
| `LEGAL_ENTITY` | Terminus (Pvt) Ltd | your registered business name |
| `LEGAL_COUNTRY` | Sri Lanka | |
| `SUPPORT_EMAIL` | akmal@terminusapp.ai | a Shukr inbox (recommended now: e.g. support@shukr.app) |
| `PAY_PROVIDER` | Terminus's IPG (`payhere` adapter exists; others: add an adapter in `lib/pay-providers.js`) | your IPG |
| IPG keys (e.g. `PAYHERE_MERCHANT_ID/SECRET`, `PAYHERE_SANDBOX=0`) | Terminus merchant | yours |
| `PAYMENTS_OPEN` | `1` when ready to charge | |
| `TWA_SHA256` | Play Console → App integrity → app signing SHA-256 | unchanged after transfer (same signing key) |
| `STORE_EXTERNAL_KINDS` | `gig,flp-order,flp-ms,consult` (real-world services allowed via IPG in store apps) | |

## Payments rule built in
Store builds send `X-Shukr-Client: play|ios`. In those builds the server refuses digital purchases
(Premium, add-ons, coins, courses, ads, listings, tips, communities, products) with 403 and the UI hides the
buy buttons. Users buy them on the website instead. Real-world person-to-person services (freelance
orders/milestones, scholar consultations) keep using the IPG. If you later want Premium sold *inside* the
apps, that needs Google Play Billing + Apple In-App Purchase (15% fee) — a separate project.

## Android (Google Play) — Trusted Web Activity
Free tooling: Bubblewrap (`npm i -g @bubblewrap/cli`, needs JDK 17 + Android SDK, which it can download).
1. Replace `HOST` in `twa-manifest.json` with the final domain.
2. `bubblewrap build` → `app-release-bundle.aab` (+ creates `android.keystore`; back it up with its passwords — losing it means you can't update the app, unless Play App Signing is on, which it is by default).
3. Play Console (Terminus org account) → Create app → upload the .aab to **Internal testing**, then Production.
4. Copy the **app signing key SHA-256** into Roar env `TWA_SHA256`, redeploy, then check `https://HOST/.well-known/assetlinks.json`.
   Without this the app shows a browser address bar.
5. Listing: privacy `https://HOST/privacy`, account deletion `https://HOST/delete-account`, support `https://HOST/support`.

## iOS (App Store) — Capacitor (next step, not built yet)
Needs: native push (APNs) for adhan, bundled web assets, splash/status bar/haptics/share plugins,
Codemagic (free 500 Mac min/month) to build, TestFlight, then review. Bundle id `app.shukr`.

## Store form answers (both stores)
- Data collected: name, email, location (approx + precise, optional), user content (photos, videos, messages,
  journal), audio (voice notes, tajweed), purchase history, diagnostics. Not sold. No third-party ads/tracking.
  Encrypted in transit. Deletion available in-app + `/delete-account`.
- AI: Alim (generative AI) — consent sheet before first use, answers reportable (flag button → admin queue).
- UGC: report + block on posts, comments, DMs, accounts, listings, gigs, jobs, courses; profanity filter; admin queue at `/#/admin/reports`.
- Age rating: 13+ (Apple likely 13+/16+ because of DMs and UGC). Not designed for children.
- Financial features: budgeting tool, zakat calculator, creator wallet/payouts (not a bank, no loans).
- Reviewer login: create a demo account and put it in the review notes.

## Moving to your business later
1. Register business → D-U-N-S → your own Play ($25) + Apple ($99/yr) org accounts.
2. Play: Terminus submits app transfer (both registration transaction IDs) → you accept (~2 business days).
3. Apple: Terminus Account Holder → App Information → Transfer App → you accept within 60 days.
4. Change the env rows above, redeploy. Users and data stay (they live on Shukr's server, not with Terminus).
