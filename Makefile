.PHONY: dev api web data audio upload-audio apk
api:   ; go run ./backend
web:   ; cd frontend && npm run dev
dev:   ; (go run ./backend) & (cd frontend && npm run dev)
data:  ; node scripts/fetch-quran.mjs
audio: ; node scripts/fetch-audio.mjs
upload-audio: ; scripts/upload-audio.sh
apk:   ; scripts/build-apk.sh
