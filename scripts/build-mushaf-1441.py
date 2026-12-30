"""frontend/public/fonts/m1441/p<page>.woff2: the page fonts of the 1441H print, one file a page.

The print's font comes as 47 files of about 13 pages each (0.8 MB), with a JSON file a page that says which glyph is
which word: the dataset `quran-qcf4` (fonts-woff2/, pages/, font-map.json). Here each page gets a small font of its own,
whose glyphs carry the codes the 1421 print has for the same words (`g` in pages-v2.json). So the words, their order and
their numbers are ours and are not touched: the reader draws the pages of the tajweed print (v4: its lines are this
print's too) with another font.

  pip install fonttools brotli
  python scripts/build-mushaf-1441.py <the dataset's folder>

What it sees to:
- the JSON leaves out the glyphs that lie over a word (a pause sign, the line over a verse of sajda). They are in the
  font, right after the word, with no width; and they are drawn in the word's own glyph too. Here they are taken out of
  the word and kept in their own glyph, as in the other prints, so a coloured word leaves them in ink. The two together
  draw what the whole word did.
- it stops if a word is missing, extra or on another line than in our data.
"""
import json, os, sys
from concurrent.futures import ProcessPoolExecutor
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
DATA = os.path.join(ROOT, "backend/app/data")
OUT = os.path.join(ROOT, "frontend/public/fonts/m1441")
OVER = 50  # a glyph narrower than this lies over the word before it
SAJDA = "#1969"  # how the dataset names ۩
# one word in our data, two in the dataset
JOINED = {(2, 181): "بَعْدَ مَا", (8, 6): "بَعْدَ مَا", (37, 130): "إِلْ يَاسِينَ"}


def load(*path):
    with open(os.path.join(*path), encoding="utf-8") as f:
        return json.load(f)


def shape(page):
    """its lines: how many words, 0 for a basmala, or minus a surah's number for its title (as in lines-v4.json)"""
    return [len(l["words"]) if l["type"] == "text" else -l["surah"] if l["type"] == "surah" else 0 for l in page["lines"]]


def glyphs_of(page, theirs, lines, codes):
    """for each of our words on the page: (word, the dataset's codes that draw it)"""
    items, at = [], 0  # [verse, is a number, codes, line]
    star = []
    flat = [(n, w) for n, l in enumerate(theirs["lines"]) for w in l["words"] if w["type"] in ("word", "end", "quarter")]
    for i, (n, w) in enumerate(flat):
        nxt = flat[i + 1][1]["code"] if i + 1 < len(flat) else w["code"] + (1 if w["type"] == "end" else 3)
        own = [w["code"], *(c for c in range(w["code"] + 1, nxt) if c in codes)]
        if w["type"] == "quarter":
            star = own
        elif w["text"] == SAJDA:
            items[-1][2] += own
        else:
            items.append([tuple(map(int, w["verse_key"].split(":"))), w["type"] == "end", star + own, n])
            star = []
    out = []
    for n, count in enumerate(lines):
        for _ in range(max(count, 0)):
            w = page[len(out)]
            verse, end, own, line = items[at]
            at += 1
            if JOINED.get(verse) == w["t"]:
                own = own + items[at][2]
                at += 1
            if (verse, end, line) != ((w["s"], w["a"]), bool(w["e"]), n):
                raise SystemExit(f"page {theirs['page']}: {w['s']}:{w['a']} {w['t']} is not where the dataset has it")
            out.append((w, own))
    if at != len(items) or len(out) != len(page):
        raise SystemExit(f"page {theirs['page']}: words left over")
    return out


def contours(font, code):
    """the glyph's contours where they are drawn: its side bearing says where its left edge falls, whatever its points say"""
    name = font.getBestCmap()[code]
    g = font["glyf"][name]
    if not g.numberOfContours:
        return []
    points, ends, flags = g.getCoordinates(font["glyf"])
    off = font["hmtx"][name][1] - g.xMin
    cs = [([(x + off, y) for x, y in points[a:b + 1]], list(flags[a:b + 1])) for a, b in zip([0, *(e + 1 for e in ends[:-1])], ends)]
    # a bit of dust far from all the rest of the word (there are a few in the font) is left out
    boxes = [box(c) for c in cs]
    dust = [b for b in boxes if max(b[2] - b[0], b[3] - b[1]) <= 150
            and min((max(o[0] - b[2], b[0] - o[2]) for o in boxes if o is not b), default=0) > 1000]
    return [c for c, b in zip(cs, boxes) if b not in dust]


def box(contour):
    xs, ys = zip(*contour[0])
    return min(xs), min(ys), max(xs), max(ys)


def take(word, sign):
    """moves the sign's contours out of the word: it is drawn there too, up to 10 units off, and the line of a sajda longer"""
    out = []
    for b in dict.fromkeys(map(box, sign)):  # one of them has its dot twice
        far = lambda w: max(abs(p - q) for p, q in zip(box(w), b))
        near = min(word, key=far)
        line = b[3] - b[1] < 150 and b[2] - b[0] > 1500
        if far(near) > (900 if line else 12):
            raise ValueError(f"a sign that is not drawn in its word: {b}, the nearest {box(near)}")
        word.remove(near)
        out.append(near)
    return out


