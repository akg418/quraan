"""Add the simplified tawjih to backend/app/data/qiraat.json, from the PDF
«القرآن الكريم مع توجيه وإعراب القراءات العشر», prepared by فائق فؤاد الغندور.

Run it after build-qiraat.mjs, which writes that file anew:
  pip install pymupdf
  python3 scripts/build-tawjih-easy.py path/to/book.pdf

The book follows the 604 pages of the Madinah mushaf: the page in a box, the tawjih around it, in two columns. Each note opens with its verse's number and the word in red. The text is kept as printed; only its layout is undone.
What could not be placed is listed in scripts/tawjih-easy-review.json.
"""
import html, json, re, sys, unicodedata as U
from collections import Counter
from difflib import SequenceMatcher
from pathlib import Path

import pymupdf

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / 'backend/app/data'
BOOK = 'توجيه وإعراب القراءات العشر — فائق فؤاد الغندور'
FIRST, LAST, OFFSET = 4, 607, 3  # the PDF's pages of the mushaf; page 4 is the mushaf's first
MIDDLE = 300  # x between the two columns
FOOT = 766  # y of the last line of text, above the page's number

# the PDF names these glyphs by their vowel alone: they are a shadda with it
SHADDA = {839: '\u0651\u064c', 840: '\u0651\u064d', 841: '\u0651\u064e', 842: '\u0651\u064f', 843: '\u0651\u0650', 786: '\u0651\u064b'}
SIGNS = {72: 'ﷺ', 85: 'ﷺ', 56: 'ﷻ', 88: 'عليه السلام'}


def norm(s):
    s = re.sub(r'[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]', '', s).replace('ی', 'ي').replace('ک', 'ك')
    for a, b in (('[أإآٱ]', 'ا'), ('ى', 'ي'), ('ة', 'ه'), ('ؤ', 'و'), ('ئ', 'ي')):
        s = re.sub(a, b, s)
    return re.sub(r'\s+', ' ', re.sub(r'[^\u0621-\u064A\s]', ' ', s)).strip()


def skel(s):
    return re.sub('و+', 'و', re.sub('ي+', 'ي', re.sub('[اء]', '', norm(s))))


def bones(s):
    """Like skel(), with every hamza left out whatever carries it: the book writes «أءذا», «شطأه» and «أئمة» its own way."""
    s = re.sub('[أإآٱاءؤئ]', '', re.sub(r'[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]', '', s))
    return re.sub('و+', 'و', re.sub('ي+', 'ي', norm(s)))


def all_bones(s):
    s = s.replace('ی', 'ي').replace('ک', 'ك')
    return [b for w in re.split(r'[^\u0621-\u065F\u0670-\u0671\u06D6-\u06ED]+', s) if len(norm(w)) > 1 for b in [bones(w)] if b]


def skels(s):
    return [x for x in map(skel, norm(s).split()) if x]


def glyphs(page):
    """One entry per drawn glyph; the letters of a ligature (لا، لله) stay together, in reading order."""
    out = []
    for t in page.get_texttrace():
        c, font, i = t['chars'], t['font'], 0
        r, g = (t['color'] + (0, 0))[:2] if len(t['color']) == 3 else (0, 0)
        while i < len(c):
            j = i + 1
            while j < len(c) and c[j][1] < 0:
                j += 1
            s, gid = ''.join(chr(x[0]) for x in c[i:j]), c[i][1]
            if 'AGA' in font:
                s = SIGNS.get(gid, '')
            elif gid in SHADDA and font.startswith(('Times', 'Arial')):
                s = SHADDA[gid]
            elif 761 <= gid <= 770 and font.startswith(('Times', 'Arial')):
                s = str(gid - 761)  # the drawn ٠ to ٩: the PDF names some of them as another number
            elif s and 0xFE70 <= ord(s[0]) <= 0xFEFF:
                s = U.normalize('NFKC', s)
            if s:
                out.append({'s': s, 'x0': c[i][3][0], 'x1': c[i][3][2], 'y': c[i][2][1], 'red': r > .6 and g < .45,
                            'quran': 'KFGQPC' in font, 'mark': U.combining(s[0]) > 0})
            i = j
    return out


