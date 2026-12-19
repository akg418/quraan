# بالحق أنزلناه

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

**Tafsir, meanings, أسباب النزول, surah info, and Qira'at** — tafsirs from `api.quran.com` (`meanings.ts`, `TafsirPanel.tsx`); غريب
القرآن from `meanings.json`, أسباب النزول from `asbab.json`, تعريف ومقاصد السور from `surah-info.json`
(`/api/surah-info/{id}`, `SurahInfoModal.tsx`), and القراءات المتواترة وتوجيهها from `qiraat.json` + `usul.json`
(`/api/qiraat/{n}`, `/api/qiraat/usul`, `QiraatModal.tsx`, `Usul.tsx`, pairing the 10 Qira'at with *حجة القراءات* by Ibn Zanjala and *شرح طيبة النشر* by Al-Nuwayri),
all built from official [Quranpedia](https://quranpedia.net) (OsoulCenter / مركز أصول) dumps (`quranpedia_dump_version: "2026-12-12"`).

**Audio** — word by word from `audio.qurancdn.com/wbw` (`audio.ts`, a tap plays exactly that word);
verse-by-verse recitation from `everyayah.com` as a queue (`player.ts`, `PlayerBar.tsx`).

**Memorization** — `hifz.ts`: test mode hides words, per-word mistake marks, SM-2 spaced repetition per page.
`Recite.tsx`: recite the next verse drill (`/api/quiz`, `/api/verse`).
- No speech recognition: the user taps the words they got wrong to mark them.
- The grade is chosen by the user, separately from the marks (marks don't set it): نسيت = 0, صعب = 3,
  جيد = 4, ممتاز = 5.
- SM-2 (`gradePages`): grade < 3 → back tomorrow; otherwise 1 day, then 3, then interval × ease;
  «صعب» shortens the interval to 60%. Ease follows the SM-2 formula, minimum 1.3.

**User data** — bookmarks, highlights (`marks.ts`), notes (`notes.ts`), memorization and settings live in
the browser's `localStorage`; nothing is stored on the server.

**State** — small stores with `useSyncExternalStore`, no state library. Routing is the URL hash (`#/...`).
Surah/juz/hizb lists are imported from the JSON at build time, so they show instantly.


**Optional features** — `features.ts`: reading, moving between surahs/pages and text size are always on; every
other feature (search, tafsir, recitation, memorization, marks, notes, horizontal view, mushaf/colours, …) starts
off and is switched on from the features page (`#/features`, with «تفعيل الكل»). Visitors from before this change
keep the features they already have data in.

**Dashboard and update notice** — `#/admin` (not linked), routes in `backend/app/meta.go`:
- counts: site visitors, app downloads (`/api/download`), app users by version; one anonymous ping per device
  per day (random id, `app.ts`);
- update notice: the app (1.8+) sends `QuraanBuild/<versionCode>` in its user agent (older apps send none and
  count as 0); when the dashboard's version is higher, the site shows «فيه تحديث جديد» with its message and link.
  Online, every app version loads the live site, so old installs get the notice too.
- storage: Upstash Redis via the Vercel Marketplace (`KV_REST_API_URL`, `KV_REST_API_TOKEN`); without it,
  memory only. `ADMIN_TOKEN` protects the dashboard.


## Arabic text handling

- **Diacritics:** stripped from both the Quran text and the query before matching (`Normalize` in
  `backend/search/normalize.go`), along with waqf signs, small letters and tatweel. `exact=1` keeps them.
- **Letter folding:** أ إ آ ٱ → ا, ى → ي, ة → ه. Hamza on a seat (ؤ ئ) is kept on purpose: folding it made
  «يوم» match «يؤمنون».
- **Uthmani vs. modern spelling:** each mushaf word is aligned with its modern (imlaei) spelling
  (`verses.json`). Word search matches the modern spelling first, then falls back to the mushaf rasm;
  results are shown in the mushaf text with the matched letters highlighted. «الصلاة» and «الصلوة» both find
  «ٱلصَّلَوٰةَ» (64 times in 61 verses).


## Numbers (measured)

- **Text:** 77,429 words in 6,236 verses; 14,704 distinct words (folded, modern spelling); 1,651 roots;
  325,386 letters.
- **Search time:** inside the server ~0.3 ms («الصلاة») to ~1.8 ms («الله», 2,557 hits). On a warm Vercel
  instance under 1 ms of compute; ~0.4 s round trip from Egypt, almost all network.
- **Binary:** ~26–30 MB with all data embedded (macOS 29.8 MB; Android arm64 26.3 MB, armv7 26.7 MB).
- **Memory:** ~200 MB RSS after start-up and a few queries.
- **Start-up:** index build ~0.4 s. First request on a cold Vercel instance ~3.7 s (instance start + data
  decode + index); later requests are fast.


## Design decisions

- **Index built once per instance**, lazily on the first request (`sync.Once` in `backend/app`), not per
  request. Only the first request after idle pays for it; surah/juz/hizb lists ship in the frontend bundle,
  so the home page never waits for it.
- **Similar verses are computed once** on the first `/api/similar` request (`simOnce`) and kept for the
  instance: ~70 ms first time, ~14 ms after.
- **Search runs in Go on a server, not in the browser:**
  - the data is ~20 MB of JSON every visitor would have to download;
  - the index needs ~200 MB RAM and ~0.4 s CPU, heavy for low-end phones;
  - the same code runs on Vercel, locally, and as a native binary inside the Android app for offline use.

  A browser build (JS/WASM) is possible, but it would move that cost to the user's device.


## Sources

- **Quran text** (uthmani + imlaei), surahs, pages, juz/hizb, mushaf page layouts: quran.com API
  (Quran.Foundation).
- **Printed mushafs:** fonts, not images. King Fahd Complex QCF fonts, served by Quran.Foundation's CDN
  (`verses.quran.foundation`):
  - V1: Madinah 1405 print;
  - V2: Madinah 1421 print;
  - V4: colour-coded tajweed print (COLRv1 colour fonts) on the 1421 layout.
- **Default script:** Amiri Quran; UI font IBM Plex Sans Arabic. Both under the SIL Open Font License,
  self-hosted.
- **Roots and lemmas:** Quranic Arabic Corpus (via `mustafa0x/quran-morphology`).
- **Tafsir:** quran.com API — الميسّر، السعدي، ابن كثير، الطبري، القرطبي، البغوي، الوسيط (طنطاوي).
- **غريب القرآن:** quranpedia.net dumps — السراج (الخضيري)، كلمات القرآن (حسنين مخلوف)، تذكرة الأريب
  (ابن الجوزي)، التبيان (ابن الهائم).
- **أسباب النزول:** quranpedia.net dumps — أسباب نزول القرآن (الواحدي)، المحرر في أسباب نزول القرآن (المزيني).
- **القراءات المتواترة وتوجيهها (`quranpedia_dump_version: "2026-12-12"`):** quranpedia.net dumps — القراءات العشر (`qiraat.json.gz`)، **حجة القراءات** لأبي زرعة ابن زنجلة (ت نحو 403هـ، تحقيق سعيد الأفغاني — `book-99.json`)، و**شرح طيبة النشر في القراءات العشر** لأبي القاسم النويري (ت 857هـ، دار الكتب العلمية 1423هـ — `book-453.json`؛ متن النويري فقط بعد حذف مقدمات التحقيق وهوامش المحقق بالكامل، مع الإبقاء على زيادات النسخ `[...]`).
- **Word pronunciation:** quran.com word-by-word recordings (`audio.qurancdn.com/wbw`).
- **Recitation:** everyayah.com, 20 recitations by 17 reciters:
  - العفاسي، الدوسري، الحصري (مرتّل ومعلّم)، المنشاوي (مرتّل ومجوّد)، عبد الباسط (مرتّل ومجوّد)؛
  - السديس، الشريم، المعيقلي، الغامدي، الشاطري، الحذيفي، محمد أيوب؛
  - القطامي، فارس عباد، العجمي، الطبلاوي، هاني الرفاعي.


## API

`/api/surahs`, `/api/juz`, `/api/hizb`, `/api/pages/{n}?m=v2`, `/api/meanings/{n}`, `/api/asbab?s=&a=`,
`/api/asbab/page/{n}`, `/api/search?q=&scope=&near=&exact=1`, `/api/find`, `/api/count?q=&script=u|i&fold=1`,
`/api/stats?scope=`, `/api/suggest?q=`, `/api/similar`, `/api/quiz?scope=`, `/api/verse?s=&a=`,
`/api/wordcounts`, `/api/health`, `/api/app/latest`, `POST /api/ping`, `/api/download`,
`/api/admin/stats`, `/api/admin/config` (Bearer `ADMIN_TOKEN`).
Scope: `surah:2`, `surah:2-5`, `juz:30`, `hizb:7`, `page:1-50`.


## Data scripts

- `fetch-quran.mjs` (`make data`), `fetch-divisions.mjs`, `build-verses.mjs` (mushaf ↔ modern spelling,
  roots/lemmas from the Quranic Arabic Corpus), `fetch-mushafs.mjs` — from api.quran.com.
- `build-meanings.py`, `build-asbab.py` — from Quranpedia dumps.
- `fetch-tafsir.mjs` — tafsir al-Muyassar bundled in the APK.
- `fetch-audio.mjs` + `upload-audio.sh` (optional) — mirror a reciter to a Cloudflare R2 bucket.


## Deploy to Vercel (free, Hobby plan)

The static build (`frontend/dist`) plus one Go function (`api/index.go`) for every `/api/*` route;
`vercel.json` sets the build, the `/api` rewrite and cache headers. The dashboard needs Upstash Redis (Marketplace)
and an `ADMIN_TOKEN` environment variable; everything else needs neither.
Pushing to `main` deploys (repo imported in Vercel, Root Directory = repo root), or `npx vercel --prod`.
The first API request after idle starts an instance and builds the search index (~3.7s measured).


## Android app

`android/` is a WebView of the live site, so updates need no reinstall. `MainActivity.java` intercepts
requests to work offline:
- the APK bundles the built site and the Go API (`backend/offline`, built for arm64/armv7 as
  `libquraanapi.so`, run on a loopback port);
- the offline copy is **not** served from localhost. The WebView serves the bundled site on the real origin
  `https://quraan-xi.vercel.app` (`shouldInterceptRequest`), and only `/api/*` is proxied to `127.0.0.1`
  inside Java. The page sees one origin, so bookmarks, notes and memorization (`localStorage`) are the same
  online and offline. The phone's browser and the app keep separate storage;
- tafsir al-Muyassar is bundled; mushaf fonts and other tafsirs are kept once viewed, or downloaded all at
  once from the settings (`OfflineDownload.tsx`, Java bridge `QuraanOffline`);
- the «التنزيلات» page (`Downloads.tsx`, app only, bridge `QuraanAudio`) downloads word audio and any
  reciter for a surah, hizb, juz or the whole Quran; downloaded files then play offline. With no internet
  and no file, tapping a word shows a popup linking there (`OfflineNotice.tsx`).

Distributed as an APK, not on the Play Store: https://quraan-xi.vercel.app/quraan.apk. Because it is
sideloaded, Play Protect shows a warning at install.

Build and publish the APK as `frontend/public/quraan.apk` (the site's «تحميل التطبيق» button):

```
make apk
```

Needs Go, Node, JDK 17, Gradle and the Android SDK (`brew install openjdk@17 gradle` and
`brew install --cask android-commandlinetools`). The first build creates `android/release.keystore`;
**back it up** — every later version must be signed with the same key, or phones refuse the update.

## Reciting by voice (beta)

The microphone button follows a recitation word by word (`frontend/src/voice`). Speech is turned into letters on the
reader's own device by [quran-fastconformer-ctc-ar](https://huggingface.co/mrmuminov/quran-fastconformer-ctc-ar)
(CC BY 4.0, fine-tuned from NVIDIA's `stt_ar_fastconformer_hybrid_large_pcd_v1.0`), downloaded once (174 MB) and kept
in the browser's cache; `voice/bank.bin` is its mel filterbank. The API only finds which verse the letters are from
(`/api/voice/find`). It compares words, not vowels or tajweed.

It can also test: choose surahs, juz or hizb (the same choice as the recitation drill page, `frontend/src/recitePool.ts`),
be shown a random verse that has another after it in that scope, and go on from it, for a set number of verses or freely.
The last 30 recitations are kept in the browser.
