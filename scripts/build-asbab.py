"""Build backend/app/data/asbab.json (أسباب النزول) from Quranpedia's dumps.

Sources (free to use inside apps): https://quranpedia.net/dumps/asbab-book-2919.json.gz (الواحدي) and
asbab-book-460.json.gz (المحرر في أسباب نزول القرآن - المزيني). Usage:
  python3 scripts/build-asbab.py asbab-book-2919.json asbab-book-460.json
Output: {books: [name], texts: [html], v: {"s:a": [[book, textIndex], ...]}} — a passage shared by a
range of verses is stored once.
What is not a reason of revelation is left out: المحرر's preface and studies, which its file puts under 114:1, its
conclusion after 112:1, the heading of the next surah at the end of a surah's last verse, and its rows of stars.
"""
import json, os, re, sys

root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
books, texts, index, v = [], [], {}, {}

def clean(html):
    html = html.replace('\r', '').replace('\n', '')
    html = re.sub(r'<span class="book-ayah[^"]*">', '<span class="tafsir-q">', html)
    html = re.sub(r'<(?!/?(?:br|strong|b|span|p)\b)[^>]*>', '', html)  # keep only simple tags
    html = re.sub(r'<span(?! class="tafsir-q")[^>]*>', '<span>', html)
    html = re.sub(r'(<br\s*/?>\s*){3,}', '<br /><br />', html)
    html = '<br />'.join(x for x in re.split(r'<br\s*/?>', html) if not re.fullmatch(r'\s*(\*\s*){3,}', x))  # a row of stars
    return re.sub(r'\s*(\*\s*){3,}$', '', html).strip()

def plain(html):
    t = re.sub(r'<[^>]+>', ' ', html)
    return re.sub(r'\s+', ' ', re.sub('[\u064b-\u065f\u0670\u0640]', '', t)).strip()

def tidy(texts):
    """One verse's passages of one book, in the book's order, without the parts of the book that explain no verse."""
    out, outside = [], False
    for html in texts:
        t = plain(html)
        if re.match('بسم الله الرحمن الرحيم مقدمة|الخاتمة ', t):
            outside = True  # to the end of the verse's passages, or the heading of the first surah
        heading = re.fullmatch(r'سورة [^ ]+( [^ ]+)?|الجزء [^ ]+', t)  # of a surah, or of the book's second volume
        if heading:
            outside = False
        elif not outside:
            out.append(html)
    return out

for path in sys.argv[1:]:
    d = json.load(open(path, encoding='utf-8'))
    b = len(books)
    books.append(d['book'].get('short_name') or d['book']['name'])
    for x in d['ayahs']:
        for t in tidy([t for t in (clean(c.get('text') or '') for c in x['content']) if t]):
            if t not in index:
                index[t] = len(texts)
                texts.append(t)
            rows = v.setdefault(f"{x['surah']}:{x['ayah']}", [])
            if [b, index[t]] not in rows:
                rows.append([b, index[t]])

json.dump({'books': books, 'source': 'quranpedia.net', 'texts': texts, 'v': v},
          open(os.path.join(root, 'backend/app/data/asbab.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print(len(books), 'books', len(texts), 'passages', len(v), 'verses')