def read_line(gs):
    """A line's glyphs, by where they stand → [(text, red)] in reading order."""
    base = sorted((g for g in gs if not g['mark']), key=lambda g: -g['x0'])
    letters = [g for g in base if U.bidirectional(g['s'][0]) in ('AL', 'R')]
    # the gaps Word closed by drawing the next letter over the space
    base = [g for g in base if not g['s'].isspace() or not any(
        min(g['x1'], o['x1']) - max(g['x0'], o['x0']) > .4 * (g['x1'] - g['x0']) for o in letters)]
    marks = {}
    for m in (g for g in gs if g['mark']):
        near = min(letters, default=None, key=lambda g: 0 if g['x0'] - .3 <= m['x0'] < g['x1'] - .3
                   else min(abs(m['x0'] - g['x0']), abs(m['x0'] - g['x1'])) + .01)
        if near:
            marks[id(near)] = marks.get(id(near), '') + m['s']
    order, i = [], 0
    while i < len(base):  # numbers read left to right
        j = i
        while j < len(base) and base[j]['s'].isdigit():
            j += 1
        order += base[i:j][::-1] if j > i else [base[i]]
        i = max(j, i + 1)
    out, prev = [], None
    for g in order:
        if prev and not prev['s'].isspace() and not g['s'].isspace() and prev['x0'] - g['x1'] > 1.5:
            out.append((' ', False))
        m = ''.join(sorted(dict.fromkeys(marks.get(id(g), '')), key=lambda c: c != '\u0651'))
        out.append((g['s'] + m, g['red'] and not g['s'].isspace(), g['quran']))
        prev = g
    return [(x[0], x[1], x[2] if len(x) > 2 else False) for x in out]


def book_lines(page):
    gs = [g for g in glyphs(page) if g['y'] < FOOT]
    side = lambda g: 'R' if g['x0'] + g['x1'] > 2 * MIDDLE else 'L'
    quran = Counter(side(g) for g in gs if g['quran'] and not g['s'].isspace())
    words = Counter(side(g) for g in gs if not g['quran'] and g['s'][0].isalpha())
    box = max('RL', key=lambda s: quran[s]) if max(quran.values(), default=0) > 150 else min('RL', key=lambda s: words[s])
    # the bottom of the box: the last line set wholly in the mushaf's font
    bottom, other = 0, [g['y'] for g in gs if side(g) == box and not g['quran'] and g['s'][0].isalpha()]
    for y in sorted(g['y'] for g in gs if side(g) == box and g['quran'] and not g['s'].isspace() and not g['mark']):
        if bottom and (y - bottom > 110 or sum(abs(o - y) < 5 for o in other) > 2 and y > 90):
            break
        bottom = y
    bottom += 6
    if max(quran.values(), default=0) <= 150:
        bottom = 700  # the opening page: its box is a picture
    out = []
    for col in 'RL':  # the text runs down the right column, then the left, whichever of them the box is on
        row = []
        for g in sorted((g for g in gs if side(g) == col and (col != box or g['y'] > bottom)), key=lambda g: g['y']):
            if row and g['y'] - row[0]['y'] > 5:
                out.append((col, row))
                row = []
            row.append(g)
        if row:
            out.append((col, row))
    res = []
    for col, row in out:
        ink = [g for g in row if not g['s'].isspace()]
        if ink:
            res.append({'col': col, 'left': min(g['x0'] for g in ink), 't': read_line(row)})
    return res


pages = json.load(open(DATA / 'pages.json'))
verses = {(v['s'], v['a']): v for v in json.load(open(DATA / 'verses.json'))}
names = {norm(s['name']) for s in json.load(open(DATA / 'surahs.json'))}
vskel = {k: [skel(w) for w in v['u']] + [skel(w) for w in v['i'] or []] for k, v in verses.items()}
on_page = [list(dict.fromkeys((w['s'], w['a']) for l in p['lines'] for w in l.get('words') or [])) for p in pages]


