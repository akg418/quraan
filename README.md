# المصحف

- `backend/` — Go API (port 8787). `backend/app` holds the routes and embeds the Quran data from `backend/app/data`; `backend/main.go` is the local server.
- `api/index.go` — the same API as a Vercel serverless function.
- `backend/search/` — the search engine (built in memory at startup, ~0.25s):
  - inverted index of word positions (folded + diacritics-exact forms, mushaf + modern spelling)
  - galloping intersection for AND, k-way heap merge for wildcards/OR, set difference for NOT
  - sorted vocabulary + binary search for prefix / reversed vocabulary for suffix, suffix array for "contains"
  - phrase = consecutive positions, proximity = smallest window covering all terms (sliding window)
  - letter counts via prefix sums (O(1) per verse/range), any text via suffix array over the whole Quran
  - banded edit distance for approximate spelling and "did you mean"
  - `go test ./search/` stress-tests every query type against brute force
- `frontend/` — React + Vite + Tailwind v4 (port 5310, proxies `/api`).
- Printed mushafs: `backend/app/data/pages.json` is the 1405 Madinah layout and carries each word's QCF V1
  glyph (`g`); `pages-v2.json` is the 1421 layout with V2 glyphs (also used by the colour tajweed print, V4).
  The per-page fonts load from quran.com's CDN (`frontend/src/qcf.ts`). Regenerate with `node scripts/fetch-mushafs.mjs`.
- أسباب النزول: `backend/app/data/asbab.json`, built by `scripts/build-asbab.py` from Quranpedia's dumps.
- `android/` — the Android app (a WebView of the site). See "Android app" below.
- `scripts/` — regenerate data from api.quran.com (`fetch-quran.mjs`, `fetch-divisions.mjs`, `build-verses.mjs`).

API: `/api/pages/{n}?m=v2`, `/api/asbab?s=&a=`, `/api/search?q=&scope=&near=&exact=1`, `/api/count?q=&script=u|i&fold=1`, `/api/stats?scope=`, `/api/suggest?q=`.
Scope: `surah:2`, `surah:2-5`, `juz:30`, `hizb:7`, `page:1-50`.

Run: `make dev` → http://localhost:5310


## Deploy to Vercel (free, Hobby plan)

The site is static React (`frontend/dist`) plus one Go function (`api/index.go`) that serves every `/api/*`
route; `vercel.json` wires the build and the `/api` rewrite. No database, no environment variables.

1. Put the project in a Git repo and push it to GitHub (or run the CLI from this folder).
2. On vercel.com → **Add New → Project** → import the repo. Leave **Root Directory** as the repo root;
   the build/output settings come from `vercel.json`.
   — or with the CLI: `npx vercel` (first time: log in and accept the defaults), then `npx vercel --prod`.
3. Open the deployment URL. The first API request after idle builds the search index (~0.5–1s); later
   requests are fast.

User data (bookmarks, notes, memorization progress) lives in each visitor's browser — nothing is stored
on the server.


## Android app

`android/` is a small WebView app that opens the live site (updates need no reinstall). It also works
offline (everything except recitation audio): the APK bundles the built site and the Go API
(`backend/offline`, run on the phone on a loopback port), plus tafsir al-Muyassar
(`scripts/fetch-tafsir.mjs`); printed-mushaf fonts and other tafsirs are kept on the phone once viewed online. Build the APK and
publish it as `frontend/public/quraan.apk` (the site's «تحميل التطبيق» button links there):

```
make apk
```

Needs Go, Node, JDK 17, Gradle and the Android SDK (`brew install openjdk@17 gradle` and
`brew install --cask android-commandlinetools`). The first build creates `android/release.keystore`;
**back it up** — every later version must be signed with the same key, or phones refuse the update.
