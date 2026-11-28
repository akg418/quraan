# قرآني

A Quran reader (site + Android app): printed Madinah mushaf pages, search, tafsir, word meanings,
أسباب النزول, recitation, memorization, and similar-verse (متشابهات) study.

Run locally: `make dev` → http://localhost:5310 (API on :8787). Tests: `go test ./backend/search/`.


## Layout

- `backend/app` — every `/api` route; embeds the Quran data from `backend/app/data` (`go:embed`).
- `backend/main.go` — local API server. `api/index.go` — the same handler as a Vercel Go function.
  `backend/offline` — the same handler on a loopback port, for the Android app.
- `backend/search` — search engine, letter counts, similar verses (see below).
- `frontend/` — React 19 + Vite + Tailwind v4 + TypeScript (dev server proxies `/api`).
- `android/` — the Android app (WebView). `scripts/` — data builders and the APK build.


## Topics and where they're used

**Go (stdlib only)** — `backend/`. `net/http` routes with method patterns (`GET /api/pages/{n}`), data
embedded in the binary, so the API needs no database and runs the same locally, on Vercel and on the phone.

**Search engine** — `backend/search`, index built in memory on the first request (~0.4s):
- inverted index of word positions (folded + diacritics-exact forms, mushaf + modern spelling) — `index.go`
- galloping intersection for AND, k-way heap merge for OR/wildcards, set difference for NOT — `algo.go`
- sorted vocabulary + binary search for prefixes, reversed vocabulary for suffixes, suffix array for
  "contains" and for any text across the whole Quran — `index.go`, `query.go`, `textsearch.go`
- phrase = consecutive positions; proximity = smallest window covering all terms (sliding window)
- letter counts with prefix sums (O(1) per verse/range) — `count.go`
- banded edit distance for approximate spelling and "did you mean" — `algo.go`, `query.go`
- `search_test.go` checks every query type against brute force

**Similar verses (متشابهات)** — `backend/search/similar.go`: candidates share a word trigram; each pair is
scored with word-level LCS (Dice ≥ 0.6) and the LCS backtrace marks the differing words. UI: `Similar.tsx`.

**Printed mushafs** — `pages.json` (1405 print, QCF V1 glyphs) and `pages-v2.json` (1421 print, V2 glyphs,
also used by the colour tajweed print V4). Each word is one glyph in a per-page font loaded on demand from
`verses.quran.foundation` (`frontend/src/qcf.ts`). Default view uses self-hosted Amiri Quran (`public/fonts`).

**Reader** — `ScrollView.tsx` (scroll mode) and `Book.tsx` (two-page spread). On a single page,
`MushafPage.tsx` + `index.css` (`lift-right`/`lift-left`) draw the page as its side of the open mushaf.

**Tafsir, meanings, أسباب النزول** — tafsirs from `api.quran.com` (`meanings.ts`, `TafsirPanel.tsx`); غريب
القرآن from `meanings.json` and أسباب النزول from `asbab.json`, both built from Quranpedia dumps.

**Audio** — word by word from `audio.qurancdn.com/wbw` (`audio.ts`, a tap plays exactly that word);
verse-by-verse recitation from `everyayah.com` as a queue (`player.ts`, `PlayerBar.tsx`).

**Memorization** — `hifz.ts`: test mode hides words, per-word mistake marks, SM-2 spaced repetition per page.
`Recite.tsx`: recite the next verse drill (`/api/quiz`, `/api/verse`).

**User data** — bookmarks, highlights (`marks.ts`), notes (`notes.ts`), memorization and settings live in
the browser's `localStorage`; nothing is stored on the server.

**State** — small stores with `useSyncExternalStore`, no state library. Routing is the URL hash (`#/...`).
Surah/juz/hizb lists are imported from the JSON at build time, so they show instantly.


## API

`/api/surahs`, `/api/juz`, `/api/hizb`, `/api/pages/{n}?m=v2`, `/api/meanings/{n}`, `/api/asbab?s=&a=`,
`/api/asbab/page/{n}`, `/api/search?q=&scope=&near=&exact=1`, `/api/find`, `/api/count?q=&script=u|i&fold=1`,
`/api/stats?scope=`, `/api/suggest?q=`, `/api/similar`, `/api/quiz?scope=`, `/api/verse?s=&a=`,
`/api/wordcounts`, `/api/health`.
Scope: `surah:2`, `surah:2-5`, `juz:30`, `hizb:7`, `page:1-50`.


## Data scripts

- `fetch-quran.mjs` (`make data`), `fetch-divisions.mjs`, `build-verses.mjs` (mushaf ↔ modern spelling,
  roots/lemmas from the Quranic Arabic Corpus), `fetch-mushafs.mjs` — from api.quran.com.
- `build-meanings.py`, `build-asbab.py` — from Quranpedia dumps.
- `fetch-tafsir.mjs` — tafsir al-Muyassar bundled in the APK.
- `fetch-audio.mjs` + `upload-audio.sh` (optional) — mirror a reciter to a Cloudflare R2 bucket.


## Deploy to Vercel (free, Hobby plan)

The static build (`frontend/dist`) plus one Go function (`api/index.go`) for every `/api/*` route;
`vercel.json` sets the build, the `/api` rewrite and cache headers. No database, no environment variables.
Pushing to `main` deploys (repo imported in Vercel, Root Directory = repo root), or `npx vercel --prod`.
The first API request after idle builds the search index (~0.5–1s).


## Android app

`android/` is a WebView of the live site, so updates need no reinstall. `MainActivity.java` intercepts
requests to work offline:
- the APK bundles the built site (served on the site's own origin, so `localStorage` is shared) and the Go
  API (`backend/offline`, built for arm64/armv7 as `libquraanapi.so`, run on a loopback port);
- tafsir al-Muyassar is bundled; mushaf fonts and other tafsirs are kept once viewed, or downloaded all at
  once from the settings (`OfflineDownload.tsx`, Java bridge `QuraanOffline`);
- the «التنزيلات» page (`Downloads.tsx`, app only, bridge `QuraanAudio`) downloads word audio and any
  reciter for a surah, hizb, juz or the whole Quran; downloaded files then play offline. With no internet
  and no file, tapping a word shows a popup linking there (`OfflineNotice.tsx`).

Build and publish the APK as `frontend/public/quraan.apk` (the site's «تحميل التطبيق» button):

```
make apk
```

Needs Go, Node, JDK 17, Gradle and the Android SDK (`brew install openjdk@17 gradle` and
`brew install --cask android-commandlinetools`). The first build creates `android/release.keystore`;
**back it up** — every later version must be signed with the same key, or phones refuse the update.