def overlap(words, k):
    ws = [w for w in words if len(w) > 1] or words
    if not ws:
        return 0
    hit = 0
    for w in ws:
        hit += max((1 if w == v else .8 if len(w) > 2 and (w in v or (len(v) > 2 and v in w)) else 0 for v in vskel[k]), default=0)
    return hit / len(ws)


quote_misses, quotes = [], []
# the book's own words, which it set in the mushaf's font here and there
GARBLED = {'ورض الل عنهن': 'ورضي الله عنهن', 'لليييللقققووننكك': 'ليزلقونك', 'لليللققووننكك': 'ليزلقونك'}
OWN = re.compile(r'\b(قرا|القراءه|حمزه|رضي الله عنه)')


def bare(words):
    s = ' '.join(words).replace('\u0640\u0670', 'ا').replace('ى\u0670', 'ى').replace('و\u0670', 'ا').replace('\u0670', 'ا').replace('ٱ', 'ا')
    return re.sub(r'\s+', ' ', re.sub(r'[\u064B-\u065F\u06D6-\u06ED\u0640]', '', s)).strip()



def quran_quote(run, near):
    """A quotation set in the mushaf's font, whose letters the PDF names wrongly in places: its verse's own words
    instead. Without vowels: the quotation may be of another reading than the one our text is in."""
    ws = skels(run)
    if not ws:
        return ''
    if OWN.search(norm(run)):
        return bare([run]).replace('حزة', 'حمزة')
    for wrong, right in GARBLED.items():
        if norm(run) == norm(wrong):
            return right
    best = (0, '')
    for k in near:
        u = verses[k]['u']
        sk = [skel(w) for w in u]
        for i in range(len(u)):
            for n in range(max(1, len(ws) - 1), len(ws) + 2):
                if i + n > len(u):
                    break
                a, b = ''.join(ws), ''.join(sk[i:i + n])
                if a and b:
                    r = SequenceMatcher(None, a, b, autojunk=False).ratio()
                    if r > best[0]:
                        best = (r, bare(u[i:i + n]))
    quotes.append({'read': run.strip(), 'as': best[1] if best[0] >= .72 else '', 'near': '%d:%d' % near[0], 'fit': round(best[0], 2)})
    if best[0] >= .72:
        return best[1]
    quote_misses.append(run)
    return ''


START = re.compile(r'^[\s\-–.)(]*(\d{1,3})(?!\d)')
RULE = re.compile(r'^[\s\-–_ـ.]*[-–_]{6,}[\s\-–_.]*')
notes, unplaced, carried, last = [], [], [], ''

