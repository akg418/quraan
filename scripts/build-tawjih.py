"""Put the tawjih of scripts/tawjih/golden.json into backend/app/data/qiraat.json.

    python scripts/build-tawjih.py

golden.json is the source: the notes of «القرآن الكريم وبحاشيته توجيه وإعراب القراءات العشر» (فائق فؤاد الغندور), one on
a line, each tied to its words (at: surah, verse, first word, how many, the word itself, whether the book prints it in
red, how it was tied). In its text, p is what the book prints and f, where there is one, the same with its misprints
mended. mushaf: the note opens with the word as the mushaf in our hands has it (Hafs), and what follows tells how others
read it; the notes that open with another reading of it do not have this. Mend there, never in qiraat.json, and run this again: it may be run as often as one likes.
The table of who read what (w) is build-qiraat.mjs's: it is not touched.
"""
import html, json, re, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / 'backend/app/data'
TO_ARABIC, TO_LATIN = str.maketrans('0123456789', '٠١٢٣٤٥٦٧٨٩'), str.maketrans('٠١٢٣٤٥٦٧٨٩', '0123456789')


def tidy(p, first, number):
    """Spaces, brackets' spacing and digits only: no letter and no vowel is touched."""
    q = re.sub(r'[-–_]{4,}', ' ', p.translate(TO_LATIN))  # the rule under a note
    if first and number is not None:
        q = re.sub(r'^\s*%d\s*[-–.]?\s*' % number, '', q)
    q = re.sub(r'^\s*\.?\s*([1-9])\s*[-–.]+\s*\.?\s*[-–]?\s*', r'\1. ', q)
    if not re.match(r'\s*\.\s*\d', q):
        q = re.sub(r'^\s*[.:،]\s*(?=\S)', '', q)
    q = re.sub(r'([(\[])\s+', r'\1', q)
    q = re.sub(r'\s+([)\]])', r'\1', q)
    q = re.sub(r'(?<=[^\s(\[])([(\[])', r' \1', q)
    q = re.sub(r'([)\]])(?=[^\s)\].،:؛])', r'\1 ', q)
    q = re.sub(r'\s+([،؛:.؟])', r'\1', q)
    q = re.sub(r'([،؛:؟])(?=[^\s)])', r'\1 ', q)
    q = re.sub(r'(?<!\d)\.(?=[\u0621-\u064Aﷺ])', '. ', q)
    return re.sub(r'\s+', ' ', q).strip().translate(TO_ARABIC)


def shown(note):
    lines = [tidy(t.get('f', t['p']), i == 0, note['n']) for i, t in enumerate(note['text'])]
    head = ''
    if note.get('mushaf'):  # on a line of its own, told apart from the readings: «(تبلوا): حمزة … بتاءين» reads as if it were his
        word, lines[0] = re.match(r'\(([^()]+)\)\s*:?\s*(.*)$', lines[0]).groups()
        head = '<p class="tafsir-w">الكلمة في المصحف: <span class="tafsir-q">%s</span></p>' % html.escape(word.strip(' :،'), quote=False)
    return head + ''.join('<p>%s</p>' % re.sub(r'\(([^()]{1,90})\)', r'<span class="tafsir-q">(\1)</span>', html.escape(q, quote=False)) for q in lines if q)


def bones(s):
    """The letters alone, without what the two spellings write differently."""
    s = re.sub('[أإآٱ]', 'ا', s.replace('ى', 'ي').replace('ؤ', 'و').replace('ئ', 'ي'))
    s = re.sub(r'[^\u0621-\u064a]', '', s.replace('\u0640', ''))
    return re.sub('[اء]', '', re.sub(r'(.)\1', r'\1', s))


def words(s):
    s = re.sub(r'[^\u0621-\u065f\u0670\u0671\u06d6-\u06ed\s]', ' ', s)
    bare = [b for b in map(bones, s.split()) if b]
    return [b[1:] if len(b) > 3 and b[0] in 'وف' else b for b in bare]


def headed(note, row):
    """Whether the note's own heading is this word: a note may name others by the way."""
    here = words(row[2])
    heads = [words(x) for h in note['head'] or [] for x in re.split('[-–،/:]', h)]
    return any(h and all(w in here for w in h) for h in heads)


def same(row):
    """The word as written, its faces as described, and who reads each: all must be equal."""
    clean = lambda s: re.sub(r'\s+', ' ', re.sub(r'[\u06D6-\u06ED\u0640]', '', s)).strip(' .')
    return clean(row[2]), frozenset((clean(f[0]), frozenset(f[1])) for f in row[3])


