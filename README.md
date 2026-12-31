# Bilhaqq Anzalnah · بالحق أنزلناه

A Quran reader for the web and Android. It shows the Madinah mushaf page by page as it was printed, with recitation,
tafsir, the ten qira'at, search, and tools for memorizing. Free, with no ads and no account.

**[Open the mushaf](https://quraan-xi.vercel.app/#/)** ·
[About the project](https://quraan-xi.vercel.app/about/) ·
[Android app](https://quraan-xi.vercel.app/about/download/) ·
[العربية](README.ar.md)

![The reader on a computer: two facing pages of Surat al-Kahf while a verse is being recited](docs/reader.webp)

<p align="center"><img src="docs/phone.webp" width="620" alt="On a phone: the page with the small player, and the listening screen with one verse and its tafsir" /></p>


## Features

**Reading**
- Four scripts: the 1405H, 1422H and 1441H Madinah prints, and the colour-coded tajweed print.
- Two facing pages or continuous scrolling, sixteen colour themes or your own colours, and text up to 250%.
- Six page styles, from a plain page to ornamented frames.
- Page marks, coloured verse markers, verses highlighted in any colour, notes, and one verse or several shared as a picture.

**Listening**
- 21 recitations by 18 reciters, with verse ranges, repetition, and pages that follow the recitation.
- Word-by-word highlighting for 12 of the recitations. Tapping a word to hear it alone is optional.
- A listening screen with only the verse being recited, and its tafsir under it if you like.

**Understanding**
- Eleven Arabic tafsirs, the i'rab of every verse, reasons for revelation, rare word meanings, and an introduction to every surah.
- The ten qira'at: words read differently are underlined, with who read what, audio, and their explanation and grammar.
- Rare words are coloured on the page; press one for its meaning.
- Search by word, root, phrase or proximity, with letter and word counts.
- One box on the home page finds a surah, a verse (`2:255`), a juz, a page, or words from a verse.

**Memorizing**
- Recite aloud (beta): the verses are covered, and each word shows once you say it right. It stops at a missed
  or wrong word. Speech is recognized on your own device and never uploaded.
- Hide the page and uncover it by word, line or verse, then grade it. Spaced repetition schedules the next review.
- Complete-the-verse drills, answered aloud or uncovered: one verse or several after the one shown, whole or only their opening.
- Recitation contests online, in public or password rooms, by turns or all at once, with a report at the end.
- A list of similar verses with their differences marked.

**Prayer**
- Prayer times for where you are, by 14 calculation methods, and the time left to the next one.
- The adhan at its time, for the prayers you choose. The Android app calls even when it is closed; the site, while it is open.
- A compass to the qibla, corrected for the magnetic north. All of it is worked out on the device, and works offline.

**Off until you switch them on**
- A khatma plan with a daily portion, a review plan that spreads the juz and surahs you have memorized over the days you
  choose, both to be ticked day by day and printed on paper or sent to WhatsApp, auto-scroll, a sleep timer, a silence after each verse to repeat it, a notice on
  pages with a verse of sajda, and a backup file of your marks, notes and settings.

The reader starts simple. Recitation, tafsir, marks and search are on from the beginning; the rest is switched on from
the side menu or the [features page](https://quraan-xi.vercel.app/#/features). Everything you save stays in your browser.


## Run it locally

You need Go 1.23 or later, and Node.js (CI uses version 24).

```sh
git clone https://github.com/akg418/quraan.git
cd quraan
npm --prefix frontend ci
make dev
```

Then open http://localhost:5310. The API runs on port 8787, and the dev server passes `/api` to it. Without `make`, run
`go run ./backend` and `npm --prefix frontend run dev` in two terminals.

The checks CI runs:

```sh
go vet ./...
go test ./...
npm --prefix frontend run lint
npm --prefix frontend run build
```


## How it is built

| Folder | What is in it |
| --- | --- |
| `frontend/` | The reader: React 19, TypeScript, Vite, Tailwind CSS 4. `frontend/about/` is the site around it, in plain HTML |
| `backend/app` | Every `/api` route, with the Quran data embedded in the binary |
| `backend/search` | Search engine, letter counts, similar verses |
| `backend/main.go`, `api/index.go`, `backend/offline` | The same API as a local server, a Vercel function, and a server inside the Android app |
| `android/` | The Android app (WebView) |
| `scripts/` | Data builders and the APK build |

The backend uses only Go's standard library and has no database: the data is compiled into the binary, so it runs the
same locally, on Vercel, and offline on a phone.

### Search

An in-memory index in `backend/search`. Each part of it is built the first time a search needs it.

- Inverted index of word positions, in folded and exact forms, in both mushaf and modern spelling.
- Galloping intersection for AND, k-way heap merge for OR and wildcards, set difference for NOT.
- Binary search over a sorted vocabulary for prefixes, a reversed one for suffixes, and a suffix array for "contains".
- Phrases are consecutive positions; proximity is the smallest window that covers every term.
- Letter counts use prefix sums, so any verse or range takes constant time.
- Banded edit distance for approximate spelling and "did you mean".

`search_test.go` checks the query types against brute force.

**Arabic text.** Diacritics, pause signs, small letters and tatweel are removed from both the text and the query
(`exact=1` keeps them). The forms of alif (أ إ آ ٱ) become a plain alif (ا), alif maqsura (ى) becomes ya (ي), and ta
marbuta (ة) becomes ha (ه). Hamza on a seat (ؤ ئ) is kept, because folding it made a search for «يوم» also match
«يؤمنون» in the results. Every mushaf word is aligned with its modern spelling, so «الصلاة» and «الصلوة» both find the
mushaf's «ٱلصَّلَوٰةَ» in 61 verses (64 times).

**Similar verses.** Candidates share three words in a row. Pairs are scored by their longest common subsequence of words
(Dice ≥ 0.6), and tracing it back marks the words that differ.

### Reader

- **Pages.** In the printed scripts every word is one glyph in a font made for its page, loaded when the page is opened
  (`qcf.ts`). `MushafPage.tsx` draws a page, `Book.tsx` two facing pages, and `ScrollView.tsx` the scrolling view.
- **Recitation.** `player.ts` queues one audio file per verse. If everyayah.com is slow, it also asks quran.com's copy.
- **State.** Small stores on `useSyncExternalStore`, with no state library. Routes are in the URL hash.
- **Memorization.** `hifz.ts` keeps word marks and an SM-2 schedule per page. A grade below 3 brings the page back
  tomorrow; otherwise it returns after 1 day, then 3, then the last interval multiplied by the page's ease.

### Contests

A room is one JSON value in Redis, changed by compare-and-set, and the players poll it, so no server process has to stay
up. Without `KV_REST_API_URL` and `KV_REST_API_TOKEN` it is kept in memory. A name is held while its owner is present and
free once they leave. Speech is judged on each player's own device, so the server trusts the result it is sent.

### Reciting by voice (beta)

`frontend/src/voice` turns speech into Quranic phonetic symbols in the browser with
[HisnLabs/tajweed-v2](https://huggingface.co/Hisnlabs/tajweed-v2) (int8 matmul ONNX via
[quran-program/practice-listener-models](https://huggingface.co/quran-program/practice-listener-models), a one-time
download of ~26 MB, Apache-2.0). Following the voice is the work of a second, streaming model,
[Tilawa](https://tilawa.dev) v1 lite (~25 MB, CC BY 4.0, served from `frontend/public/voice`): it reads each moment once,
so words show sooner on a phone, and the first is asked only about a doubted word. Without it the first does both.
Contests need the first alone. Only the folded letters go to the API to find the verse they come from. The text
is covered, and each word shows once it was said right. It stops at a wrong or missed word, and at slips in the vowels
and basic tajweed (madd, shaddah, ghunnah, ikhfa, iqlab, qalqalah). It can be wrong, and does not replace reciting to a teacher.

### Numbers

- 77,429 words in 6,236 verses; 14,704 distinct words, 1,651 roots, 325,386 letters.
- On a Windows laptop: 0.15 s for the first search, which builds the index, then about 2–6 ms. The server binary is
  about 35 MB and used about 120 MB of memory after a few searches.


## API

| Route | Returns |
| --- | --- |
| `GET /api/surahs`, `/api/juz`, `/api/hizb` | The index |
| `GET /api/pages/{n}?m=v2` | A mushaf page, line by line |
| `GET /api/verse?s=&a=` | One verse and its page |
| `GET /api/search?q=&scope=&near=&exact=1`, `/api/find`, `/api/suggest?q=` | Search |
| `GET /api/count?q=&script=u\|i&fold=1`, `/api/stats?scope=`, `/api/wordcounts` | Counts |
| `GET /api/similar`, `/api/similar-verse` | Similar verses |
| `GET /api/meanings/{n}`, `/api/asbab?s=&a=`, `/api/asbab/page/{n}`, `/api/surah-info/{id}` | Meanings, reasons for revelation, surah introductions |
| `GET /api/qiraat/{n}`, `/api/qiraat/readers` | Qira'at, and the ten readers |
| `GET /api/quiz?scope=`, `/api/voice/find`, `/api/voice/words` | Drills and voice recitation |
| `POST /api/contest/name`, `/api/contest/rooms`, `/api/contest/rooms/{id}/…` | Recitation contests |

A scope is `surah:2`, `surah:2-5`, `juz:30`, `hizb:7` or `page:1-50`.


## Deployment

**Web.** Pushing to `main` deploys to Vercel: the static build in `frontend/dist` and one Go function for `/api/*`. The
private dashboard at `#/admin` counts visitors and app versions. It needs an `ADMIN_TOKEN` environment variable, and
Upstash Redis to keep its numbers. The report page (`/about/report/`) sends what is written in it by email, and needs
`MAIL_USER` and `MAIL_PASSWORD` (a Gmail address and its app password) and `REPORT_TO` (who gets it, separated by commas).

**Android.** The app loads the live site when it is online, so most updates need no new version. Offline, it serves the
bundled site at the same address and runs the Go API on the phone, so marks and notes are the same in both. The 1441H print,
the tafsirs al-Muyassar and al-Mukhtasar and the i'rab are bundled; recitations, the other prints and tafsirs can be downloaded.

```sh
make apk
```

This needs Go, Node.js, JDK 17, Gradle and the Android SDK, and writes `frontend/public/quraan.apk`. The first build
creates `android/release.keystore`. **Back it up:** phones refuse an update that is signed with another key.


## Sources

- **Text, page layouts, tafsirs and word audio:** quran.com (Quran.Foundation). The tafsirs are al-Muyassar, as-Sa'di,
  Ibn Kathir, at-Tabari, al-Qurtubi, al-Baghawi and al-Wasit by Tantawi. Al-Mukhtasar is from QuranEnc, al-Jalalayn from AlQuran Cloud, and Aysar
  at-Tafasir, at-Tahrir wat-Tanwir and the i'rab from [tafsir_api](https://github.com/spa5k/tafsir_api).
- **Printed mushaf fonts:** King Fahd Glorious Quran Printing Complex, served by Quran.Foundation. The 1441H print's web font was prepared by [Ahmad ElGharib](https://t.me/quranfont) and is used here with his permission, from [quran-qcf4](https://github.com/MohamadHajjRabee/quran-qcf4).
- **Recitations:** [everyayah.com](https://everyayah.com).
- **Adhan:** [Aaqib Azeez](https://commons.wikimedia.org/wiki/File:The_Adhan_-_Muslim_Call_to_Prayer_-_Aaqib_Azeez.mp3) (CC0). **Prayer times:** [adhan-js](https://github.com/batoulapps/adhan-js) (MIT).
- **Rare words, reasons for revelation, surah introductions and the table of qira'at:** [Quranpedia](https://quranpedia.net).
- **The explanation and grammar of the qira'at:** the Quran with the explanation and grammar of the ten qira'at in its
  margin, prepared by Fa'iq Fu'ad al-Ghandur (`scripts/tawjih/golden.json`).
- **Roots and lemmas:** Quranic Arabic Corpus, through [quran-morphology](https://github.com/mustafa0x/quran-morphology).
- **Voice model:** [HisnLabs/tajweed-v2](https://huggingface.co/Hisnlabs/tajweed-v2) (int8 ONNX via [quran-program/practice-listener-models](https://huggingface.co/quran-program/practice-listener-models), distilled from `obadx/muaalem-model-v3_2` on `tarteel-ai/whisper-base-ar-quran`), Apache-2.0. Following the voice: `spliced-clean-lite` (int8) of [Tilawa](https://github.com/yazinsai/tilawa) (tilawa.dev), CC BY 4.0, unchanged; its [sources](https://github.com/yazinsai/tilawa/blob/main/NOTICE.md).
- **Other fonts:** Amiri Quran and IBM Plex Sans Arabic, under the SIL Open Font License.

---

For Arabic users: [README.ar.md](README.ar.md)