doc = pymupdf.open(sys.argv[1])
for n in range(FIRST, LAST + 1):
    pg = n - OFFSET
    here = on_page[pg - 1]
    near = [k for p in (pg - 2, pg - 1, pg) if 0 <= p < 604 for k in on_page[p]]
    cur, fresh = None, True
    done = here[0]
    lines = book_lines(doc[n - 1])
    edge = {}
    for l in lines:
        edge[l['col']] = min(edge.get(l['col'], 999), l['left'])
    text_of = lambda l: ''.join(s for s, *_ in l['t'])
    for i, l in enumerate(lines):
        t = text_of(l)
        m = RULE.match(t)
        if m:
            fresh, cur = True, None
            cut, seen = m.end(), 0
            rest = []
            for piece in l['t']:
                if seen >= cut:
                    rest.append(piece)
                seen += len(piece[0])
            l = {**l, 't': rest}
            t = text_of(l)
            if not t.strip():
                continue
        plain = norm(t)
        if all(q or s.isspace() for s, _, q in l['t']) and (cur is None or not plain):
            continue  # the basmala over a surah's first page
        if re.match(r'(يتبع|تابع)( (في|لل|لما)|$)', plain):
            continue  # «continued»
        if re.sub('^سوره ?', '', plain) in names and 'سور' in plain or plain == 'بسم الله الرحمن الرحيم':
            fresh, cur = True, None
            continue
        m = START.match(t)
        a = int(m.group(1)) if m else 0
        after = t[m.end():] if m else ''
        red = ''.join(s if r else ' ' for s, r, _ in l['t'])
        nxt = lines[i + 1] if i + 1 < len(lines) else None
        red2 = red + ' ' + (''.join(s if r else ' ' for s, r, _ in nxt['t']) if nxt else '')
        cands = [k for k in here if k[1] == a] or [k for k in near if k[1] == a]
        opens = bool(cands) and (fresh or (norm(red2) and (a > 4 or re.match(r'\s*[-–]?\s*\(', after)) and re.match(r'\s*[-–(.:]', after))
                                or a > 4 and re.match(r'\s*[-–.]*\s*[()]', after))
        # a number that is not on the page (98 for 89): the red word alone says which verse, if it stands in one only
        if not opens and (fresh and norm(red) or a > 9 and re.match(r'\s*[-–.]+\s*[()]', after)):
            words = skels(red2) or skels(' '.join(re.findall(r'[()]([^()]+)[()]', t)[:1]))
            found = [x for x in here if words and overlap(words, x) >= .99]
            if len(found) == 1:
                opens, cands = True, found
                if not m:
                    m = re.match('', t)
            elif a > 9:
                cur = None
        if opens:
            if not norm(red2):
                red2 = ' '.join(re.findall(r'[()]([^()]+)[()]', t)[:1])
            words = skels(red2)
            k = max(cands, key=lambda k: (round(overlap(words, k), 1), k >= done, -abs(k[0] - done[0])))
            # the number is wrong in a few places: the red word then stands in another verse of the page
            if words and overlap(words, k) < .5:
                other = max(here, key=lambda k: overlap(words, k))
                if overlap(words, other) >= .99 and sum(overlap(words, x) >= .99 for x in here) == 1:
                    k = other
            cur = {'k': k, 'page': pg, 'lines': [], 'red': red2, 'sure': overlap(words, k) if words else 0}
            notes.append(cur)
            done, cut, seen, rest = k, m.end(), 0, []
            for piece in l['t']:
                if seen >= cut:
                    rest.append(piece)
                seen += len(piece[0])
            l = {**l, 't': rest}
        elif cur is None and i == 0 and notes and notes[-1]['page'] == pg - 1 and not norm(red):
            carried.append({'page': pg, 'to': '%d:%d' % notes[-1]['k'], 'end': last.strip(), 'text': t.strip()})
            cur = notes[-1]  # the last page's note goes on here
        elif cur is None:
            if norm(t):
                unplaced.append({'page': pg, 'text': t.strip()})
            continue
        fresh = False
        last = t
        cur['lines'].append({**l, 'short': l['left'] - edge[l['col']] > 45, 'near': here + near})

SUB = re.compile(r'^[\s.\-–:]*([1-9])\s*(?:[.\-–]+[\s.\-–]*|(?=و?قر[أا]))')
HEAD = re.compile(r'^\s*(ال[إا]عراب|و?بالجمع|القراءات|من قر[أا]|ومن قر[أا]|و?قر[أا] |الباقون|والباقون|أفادت|وأفادت|وأما قراءة)')
AR = str.maketrans('0123456789', '٠١٢٣٤٥٦٧٨٩')


READER = r'(?:نافع|كثير|عمرو|عامر|عاصم|حمزة|حزة|جعفر|يعقوب|خلف|شعبة|حفص|ورش|قالون|ذكوان|هشام|البصريان|رويس|روح)'
known = Counter()  # the words of the mushaf and of the book, to tell a word that a gap was left in


