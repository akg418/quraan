# TODO

Changes that are still to be made. Write your name next to one when you start it, and tick it when it is done. New bugs and ideas go here too.

## Changes

- [ ] **Build a new APK.** What was added for reading offline (the 1441H print, the surah names, al-Mukhtasar and the i'rab) reaches the phones only in a new APK.
  - Only Ahmed Khaled can build it: it must be signed with the original `release.keystore`. Without that file `scripts/build-apk.sh` makes a new key, and phones refuse the update.
  - Raise `versionCode` to 37 or more first: the app counts these files as inside it only above 36 (`PACKED` in `frontend/src/offline.ts`).
  - Try it on a real phone with the internet off before it is published. It should be about 68 MB.
- [ ] **Publish the APK as a GitHub release from now on.** Starting with the new APK above, each version goes on a release and is no longer committed to the repo. The old ones stay where they are.
  - Attach it under the same name each time, `quraan.apk`, so that `releases/latest/download/quraan.apk` always gives the newest. That address follows the release marked Latest, which is now the one of al-Dosari's audio: mark the APK's as Latest, and never an audio one after it.
  - Change what points at the file in the repo: `scripts/build-apk.sh`, `APK_URL` and `GITHUB_APK` in `frontend/src/app.ts`, `/quraan.apk` in `backend/app/meta.go` and `vercel.json`. Keep `quraan-apk.json`: the update notice reads it.
  - Apps already on phones ask for `/quraan.apk` on the site or for the file on `main`, which will be the old version: put the release's address in the dashboard's update link, and send `/quraan.apk` to it.

## Ideas for later

- [ ] Adhkar.
- [ ] A stronger model for voice recitation. It needs a server with a GPU, and that costs money every month.
