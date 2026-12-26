"""Build backend/app/data/meanings.json from Quranpedia's غريب القرآن dump.

Source: https://quranpedia.net/dumps/meanings.json.gz (free to use inside apps, no attribution required).
Each entry's text is aligned to word positions in the verse (imlaei spelling, fuzzy), so the reader can
show a word's meaning on hover. Usage: python3 scripts/build-meanings.py path/to/meanings.json
"""
import json, re, sys, os

HARAKAT = re.compile('[ً-ْٰـ۟-ۭ]')
def fold(w):
    w = HARAKAT.sub('', w)
    w = re.sub('[أإآٱ]', 'ا', w).replace('ى', 'ي').replace('ة', 'ه').replace('ؤ', 'و').replace('ئ', 'ي').replace('ء', '')
    return re.sub(r'[^ء-ي]', '', w)
def lev(a, b):
    prev = list(range(len(b) + 1))
    for i in range(1, len(a) + 1):
        cur = [i]
        for j in range(1, len(b) + 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] != b[j - 1])))
        prev = cur
    return prev[-1]
def dist(t, w):  # tolerate a missing/extra alef or a leading و/ف/ب/ل
    if t == w: return 0
    d = lev(t, w)
    for p in 'وفبل':
        if w.startswith(p): d = min(d, lev(t, w[1:]) + 0.5)
        if t.startswith(p): d = min(d, lev(t[1:], w) + 0.5)
    return min(d, lev(t.replace('ا', ''), w.replace('ا', '')) + 0.5)

root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
verses = {(v['s'], v['a']): [fold(w) for w in (v.get('i') or v['u'])] for v in json.load(open(os.path.join(root, 'backend/app/data/verses.json'), encoding='utf-8'))}
data = json.load(open(sys.argv[1], encoding='utf-8'))['data']
# the second place is empty: كلمات القرآن was left out, its text in the dump is shifted onto the wrong words in places.
# The numbers of the others stay, as saved copies of the data use them
ORDER = ['السراج في بيان غريب القرآن', None, 'تذكرة الأريب في تفسير الغريب', 'التبيان في تفسير غريب القرآن']
SHORT = ['السراج (الخضيري)', '', 'تذكرة الأريب (ابن الجوزي)', 'التبيان (ابن الهائم)']
out, total, placed = {}, 0, 0
for x in data:
    F = verses.get((x['surah'], x['ayah']))
    if not F: continue
    rows = out.setdefault(f"{x['surah']}:{x['ayah']}", [])
    for m in x['meanings']:
        name = m['book_info']['name']
        if name not in ORDER: continue
        b = ORDER.index(name)
        for e in m['words']:
            meaning = re.sub(r'\s+', ' ', e['meaning']).strip()
            toks = [t for t in (fold(t) for t in e['text'].split()) if t]
            if not toks or not meaning: continue
            total += 1
            k, best, bp = len(toks), 1e9, 0
            for p in range(0, max(1, len(F) - k + 1)):
                d = sum(dist(toks[i], F[p + i]) for i in range(min(k, len(F) - p)))
                if d < best: best, bp = d, p
            ok = best <= max(1, 0.34 * sum(map(len, toks)) / 2)
            placed += ok
            # [first word position (1-based, 0 = not located), word count, book, word as written, meaning]. A text that
            # runs on into the next verse (91:9) is on the words of its own only
            rows.append([bp + 1 if ok else 0, min(k, len(F) - bp) if ok else 0, b, e['text'], meaning])
# السراج was compared entry by entry with another digital copy of the book (shamela.ws/book/14531). siraj-fixes.json holds
# what came out of it: entries the dump has under another surah or verse, cut short or left out, words that come twice in
# the verse (0 where the book does not settle which one), and spellings where both copies lost a hamza (يَاخُذ for يَأْخُذ)
fixes = json.load(open(os.path.join(root, 'scripts/siraj-fixes.json'), encoding='utf-8'))
for f in fixes['rows']:
    b = f.get('book', 0)
    if f['from']:
        s, a, text, meaning = f['from']
        old = out[f'{s}:{a}']
        i = next(i for i, r in enumerate(old) if r[2] == b and r[3:] == [text, meaning])
        del old[i]
    if not f['to']: continue
    s, a, pos, n, text, meaning = f['to']
    rows = out.setdefault(f'{s}:{a}', [])
    # السراج comes first, in the order of the verse
    i = next((i for i, r in enumerate(rows) if r[2] != 0 or r[0] > pos), len(rows)) if b == 0 else len(rows)
    rows.insert(i, [pos, n, b, text, meaning])
WORD = re.compile('[ء-ْٰ]+')
for rows in out.values():
    for r in rows:
        if r[2] == 0: r[3:] = [WORD.sub(lambda m: fixes['words'].get(m[0], m[0]), x) for x in r[3:]]
out = {k: r for k, r in out.items() if r}
placed = sum(1 for rows in out.values() for r in rows if r[0])
json.dump({'books': SHORT, 'source': 'quranpedia.net', 'v': out}, open(os.path.join(root, 'backend/app/data/meanings.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print(f'{placed}/{sum(map(len, out.values()))} placed on words, {len(out)} verses')