def whole(s):
    """«خو ف» → «خوف»: a letter standing alone is no word, but for the waw; joined to the one beside it, it is one."""
    ws = s.split(' ')
    i = 0
    while i < len(ws):
        w = ws[i]
        if len(norm(w)) == 1 and norm(w) != 'و' and re.fullmatch(r'[\u0621-\u065F]+', w):
            if i and w[0] not in 'أإآ' and re.search(r'[\u0621-\u065F]$', ws[i - 1]) and known[norm(ws[i - 1] + w)]:
                ws[i - 1:i + 1] = [ws[i - 1] + w]
                continue
            if i + 1 < len(ws) and re.match(r'[\u0621-\u065F]', ws[i + 1]) and known[norm(w + ws[i + 1])]:
                ws[i:i + 2] = [w + ws[i + 1]]
                continue
        i += 1
    s = ' '.join(ws)
    # the reader علي, written with an alif maqsura, reads as «على»
    return re.sub(rf'({READER}،? و)على(?=\s*(?:[:،.]| و| ب))', r'\1علي', s)


def to_html(note):
    paras = []
    brk = True
    for l in note['lines']:
        parts, i, t = [], 0, l['t']
        while i < len(t):
            j = i
            while j < len(t) and (t[j][2] == t[i][2] or (t[i][2] and t[j][0].isspace())):
                j += 1
            run = ''.join(x[0] for x in t[i:j])
            if t[i][2] and run.strip():
                run = ' ' + quran_quote(run, l['near']) + ' '
            parts.append(run)
            i = j
        s = re.sub(r'\s+', ' ', ''.join(parts)).strip()
        if not s:
            continue
        m = SUB.match(s)
        if m:
            s, brk = f'{m.group(1)}. {s[m.end():]}', True
        if brk or HEAD.match(s) and l['t'] and paras and paras[-1].rstrip().endswith(('.', ':')):
            paras.append(s)
        else:
            paras[-1] += ' ' + s
        brk = l['short']
    out = []
    for p in paras:
        # brackets by turns: the book's own are typed either way round
        deep, q = 0, ''
        for c in p:
            if c in '()':
                c = ')' if deep else '('
                deep ^= 1
            q += c
        if deep:  # one is missing: leave the last as it is, closed at the end of its word
            at = q.rfind('(')
            q = q[:at] + q[at + 1:]
        q = re.sub(r'\(\s+', '(', q)
        q = re.sub(r'\s+\)', ')', q)
        q = re.sub(r'\(\s*\)', '', q)
        q = re.sub(r'(?<=[^\s(\[«﴿])\(', ' (', q)
        q = re.sub(r'\)(?=[\w])', ') ', q)
        q = q.replace(',', '،').replace(';', '؛').replace('?', '؟')
        q = re.sub(r'\s+([،؛:.؟])', r'\1', q)
        q = re.sub(r'([،؛:؟])(?=[^\s\d)])', r'\1 ', q)
        q = re.sub(r'\.(?=[\u0621-\u064A])', '. ', q)
        q = re.sub(r'\.\s*\.(?!\.)', '.', q) if '...' not in q else q
        q = re.sub(r'^[\s\-–:.،]+', '', q)
        q = re.sub(r'^(?:\d{2,3}[\s\-–.]+)+(?=\D|\d\D)', '', q)  # the other verses a note is for
        q = re.sub(r'(?<=[\u0621-\u064A]) ة(?![\u0621-\u064A])', 'ة', q)
        q = re.sub(r'^\(\s*[-–]\s*\)\s*', '', q)
        q = re.sub(r'\.(?=\d\. )', '. ', q)
        q = whole(re.sub(r'\s+', ' ', q).strip()).translate(AR)
        if not re.search(r'[\u0621-\u064A]', q):
            continue
        q = html.escape(q, quote=False)
        q = re.sub(r'\(([^()]{1,70})\)', r'<span class="tafsir-q">(\1)</span>', q)
        out.append(f'<p>{q}</p>')
    # numbered points: the first lost its number to the verse's, and a number alone is what is left of one
    if out:
        two = any('٢. ' in p for p in out) and not any('١. ' in p for p in out)
        head = re.sub(r'^<p>(?!١\. )(?:[٠-٩]\s*){1,3}[.\-–]+[\s.\-–]*', '<p>', out[0])
        out[0] = '<p>١. ' + head[3:] if two else head
    return ''.join(out)


