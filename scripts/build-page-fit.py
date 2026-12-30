"""frontend/src/pageFit.json: how wide each printed page is, so the reader knows its font size without measuring it.

For each printed mushaf (v1: 1405, v2: 1421, v4: tajweed, m1441: 1441) and each page: the width of its
widest line, in thousandths of the font size, and which of its lines the print sets in the middle with normal word
gaps instead of stretching them (scripts/print-lines.json: [page, line]). The widths are read from the page fonts
themselves, one per page, downloaded to a cache folder (m1441's are the site's own: scripts/build-mushaf-1441.py).

  pip install fonttools brotli
  python scripts/build-page-fit.py <cache folder> [the prints to do, if not all]
"""
import io, json, os, sys, urllib.request
from concurrent.futures import ThreadPoolExecutor
from fontTools.ttLib import TTFont

CDN = "https://verses.quran.foundation/fonts/quran/hafs"
DIRS = {"v1": "v1/woff2", "v2": "v2/woff2", "v4": "v4/colrv1/woff2", "m1441": None}
OWN = os.path.join(os.path.dirname(__file__), "../frontend/public/fonts/m1441")
DATA = os.path.join(os.path.dirname(__file__), "../backend/app/data")


def font(kind, page, cache):
    path = os.path.join(cache, f"{kind}-p{page}.woff2") if DIRS[kind] else os.path.join(OWN, f"p{page}.woff2")
    if not os.path.exists(path):
        req = urllib.request.Request(f"{CDN}/{DIRS[kind]}/p{page}.woff2", headers={"User-Agent": "Mozilla/5.0"})
        body = urllib.request.urlopen(req, timeout=60).read()
        with open(path + ".part", "wb") as f:
            f.write(body)
        os.replace(path + ".part", path)
    with open(path, "rb") as f:
        return TTFont(io.BytesIO(f.read()), lazy=True)


def pages_of(kind):
    def load(name):
        with open(os.path.join(DATA, name), encoding="utf-8") as f:
            return json.load(f)
    pages = load("pages.json" if kind == "v1" else "pages-v2.json")
    if kind in ("v4", "m1441"):  # the 1421 print's words on lines of its own (see pagesV4 in backend/app/app.go)
        for page, lines in load("lines-v4.json").items():
            p = pages[int(page) - 1]
            words = [w for line in p["lines"] for w in line.get("words", [])]
            p["lines"] = [{"type": "surah"} if n < 0 else {"type": "bismillah"} if n == 0
                          else {"type": "text", "words": [words.pop(0) for _ in range(n)]} for n in lines]
    return pages


def fit(kind, page, centred, cache):
    """(widest line in font sizes * 1000, indexes of the centred lines among those holding text or a bismillah)"""
    f = font(kind, page["number"], cache)
    cmap, hmtx, em = f.getBestCmap(), f["hmtx"], f["head"].unitsPerEm
    full, short, i = 0, [], 0
    for n, line in enumerate(page["lines"], 1):
        if line["type"] == "text":
            # the 1421 fonts have no space (it follows a quarter's mark): another font draws it, a quarter wide
            w = sum(hmtx[cmap[ord(c)]][0] / em if c != " " or 32 in cmap else 0.25 for x in line["words"] for c in x["g"])
            full = max(full, w)
            if [page["number"], n] in centred:
                short.append(i)
        i += line["type"] in ("text", "bismillah")
    return round(full * 1000), short


def main():
    cache = sys.argv[1]
    os.makedirs(cache, exist_ok=True)
    path = os.path.join(os.path.dirname(__file__), "../frontend/src/pageFit.json")
    with open(path, encoding="utf-8") as f:
        out = json.load(f)
    with open(os.path.join(os.path.dirname(__file__), "print-lines.json"), encoding="utf-8") as f:
        centred = json.load(f)["centred"]
    for kind in sys.argv[2:] or DIRS:
        pages = pages_of(kind)
        with ThreadPoolExecutor(12) as pool:
            fits = list(pool.map(lambda p: fit(kind, p, centred.get(kind) or centred["v4"], cache), pages))
        out[kind] = {"w": [w for w, _ in fits], "short": {str(p["number"]): s for p, (_, s) in zip(pages, fits) if s}}
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        json.dump(out, f, separators=(",", ":"))
        f.write("\n")
    print(os.path.getsize(path), "bytes")


if __name__ == "__main__":
    main()
