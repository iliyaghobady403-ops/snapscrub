<div align="center">

<img src="icon.svg" width="88" alt="SnapScrub icon">

# SnapScrub

**Your photos are leaking your home address. See it, scrub it, blur it, share it — 100% on your phone.**

[![Try it live on your phone](https://img.shields.io/badge/▶_Try_live_on_your_phone-22d3ee?style=for-the-badge&labelColor=000)](https://iliyaghobady403-ops.github.io/snapscrub/)

[![CI](https://github.com/iliyaghobady403-ops/snapscrub/actions/workflows/ci.yml/badge.svg)](https://github.com/iliyaghobady403-ops/snapscrub/actions/workflows/ci.yml)
![PWA](https://img.shields.io/badge/PWA-installable-22d3ee?labelColor=18181b)
![Offline](https://img.shields.io/badge/offline-100%25-34d399?labelColor=18181b)
![Dependencies](https://img.shields.io/badge/dependencies-0-a1a1aa?labelColor=18181b)
[![License: MIT](https://img.shields.io/badge/license-MIT-fafafa?labelColor=18181b)](LICENSE)
[![Made by @qyyur](https://img.shields.io/badge/made_by-@qyyur-229ED9?logo=telegram&labelColor=18181b)](https://t.me/qyyur)

<img src="docs/screenshots/mobile-hero.png" width="260" alt="SnapScrub — Inspect: GPS + 15 hidden tags"> <img src="docs/screenshots/mobile-redact.png" width="260" alt="SnapScrub — Finger-pixelate a licence plate"> <img src="docs/screenshots/mobile-export.png" width="260" alt="SnapScrub — Verified clean export">

<sub>Real screenshots, iPhone-size viewport (390×844 @2x), captured by the headless smoke test.</sub>

</div>

---

## What is SnapScrub?

SnapScrub is a **free, open-source, mobile-first Progressive Web App** — free offline photo privacy PWA: view & remove EXIF/GPS location, blur faces and plates, compress and share. No upload. Open the link on your phone, it runs instantly, and you can add it to your Home Screen to use it like a native app, **even with no internet**. No App Store, no account, no ads, no tracking.

👉 **Live app:** https://iliyaghobady403-ops.github.io/snapscrub/

## Features

- **See every hidden tag** — GPS coordinates on a map card, altitude, capture time, phone make/model, **camera body serial number**, owner name, lens, software, XMP edit history and comments — colour-coded by risk with a 0–100 exposure score.
- **Lossless scrub** — removes EXIF/XMP/IPTC/MPF/comments from JPEG, PNG (eXIf/tEXt/iTXt/zTXt/tIME) and WebP (EXIF/XMP + VP8X flags) *without re-encoding a single pixel*.
- **Finger redaction brush** — pixelate, blur or black-bar faces, licence plates, screens, addresses or sticky-note passwords with your thumb; undo up to 12 steps.
- **Compress & convert** — JPEG / WebP / PNG with live quality + max-size sliders and instant before → after size.
- **Self-verifying** — every exported file is re-parsed on-device and shows `✓ Verified: 0 EXIF tags · no GPS · no XMP`.
- **Share sheet** — one tap to Telegram / WhatsApp / Instagram via the Web Share API (or Save).
- **Zero network** — own binary EXIF parser (no libraries), works in airplane mode, installs to the Home Screen.

## 📲 Add to Home Screen (2 steps)

| iPhone / iPad (Safari) | Android (Chrome) |
|---|---|
| 1. Open **https://iliyaghobady403-ops.github.io/snapscrub/** · 2. Tap **Share ↑ → Add to Home Screen** | 1. Open **https://iliyaghobady403-ops.github.io/snapscrub/** · 2. Tap **⋮ → Install app** |

After the first visit everything is cached by the service worker, so it opens in airplane mode.

## SnapScrub vs typical App Store apps

| | **SnapScrub** | Typical paid / ad-supported apps |
|---|---|---|
| Price | **Free, MIT** | $2.99–$9.99 or subscription |
| Uploads your photo | **Never — on-device** | Often ("cloud processing") |
| Ads / trackers | **None** | Common |
| Shows camera serial & owner | **✅** | Rarely |
| Lossless strip (no re-encode) | **✅ JPEG/PNG/WebP** | Usually re-encodes |
| Blur faces / plates | **✅ finger brush** | Separate app |
| Install | **Browser → Home Screen, 1 s** | App Store account |
| Open source / auditable | **✅** | ❌ |

## How it works

`src/exif.js` is a ~350-line dependency-free binary parser/writer: it walks JPEG segments up to SOS, PNG chunks and RIFF/WebP chunks, decodes TIFF IFD0/Exif/GPS/IFD1 in both byte orders, converts DMS rationals to decimal coordinates, and rebuilds files without metadata blocks. The redaction brush works on a `<canvas>` with block-average pixelation and `ctx.filter` blur.

Everything is plain ES modules — no framework, no build step, no runtime dependencies. `index.html` + `app.js` + `src/*.js` + `sw.js` (offline cache) + `manifest.json`.

## Run locally

```bash
git clone https://github.com/iliyaghobady403-ops/snapscrub.git
cd snapscrub
npm test                       # unit tests (node --test, zero deps)
python3 -m http.server 8080    # open http://localhost:8080
# optional: headless mobile smoke test + screenshots
npm i -D playwright-core && npx playwright install chromium
BASE=http://localhost:8080/ npm run smoke
```

**Tests:** 10 `node --test` unit tests (EXIF round-trip, big-endian TIFF, GPS hemispheres, JPEG/PNG/WebP lossless strip with byte-identical pixels, ICC handling, corrupt-input safety) + a headless Chromium 390×844 touch smoke test.

## FAQ

<details><summary><b>Does SnapScrub upload my photos?</b></summary>

No. Files are read with the File API into memory and processed by JavaScript in your browser tab. There is no server — you can verify in DevTools or simply turn on airplane mode.

</details>
<details><summary><b>Does iPhone already remove location when sharing?</b></summary>

Only sometimes (Share → Options → Location toggle), and it keeps the timestamp, device model and other EXIF. Files sent as documents, AirDrop, email or cloud links usually keep everything. SnapScrub shows you exactly what is inside.

</details>
<details><summary><b>Can it read HEIC?</b></summary>

HEIC is detected, but browsers outside Safari can't decode it. On iPhone, the photo picker usually hands the browser a JPEG automatically.

</details>
<details><summary><b>Why does the re-encoded JPEG lose metadata even without "Lossless"?</b></summary>

Canvas re-encoding never writes EXIF, so JPEG/WebP/PNG exports are clean by construction — and the app re-parses each output to prove it.

</details>
<details><summary><b>Is my colour profile kept?</b></summary>

Lossless mode keeps the ICC profile (it contains no personal data) so colours stay identical.

</details>

## Privacy

SnapScrub has **no backend**. It makes no network requests after the first load, uses no analytics and stores data only in your browser on your device.

## Contributing

Issues and PRs are welcome. Please keep it dependency-free, offline-first and mobile-first, and run `npm test` before opening a PR.

## License & credits

MIT © 2026 — **Created by [@qyyur](https://t.me/qyyur)** (Telegram). If SnapScrub helped you, a ⭐ on GitHub helps others find it.