for v in verses.values():
    known.update(norm(w) for w in v['u'] + (v['i'] or []))
for note in notes:
    known.update(w for l in note['lines'] for w in norm(''.join(x[0] for x in l['t'])).split() if len(w) > 1)

path = DATA / 'qiraat.json'
data = json.load(open(path))
for e in data['v'].values():
    e.pop('e', None), e.pop('em', None)
data['v'] = {k: e for k, e in data['v'].items() if e['w'] or e.get('t') or e.get('n')}  # those this script made
# printed under a verse where all ten read alike: the verse the note speaks of
MEANT = {'7:66': '7:75', '8:28': '8:19', '27:91': '27:93', '30:46': '30:48', '78:28': '78:35', '86:16': '87:16'}
easy, at, weak, noword = [], {}, [], []
for note in notes:
    h = to_html(note)
    if len(re.sub('<[^>]+>', '', h)) < 15:
        continue
    s, a = note['k']
    key = MEANT.get(f'{s}:{a}', f'{s}:{a}')
    if h not in at:
        at[h] = len(easy)
        easy.append(h)
    e = data['v'].get(key)
    if not e or not e['w']:
        noword.append({'at': key, 'page': note['page'], 'text': re.sub('<[^>]+>', '', h)[:120]})
        e = data['v'].setdefault(key, {'w': []})  # shown from the verse's own menu
    if at[h] in e.get('e', []):
        continue
    first = re.search(r'tafsir-q">\(([^)]+)\)', h)
    # what the note is about: the word in red, or where the PDF has that garbled, the first word it quotes
    about = []
    for named in (note['red'], first.group(1) if first else ''):
        said = all_bones(named)
        fits = {}
        for i, w in enumerate(e['w']):
            forms = set(all_bones(w[2])) | {x for f in w[3] for m in re.findall(r'\(([^)]+)\)', f[0]) for x in all_bones(m)}
            hit = [r for r in said if any(r == f or (min(len(r), len(f)) > 2 and (r in f or f in r)) for f in forms)]
            if not hit and any(len(r) > 2 and len(f) > 2 and SequenceMatcher(None, r, f).ratio() >= .75 for r in said for f in forms):
                hit = ['~~~']  # a slip of the typing: «تهحرون»
            if hit:
                fits[i] = hit
        # «لا» and «أن» are in many words: they count only where nothing longer was found, and then the most of them
        long = [i for i, hit in fits.items() if any(len(r) > 2 for r in hit)]
        most = max(map(len, fits.values()), default=0)
        about = long or [i for i, hit in fits.items() if len(hit) == most]
        # the verse's only word, written another way: «ياابت» for «يا أبت»
        if not about and len(e['w']) == 1 and said and SequenceMatcher(None, ''.join(said), ''.join(all_bones(e['w'][0][2]))).ratio() >= .5:
            about = [0]
        if about:
            break
    if key == '9:111':  # its red words are drawn twice over
        about = [i for i, w in enumerate(e['w']) if 'قتل' in norm(w[2])]
    e.setdefault('e', []).append(at[h])
    e.setdefault('em', []).append(about)
    if note['sure'] < .5:
        weak.append({'at': key, 'page': note['page'], 'red': re.sub(r'\s+', ' ', note['red']).strip(), 'text': re.sub('<[^>]+>', '', h)[:120]})

data['easyBook'] = BOOK
data['easy'] = easy
path.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')), 'utf8')
(ROOT / 'scripts/tawjih-easy-review.json').write_text(json.dumps(
    {'note': 'Notes whose red word was not found in their verse, notes on verses with no differing word, and lines under no verse.',
     'weak': weak, 'noWord': noword, 'unplaced': unplaced, 'mushafFont': quotes, 'carriedOver': carried}, ensure_ascii=False, indent=1), 'utf8')