def draw(cs):
    pen = TTGlyphPen(None)
    from fontTools.ttLib.tables._g_l_y_f import Glyph, GlyphCoordinates
    from fontTools.ttLib.tables import ttProgram
    from array import array
    if not cs:
        return pen.glyph()
    g = Glyph()
    g.numberOfContours = len(cs)
    g.coordinates = GlyphCoordinates([p for c in cs for p in c[0]])
    g.flags = array("B", [f & 1 for c in cs for f in c[1]])
    g.endPtsOfContours, n = [], -1
    for c in cs:
        n += len(c[0])
        g.endPtsOfContours.append(n)
    g.program = ttProgram.Program()
    g.program.fromBytecode(b"")
    return g


def build(job):
    name, src, pages = job
    # unpacking a font is the slow part (a minute for them all): it is done once, into ttf/
    plain = os.path.join(src, "ttf", f"{name}.ttf")
    if not os.path.exists(plain):
        os.makedirs(os.path.dirname(plain), exist_ok=True)
        packed = TTFont(os.path.join(src, "fonts-woff2", f"{name}_W.woff2"))
        packed.flavor = None
        packed.save(plain)
    font = TTFont(plain)
    cmap, hmtx, em = font.getBestCmap(), font["hmtx"], font["head"].unitsPerEm
    done = {}
    for page, lines in pages:
        n = page["number"]
        words = [w for l in page["lines"] for w in l.get("words", [])]
        glyphs, wide, codes = {".notdef": draw([])}, {".notdef": 0}, {}
        def put(code, cs, width):
            g = f"g{len(glyphs)}"
            glyphs[g], wide[g], codes[ord(code)] = draw(cs), width, g
        for w, own in glyphs_of(words, load(src, "pages", f"{n:03}.json"), lines, cmap):
            to = [c for c in w["g"] if c != " "]
            parts = [[contours(font, c), hmtx[cmap[c]][0]] for c in own]
            # the overlays of a word that has no code for them stay in the word, which draws them itself
            if len(parts) > len(to):
                parts = [p for p in parts if p[1] >= OVER]
            else:
                word = None
                for p in parts:
                    if word and p[1] < OVER:
                        try:
                            p[0] = take(word[0], p[0])
                        except ValueError as e:
                            raise SystemExit(f"page {n}: {w['s']}:{w['a']} {w['t']}: {e}")
                        p[1] = 0
                    else:
                        word = p
            if len(parts) > len(to):
                raise SystemExit(f"page {n}: {w['t']}: {len(parts)} glyphs, {len(to)} codes")
            # a sign the 1421 print has and this one has not
            for code, (cs, width) in zip(to, parts + [[[], 0]] * (len(to) - len(parts))):
                put(code, cs, width)
        glyphs["space"], wide["space"], codes[32] = draw([]), hmtx[cmap[32]][0], "space"
        fb = FontBuilder(em, isTTF=True)
        fb.setupGlyphOrder(list(glyphs))
        fb.setupCharacterMap(codes)
        fb.setupGlyf(glyphs)
        fb.setupHorizontalMetrics({g: (wide[g], getattr(glyphs[g], "xMin", 0) if glyphs[g].numberOfContours else 0) for g in glyphs})
        # the 1421 fonts' own height, so a word stands in its line and its colour round it as there
        fb.setupHorizontalHeader(ascent=3000, descent=-1500)
        fb.setupOS2(sTypoAscender=3000, sTypoDescender=-1500, sTypoLineGap=0, usWinAscent=3706, usWinDescent=1986)
        fb.setupNameTable({"copyright": "King Fahad Complex, All rights reserved.", "familyName": f"QCF4 Hafs p{n}", "styleName": "Regular"})
        fb.setupPost(keepGlyphNames=False)
        fb.font.flavor = "woff2"
        path = os.path.join(OUT, f"p{n}.woff2")
        fb.save(path)
        done[n] = os.path.getsize(path)
    return done


def main():
    src = sys.argv[1]
    os.makedirs(OUT, exist_ok=True)
    own = load(DATA, "lines-v4.json")
    jobs = {}
    for page in load(DATA, "pages-v2.json"):
        n = page["number"]
        jobs.setdefault(load(src, "font-map.json")[str(n)], []).append((page, own.get(str(n)) or shape(page)))
    size = {}
    with ProcessPoolExecutor() as pool:
        for d in pool.map(build, [(name, src, pages) for name, pages in jobs.items()]):
            size |= d
    print(len(size), "pages,", round(sum(size.values()) / 1e6, 1), "MB, the largest", max(size.items(), key=lambda x: x[1]))


if __name__ == "__main__":
    main()
