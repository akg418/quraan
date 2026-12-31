# TODO

Changes that are still to be made. Write your name next to one when you start it, and tick it when it is done. New bugs and ideas go here too.

## Changes

- [x] **A loading screen in place of the intro.** The app's name shows from the first moment, while the app loads, and goes when the mushaf is ready. Now it runs for a fixed time (about 4.25 seconds).
  - If the mushaf is ready before the name is finished, the rest is drawn fast, in about a third of a second, then the mushaf opens.
  - The "tap anywhere to skip" hint goes.
  - In `frontend/src/components/Intro.tsx` and `frontend/vite.config.ts`.
- [x] **Draw the dots of the letters.** The letters are drawn by a pen, but their dots appear all at once. Each dot should be drawn on its own, like the rest.
  - The pen strokes are in `frontend/src/introArt.ts`.
- [x] **A golden flash in dark mode.** When the app opens, a faint golden light shows at the top for about a quarter of a second, before the intro starts.
  - Likely cause, not proven yet: the app's own background shows until the intro's code runs. The loading screen will probably fix it.
- [x] **Slow tabs the first time.** Search, similar verses, memorization, recitation and features are slow the first time each is opened, and the screen is empty for a moment. They should be as smooth as the rest of the mushaf.
  - The bar is in `frontend/src/components/TopNav.tsx`, and the pages are loaded by `frontend/src/lazyPage.tsx`.
- [x] **Add Muhammed Maher next to Ahmed Khaled** at the bottom of the pages.
  - In `frontend/src/components/Credit.tsx`.
- [x] **Add a third, simpler book of qira'at explanations (tawjih).** It is added next to the two books already there and replaces neither: all three stay. The two are hard for an ordinary reader. The new one is 614 pages, so this is the largest change here.
- [x] **The verse share card in the 1441H print.** The card should draw the verse in the same 1441H Madinah print as the mushaf, not the one it uses now.
- [x] **From the last page back to al-Fatiha.** On the last page of the mushaf, the swipe that turns to the next page should open al-Fatiha again. In both directions of the mushaf, across and down.
- [x] **Find out why the current intro hangs.**
  - The cause: the page's own thread moved the pen, and the same thread starts the app and lays out the mushaf under it. On a slowed-down processor (6 times) the pen stood still for up to 1.9 seconds and 18 pictures were seen in all.
  - A worker writes the name now (`frontend/src/intro/`), and the app runs once it has begun.
- [x] **The ring round the chosen colour is cut off.** In the bar for colouring verses, when the first colour (the red one) is chosen, the ring round it is clipped on its right side, next to the verse count.
  - The cause: the row of colours scrolls sideways (`overflow-x-auto`), which cuts anything drawn past its edge, and the ring is drawn outside the circle. The row leaves 4px at its sides, just the ring's own width, so the slight growth under the pointer (`hover:scale-110`) pushes it past the edge.
  - In `frontend/src/components/PickBar.tsx`; the ring is in `ColorChoices` in `frontend/src/components/Marks.tsx`, and the row's style is `.color-row` in `frontend/src/index.css`.
- [x] **Find out why everything lags the first time on a phone.** The first time each thing is opened there is a slight lag.
  - The main cause: for some seconds after the app opens, the lines of the pages out of sight are drawn one after another without a rest, and whatever is opened meanwhile waits between them. They stop at a press now (`frontend/src/prepare.ts`).
  - Opening the side menu had every word of the page styled anew: its mark on the page, `data-still`, was also the name the change of theme uses (`frontend/src/index.css`). It has a name of its own now, `data-under`.
  - Others: the closing copy of a panel had the screen laid out twice (`leaves.ts`), the panel of fonts made all 604 fonts of every print it shows (`qcf.ts`), the share card was drawn three times while its sheet came up, and the gaps between a verse's words were measured within the press (`MushafPage.tsx`).
  - The verse menu and the share sheet are drawn once unseen beforehand, as the side menu was (`useRehearsal.ts`).
  - Choosing a verse had the pages on both sides drawn again too: a page now hears only of its own verses (`verseFocus.ts`). The share card is drawn a few words a frame.
  - Measured on a computer slowed down 6 times, where the first opening of a thing is still slower than the second. Not timed on a phone yet.
  - The verse menu, the first time it is opened (`frontend/src/components/VerseMenu.tsx`).
  - The side menu, the first time it is opened, and the first time a toggle inside it is pressed (`frontend/src/components/Navigator.tsx`, `DisplaySettings.tsx`, `Switch.tsx`).
  - PR 124 (2026-12-30) made popups open more smoothly: check on a phone whether the lag is still there after it.
- [x] **The app's bars hide by themselves.** When the reader taps to show the navigation bars and does not touch the screen again for 30 seconds, they should hide on their own.
  - The bars are shown and hidden by `barsHidden` in `frontend/src/App.tsx`.
- [x] **A review plan for those who have memorized.** Like the khatma plan, and a feature of its own to switch on: the reader picks whole juz, surahs or both, and the days, and the table is made of them.
  - In `frontend/src/review.ts` and `frontend/src/components/ReviewCard.tsx`.
- [x] **The plans on paper, for those who would rather not hold the phone.** The khatma's and the review's table is printed, sent to WhatsApp or saved, and each of its days is ticked by itself.
  - What the two share is in `frontend/src/plan.ts` and `frontend/src/components/PlanCard.tsx`; the sheet is drawn in `frontend/src/paper.ts`.
  - The Android app sends and saves it but can't print it: that needs Android's own printing, in a new APK.
- [ ] **Build a new APK.** What was added for reading offline (the 1441H print, the surah names, al-Mukhtasar and the i'rab) reaches the phones only in a new APK.
  - Only Ahmed Khaled can build it: it must be signed with the original `release.keystore`. Without that file `scripts/build-apk.sh` makes a new key, and phones refuse the update.
  - Raise `versionCode` to 37 or more first: the app counts these files as inside it only above 36 (`PACKED` in `frontend/src/offline.ts`).
  - Try it on a real phone with the internet off before it is published. It should be about 68 MB.
- [ ] **Publish the APK as a GitHub release, and take the old APKs out of the repo.** After the new APK is built. The repo's history keeps every version: 39 of them, about 660 MB.
  - Attach it to a release under the same name each time, `quraan.apk`, so that `releases/latest/download/quraan.apk` always gives the newest. That address follows the release marked Latest, which is now the one of al-Dosari's audio: mark the APK's as Latest, and never an audio one after it.
  - Change what points at the file in the repo: `scripts/build-apk.sh`, `APK_URL` and `GITHUB_APK` in `frontend/src/app.ts`, `/quraan.apk` in `backend/app/meta.go` and `vercel.json`. Keep `quraan-apk.json`: the update notice reads it.
  - Apps already on phones ask for `/quraan.apk` on the site or for the file on `main`. Send the first to the release, and make sure the older apps can still update before the file is deleted.
  - Deleting the file frees nothing by itself: the old ones stay in the history. Taking them out rewrites the history of `main`, so both of us agree on it first, keep a backup, and clone again after it.

## Ideas for later

- [x] Adhan, with the prayer times and the qibla.
- [ ] Adhkar.
- [ ] A stronger model for voice recitation. It needs a server with a GPU, and that costs money every month.