# The pages after the mushaf's: the ten readers, what they are called together, and who they were → the first of the
# chapters of usul.json (written by build-qiraat.mjs too). The table is a drawing of cells: copied by hand.
READERS = [  # reader, his sign, city; his two: name, sign, joined madd, separate madd; imala, taqlil; plural mim and ha; «وهو»
    ('نافع', 'أ', 'مدني', ('قالون', 'ب', '4', '2 أو 4'), ('ورش', 'ج', '6', '6'), 1, 1, 'قالون: صلة أو بدونها. ورش: صلة قبل الهمزة', 'قالون: وهْو. ورش: وهُو'),
    ('ابن كثير', 'د', 'مكي', ('البزي', 'هـ', '4', '2'), ('قنبل', '', '4', '2'), 0, 0, 'صلة', 'وهُو'),
    ('أبو عمرو', 'ح', 'بصري', ('الدوري', 'ط', '4', '2 أو 4'), ('السوسي', 'ي', '4', '2'), 1, 1, 'كسر الميم', 'وهْو'),
    ('ابن عامر', 'ك', 'شامي', ('هشام', 'ل', '4', '4'), ('ابن ذكوان', 'م', '4', '4'), 1, 0, '', 'وهُو'),
    ('عاصم', 'ن', 'كوفي', ('شعبة', 'ص', '4', '4'), ('حفص', 'ع', '4', '4'), 1, 0, '', 'وهُو'),
    ('حمزة', 'ف', 'كوفي', ('خلف', 'ض', '6', '6'), ('خلاد', 'ق', '6', '6'), 1, 1, 'ضم الهاء وصلًا', 'وهُو'),
    ('الكسائي', 'ز', 'كوفي', ('أبو الحارث', 'س', '4', '4'), ('الدوري', 'ت', '4', '4'), 1, 0, 'ضم الهاء وصلًا', 'وهْو'),
    ('أبو جعفر', 'أ8', 'مدني', ('ابن وردان', 'ب8', '4', '2'), ('ابن جماز', 'ج8', '4', '2'), 0, 0, 'صلة', 'وهْو'),
    ('يعقوب', 'ح9', 'حضرمي', ('رويس', 'ط9', '4', '2'), ('روح', 'ي9', '4', '2'), 1, 0, 'ضم الهاء وصلًا', 'وهُو'),
    ('خلف العاشر', 'ف10', 'كوفي', ('إدريس', 'ض10', '4', '4'), ('إسحاق', 'ق10', '4', '4'), 1, 0, 'ضم الهاء وصلًا', 'وهُو'),
]
sign = lambda n, r: f'{n} ({r})' if r else n
rows = ''.join('<tr>' + ''.join(f'<td>{c or "–"}</td>' for c in (
    f'<strong>{sign(n, r)}</strong><br />{city}', f'{sign(*a[:2])}<br />{sign(*b[:2])}', f'{a[2]}<br />{b[2]}', f'{a[3]}<br />{b[3]}',
    'نعم' if im else '', 'نعم' if tq else '', mim, he)) + '</tr>' for n, r, city, a, b, im, tq, mim, he in READERS)
