"""Build backend/app/data/asbab.json (أسباب النزول) from Quranpedia's dumps.

Sources (free to use inside apps): https://quranpedia.net/dumps/asbab-book-2919.json.gz (الواحدي) and
asbab-book-460.json.gz (المحرر في أسباب نزول القرآن - المزيني). Usage:
  python3 scripts/build-asbab.py asbab-book-2919.json asbab-book-460.json
Output: {books: [name], texts: [html], v: {"s:a": [[book, textIndex], ...]}} — a passage shared by a
range of verses is stored once.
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
    return html.strip()

for path in sys.argv[1:]:
    d = json.load(open(path, encoding='utf-8'))
    b = len(books)
    books.append(d['book'].get('short_name') or d['book']['name'])
    for x in d['ayahs']:
        for c in x['content']:
            t = clean(c.get('text') or '')
            if not t:
                continue
            if t not in index:
                index[t] = len(texts)
                texts.append(t)
            rows = v.setdefault(f"{x['surah']}:{x['ayah']}", [])
            if [b, index[t]] not in rows:
                rows.append([b, index[t]])

json.dump({'books': books, 'source': 'quranpedia.net', 'texts': texts, 'v': v},
          open(os.path.join(root, 'backend/app/data/asbab.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print(len(books), 'books', len(texts), 'passages', len(v), 'verses')