def main():
    golden = json.loads((ROOT / 'scripts/tawjih/golden.json').read_text('utf8'))
    verses = {(v['s'], v['a']): v['u'] for v in json.loads((DATA / 'verses.json').read_text('utf8'))}
    path = DATA / 'qiraat.json'
    old = json.loads(path.read_text('utf8'))
    table = {k: [r for r in e['w'] if r[3]] for k, e in old['v'].items()}
    rows = sum(len(r) for r in table.values())
    v = {k: {'w': r} for k, r in table.items() if r}
    covers = lambda row, pos, n: row[0] < pos + n and pos < row[0] + max(1, row[1])

    def attach(key, index, text):
        e = v[key]
        if text not in e.setdefault('e', []):
            e['e'].append(text)
            e.setdefault('em', []).append([])
        about = e['em'][e['e'].index(text)]
        if index not in about:
            about.append(index)
            about.sort()

    texts = [shown(n) for n in golden]
    beside = 0  # words of the notes that the table has nothing on
    for i, note in enumerate(golden):
        ties = [t[:5] for t in note['at']]
        if not ties or not texts[i]:
            sys.exit(f"{note['id']}: no word, or no text")
        met = set()  # places of this note's words that have a row
        for s, a, pos, n, word in ties:
            if ' '.join(verses[s, a][pos - 1:pos - 1 + n]) != word:
                sys.exit(f"{note['id']}: {s}:{a} word {pos} is not «{word}»")
            for j, row in enumerate(v.get(f'{s}:{a}', {'w': []})['w']):
                if row[3] and covers(row, pos, n):
                    attach(f'{s}:{a}', j, i)
                    met |= {(s, a, p) for p in range(row[0], row[0] + max(1, row[1]))} | {(s, a, p) for p in range(pos, pos + n)}
        for s, a, pos, n, word in ties:
            if any((s, a, p) in met for p in range(pos - 1, pos + n + 1)):
                continue  # it has a row, or is read with the word beside it that has one («عما تعملون»)
            # the last word of a verse, read joined to the next: its row is there
            after = v.get(f'{s}:{a + 1}', {'w': []})['w']
            if pos + n - 1 == len(verses[s, a]):
                for j, row in enumerate(after):
                    if row[3] and row[0] == 1 and bones(verses[s, a][-1]) in map(bones, row[2].split()):
                        attach(f'{s}:{a + 1}', j, i)
            e = v.setdefault(f'{s}:{a}', {'w': []})
            j = next((j for j, r in enumerate(e['w']) if not r[3] and r[:2] == [pos, n]), None)
            if j is None:
                j = len(e['w'])
                e['w'].append([pos, n, word, []])
                beside += 1
            attach(f'{s}:{a}', j, i)

    # «سبق ذكر توجيهها»: a word with no note, where the very same word, read the same ways by the same readers, has one
    # that is about it. The nearest before it, or the first after → r: {the word's index: ["s:a:position", the notes]}
    order = sorted(v, key=lambda k: tuple(map(int, k.split(':'))))
    told, bare = {}, []
    for k in order:
        s, a = map(int, k.split(':'))
        for j, row in enumerate(v[k]['w']):
            if not row[3]:
                continue
            here = [n for n, m in zip(v[k].get('e', []), v[k].get('em', [])) if j in m]
            if not here:
                bare.append((s, a, j, row))
            elif own := [n for n in here if headed(golden[n], row)]:
                told.setdefault(same(row), []).append((s, a, row[0], own))
    refs = 0
    for s, a, j, row in bare:
        if places := told.get(same(row)):
            before = [p for p in places if p[:3] < (s, a, row[0])]
            at = before[-1] if before else places[0]
            v[f'{s}:{a}'].setdefault('r', {})[str(j)] = ['%d:%d:%d' % at[:3], at[3]]
            refs += 1

    out = {k: old[k] for k in ('source', 'quranpedia_dump_version', 'audioBase', 'rawis')}
    out['book'] = 'القرآن الكريم وبحاشيته توجيه وإعراب القراءات العشر — فائق فؤاد الغندور'
    out['easy'], out['v'] = texts, {k: v[k] for k in order}
    path.write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')), 'utf8', newline='\n')
    print(f'{len(texts)} notes; {rows} rows of the table, {rows - len(bare)} with a note, {refs} with a reference, {len(bare) - refs} with neither; {beside} words with a note alone')


if __name__ == '__main__':
    main()