heads = ''.join(f'<th>{h}</th>' for h in ('القارئ', 'الراويان', 'المتصل', 'المنفصل', 'الإمالة', 'التقليل', 'ميم الجمع وهاؤه', 'هاء الضمير'))
sections = [
    {'title': 'القراء ورواتهم ورموزهم وما لهم في المد والإمالة', 'html': (f'<div class="readers"><table><thead><tr>{heads}</tr></thead><tbody>{rows}</tbody></table></div>'
        '<p>١. التقاء الساكنين بالضم: قالون وورش وابن عامر وأبو جعفر ورويس والكسائي وخلف العاشر والسوسي (قل ادعوا، أو ادعوا) فقط إذا كان الابتداء بالساكن الثاني (بالضم). الباقون (بالكسر).</p>'
        '<p>٢. إشمام الصاد صوت الزاي: (حمزة، الكسائي، رويس، خلف العاشر) الصاد الساكنة وبعدها (دال): (أصدق، يصدقون، يصدر، فاصدع، تصدية). وأضاف حمزة (الصراط الموضع الأول، خلف حيث ورد في القرآن، المصيطرون، بمصيطر (بخلف خلاد)).</p>'
        '<p>٣. إشمام الكسر بالضم: (حيل، قيل، غيض، جيء، سيق، سيئت) نافع وأبو جعفر (هشام، الكسائي، رويس).</p>').translate(AR)},
    {'title': 'ألقاب القراء', 'html': ''.join(f'<p><strong>{a}:</strong> {b}.</p>' for a, b in (
        ('الكوفيون', 'عاصم وحمزة والكسائي وخلف'), ('المدنيان', 'نافع وأبو جعفر'), ('المدني', 'الإمام نافع'), ('البصريان', 'أبو عمرو ويعقوب'),
        ('الحرميان', 'نافع وابن كثير'), ('الأخوان', 'حمزة والكسائي'), ('المكي', 'ابن كثير')))},
]
for n in range(609, 613):
    rows = []
    for g in sorted((g for g in glyphs(doc[n]) if g['y'] < FOOT), key=lambda g: g['y']):
        if rows and g['y'] - rows[-1][0]['y'] <= 6:
            rows[-1].append(g)
        else:
            rows.append([g])
    for row in rows:
        t = re.sub(r'\s+', ' ', ''.join(x[0] for x in read_line(row))).strip().replace(',', '،')
        m = re.match(r'(\d+)[\s\-]*(.+?)\s*:$', t)
        if m and any(g['red'] for g in row):
            sections.append({'title': m.group(2).replace('ی', 'ي'), 'html': []})
        elif len(sections) > 2 and t:
            sections[-1]['html'].append(t)
for sec in sections[2:]:
    out = ['']
    for t in sec['html']:
        head = re.match(r'[أب] (.{2,20}):$', t)
        if head:
            out += [f'<strong>{head.group(1)}:</strong>', '']
        elif t.startswith('وأشهر الرواة عنه'):
            out += ['وأشهر الرواة عنه:', '']
        else:
            out[-1] = f'{out[-1]} {t}'.strip()
    s = ''.join(f'<p>{p}</p>' for p in out if p).replace('ی', 'ي').replace('</strong></p><p>', '</strong> ')
    s = re.sub(r'\s+([،.])', r'\1', re.sub(r'(?<=\d) (?=\d)', '', s))
    s = re.sub(r'([،.])(?=[\u0621-\u064A])', r'\1 ', s).replace('القراءالسبعة', 'القراء السبعة').replace('\u0651\u0651', '\u0651')
    s = re.sub(r'(?<=[^\d ])(\d)', r' \1', s)
    s = re.sub(r'(\d) ?ه(?=عرض)', r'\1 ه ', s)
    sec['html'] = re.sub(r'(\d) ?ه(?![\u0621-\u064A])', r'\1 هـ', s).replace('317 هـ', '173 هـ').translate(AR)  # ١٧ ٣ is typed apart
usul = json.load(open(DATA / 'usul.json'))
usul['chapters'] = [{'id': 'qurra', 'title': 'القراء العشرة ورواتهم', 'summary': 'أسماؤهم ورموزهم وألقابهم، وما لهم في المد والإمالة وميم الجمع، وترجمة كل قارئ وراوييه.',
                     'book': BOOK, 'sections': sections}] + [c for c in usul['chapters'] if c['id'] != 'qurra']
(DATA / 'usul.json').write_text(json.dumps(usul, ensure_ascii=False, separators=(',', ':')), 'utf8')
w = [e for e in data['v'].values() if e['w']]
print(f'{len(notes)} notes, {len(easy)} texts, {sum("e" in e for e in w)}/{len(w)} verses; weak {len(weak)}, no word {len(noword)}, '
      f'unplaced lines {len(unplaced)}, unread quotes {len(quote_misses)}; naming a word {sum(bool(m) for e in w for m in e.get("em", []))}')
