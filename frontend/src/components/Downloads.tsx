import { useCallback, useEffect, useMemo, useState } from 'react'
import type { Division, Surah } from '../api'
import { toArabicDigits } from '../api'
import type { AudioJob, Usage, V } from '../offline'
import {
  CAN_DOWNLOAD, ISMAIL, WBW, WORD_FILE_BYTES, WORD_FOLDERS, audioBridge, basmalaFile, formatBytes, mainFolder, reciterBase, reciterFolders, recitedBytes, verseFiles,
  versesBetween, wordBase, wordCounts, wordFiles,
} from '../offline'
import { RECITERS } from '../player'
import { saveTimings } from '../timings'
import OfflineDownload from './OfflineDownload'
import TopNav from './TopNav'
import { CheckIcon, CloseIcon } from './Icons'
import Failed from './Failed'
import { askConfirm } from './ConfirmDialog'

// The Android app's downloads: mushaf fonts and tafsirs, the word-by-word voice, and any reciter, for a
// surah, hizb, juz or the whole Quran. Everything downloaded plays and shows without internet.

type Kind = 'surah' | 'hizb' | 'juz' | 'all'
const KINDS: [Kind, string][] = [['surah', 'سورة'], ['hizb', 'حزب'], ['juz', 'جزء'], ['all', 'القرآن كله']]
const ar = (s: string | number) => toArabicDigits(s)
const size = (b: number) => ar(formatBytes(b))
const NONE = new Set<string>()
const folderOf = (j: AudioJob) => j.key.split('|')[0]
const active = (j: AudioJob) => j.state === 'running' || j.state === 'queued'
// the recordings a few of the words are cut from go with the words, and a reciter's other copy with the reciter: they have
// no line of their own unless they fail
const aside = (folder: string) => mainFolder(folder) !== folder

export default function Downloads({ surahs, juz, hizb, theme, onToggleTheme }: {
  surahs: Surah[]; juz: Division[]; hizb: Division[]; theme: 'dark' | 'light'; onToggleTheme: () => void
}) {
  const [jobs, setJobs] = useState<AudioJob[]>([])
  const [usage, setUsage] = useState<Usage | null>(null)
  const [have, setHave] = useState<Record<string, Set<string>>>({})
  const [words, setWords] = useState<number[][] | null>(null)
  const [wordsErr, setWordsErr] = useState(false)

  const loadWords = useCallback(() => { setWordsErr(false); wordCounts().then(setWords).catch(() => setWordsErr(true)) }, [])
  useEffect(loadWords, [loadWords])

  const refresh = useCallback((...folders: string[]) => {
    const b = audioBridge
    if (!b) return
    setUsage(JSON.parse(b.usage()))
    setHave(h => ({ ...h, ...Object.fromEntries(folders.map(f => [f, new Set<string>(JSON.parse(b.have(f)))])) }))
  }, [])
  const haveOf = (folder: string) => have[folder] ?? NONE
  const haveWords = useMemo(() => new Set(WORD_FOLDERS.flatMap(f => [...(have[f] ?? NONE)].map(n => (f === WBW ? n : `${f}/${n}`)))), [have])
  const refreshWords = useCallback(() => refresh(...WORD_FOLDERS), [refresh])

  useEffect(refreshWords, [refreshWords])
  // follow the queue; when a download ends, re-read what is on the phone
  useEffect(() => {
    const b = audioBridge
    if (!b) return
    let prev: AudioJob[] = [], last = ''
    const tick = () => {
      const raw = b.jobs()
      if (raw === last) return
      last = raw
      const j: AudioJob[] = JSON.parse(raw)
      setJobs(j)
      // a small one can begin and end between two looks: any that has ended since the last, seen running or not
      const seen = new Set(prev.map(p => JSON.stringify(p)))
      const ended = [...prev.filter(p => active(p) && !j.some(x => x.key === p.key)), ...j.filter(x => !active(x) && !seen.has(JSON.stringify(x)))]
      if (ended.length) refresh(...new Set(ended.map(folderOf)))
      prev = j
    }
    tick()
    const t = setInterval(tick, 800)
    return () => clearInterval(t)
  }, [refresh])

  const counts = useMemo(() => surahs.map(s => s.versesCount), [surahs])
  const wbwFiles = useCallback((vs: V[]) => (words ? wordFiles(vs, words) : []), [words])
  const wbwBytes = useCallback((vs: V[]) => wbwFiles(vs).length * WORD_FILE_BYTES, [wbwFiles])
  const reciterName = (f: string) => (f === WBW ? 'نطق الكلمات' : RECITERS.find(r => r.id === f)?.name ?? f)
  const sums: Record<string, [number, number]> = {}
  for (const [f, [n, b]] of Object.entries(usage?.folders ?? {})) { const s = sums[mainFolder(f)] ??= [0, 0]; s[0] += n; s[1] += b }
  const folders = Object.entries(sums).filter(([, [n]]) => n > 0)
  const removeAll = (f: string) => { const all = f === WBW ? WORD_FOLDERS : reciterFolders(f); all.forEach(x => audioBridge!.remove(x, '[]')); refresh(...all) }
  const shown = jobs.filter(j => !aside(folderOf(j)) || j.state === 'error')

  if (!CAN_DOWNLOAD)
    return (
      <Shell theme={theme} onToggleTheme={onToggleTheme}>
        <p className="rounded-2xl border border-line p-5 text-sm text-muted">التنزيل للعمل دون اتصال بالإنترنت متاح في تطبيق أندرويد فقط.</p>
      </Shell>
    )

  return (
    <Shell theme={theme} onToggleTheme={onToggleTheme}>
      {usage && <p className="-mt-4 mb-5 text-xs text-muted">المساحة المتاحة على الجهاز: {size(usage.free)}</p>}

      {shown.length > 0 && (
        <Card title="قيد التنزيل الآن">
          <div className="space-y-3">
            {shown.map(j => <JobRow key={j.key} j={j} />)}
          </div>
        </Card>
      )}

      <Card title="المصاحف والتفاسير" note="خطوط المصاحف المطبوعة الثلاثة وجميع التفاسير. المصحف بالخط الأميري وتفسير الميسّر وأدوات البحث تعمل دون اتصال منذ البداية.">
        <OfflineDownload bare />
      </Card>

      <Card title="نطق الكلمات" note="الصوت الذي يُسمع عند النقر على أي كلمة في المصحف. لكل كلمة ملف مستقل، لذا فحجم القرآن كاملًا كبير (نحو ٤٫٥ جيجابايت)؛ نزّل ما تقرؤه فقط.">
        {words ? <ScopeDownload folder={WBW} base={wordBase} label="نطق الكلمات" surahs={surahs} juz={juz} hizb={hizb} counts={counts}
          files={wbwFiles} estimate={wbwBytes}
          have={haveWords} jobs={jobs} refresh={refreshWords} />
          : wordsErr ? <Failed text="تعذّر تحميل قائمة الكلمات." retry={loadWords} className="py-2" /> : <p className="text-xs text-muted">يرجى الانتظار…</p>}
      </Card>

      <Card title="التلاوة" note="آيةً بآية بصوت القارئ الذي تختاره لمشغّل الاستماع، مع إمكانية التنزيل لأكثر من قارئ.">
        {words && <ReciterDownload surahs={surahs} juz={juz} hizb={hizb} counts={counts} words={words} haveOf={haveOf} jobs={jobs} refresh={refresh} />}
      </Card>

      {folders.length > 0 && (
        <Card title="الملفات المنزّلة على الجهاز">
          <ul className="divide-y divide-line/60">
            {folders.map(([f, [n, b]]) => (
              <li key={f} className="flex items-center gap-3 py-2">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm">{reciterName(f)}</span>
                  <span className="block text-[11px] text-muted">{ar(n)} ملف · {size(b)}</span>
                </span>
                <button onClick={async () => { if (await askConfirm('تنبيه: سيتم الحذف', `ستُحذف جميع ملفات «${reciterName(f)}» من الجهاز. لا يمكن التراجع عن ذلك. إذا كنت متأكدًا فاضغط «احذف».`)) removeAll(f) }}
                  className="rounded-full border border-line px-3 py-1 text-xs text-muted hover:border-red-400/60 hover:text-red-400">حذف الكل</button>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </Shell>
  )
}

function Shell({ theme, onToggleTheme, children }: { theme: 'dark' | 'light'; onToggleTheme: () => void; children: React.ReactNode }) {
  return (
    <div className="scroll-thin h-full overflow-y-auto">
      <div className="mx-auto max-w-2xl px-4 pb-[max(4rem,calc(env(safe-area-inset-bottom)+2.5rem))] sm:px-8">
        <TopNav theme={theme} onToggleTheme={onToggleTheme} />
        <header className="mb-6">
          <h1 className="text-2xl font-semibold">التنزيلات</h1>
          <p className="mt-1.5 text-sm text-muted">نزّل ما تحتاجه مرة واحدة أثناء الاتصال بالإنترنت، ليعمل بعد ذلك دون اتصال. يُفضّل استخدام شبكة Wi-Fi، وفي حال التوقّف يُستأنف التنزيل من موضعه. أبقِ التطبيق مفتوحًا حتى يكتمل التنزيل.</p>
        </header>
        {children}
      </div>
    </div>
  )
}

function Card({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <section className="mb-4 rounded-2xl border border-line bg-bg-2/60 p-4">
      <h2 className="text-base font-semibold">{title}</h2>
      {note && <p className="mt-1 text-xs leading-relaxed text-muted">{note}</p>}
      <div className="mt-3">{children}</div>
    </section>
  )
}

function Bar({ pct }: { pct: number }) {
  return (
    <div className="h-2 overflow-hidden rounded-full bg-line/60" dir="ltr">
      <div className="h-full rounded-full bg-accent transition-[width]" style={{ width: `${Math.min(100, pct)}%` }} />
    </div>
  )
}

function JobRow({ j }: { j: AudioJob }) {
  const pct = j.total ? Math.floor((j.done / j.total) * 100) : 0
  const state = j.state === 'queued' ? 'في قائمة الانتظار' : j.state === 'done' ? <span className="inline-flex items-center gap-1 text-accent"><CheckIcon />اكتمل</span> : j.state === 'error' ? (j.error === 'offline' ? 'انقطع الاتصال — اضغط «تنزيل» مجددًا للاستئناف' : 'تعذّر تنزيل بعض الملفات — اضغط «تنزيل» مجددًا') : `${ar(pct)}٪ · ${size(j.bytes)}`
  return (
    <div>
      <div className="mb-1 flex items-center gap-2 text-sm">
        <span className="min-w-0 flex-1 truncate">{j.title}</span>
        {j.state === 'running' || j.state === 'queued'
          ? <button onClick={() => audioBridge!.cancel(j.key)} className="text-xs text-muted hover:text-ink">إيقاف</button>
          : <button onClick={() => audioBridge!.clear(j.key)} className="grid size-6 place-items-center rounded-full text-muted hover:text-ink" aria-label="إخفاء"><CloseIcon /></button>}
      </div>
      <Bar pct={j.state === 'done' ? 100 : pct} />
      <div className={`mt-1 text-[11px] ${j.state === 'error' ? 'text-red-400' : 'text-muted'}`}>{state}</div>
    </div>
  )
}

type ScopeProps = {
  surahs: Surah[]; juz: Division[]; hizb: Division[]; counts: number[]
  jobs: AudioJob[]; refresh: (...folders: string[]) => void
}

function ReciterDownload({ words, ...p }: ScopeProps & { words: number[][]; haveOf: (f: string) => Set<string> }) {
  const [rec, setRec] = useState(() => { try { return JSON.parse(localStorage.getItem('player.reciter') ?? 'null') ?? RECITERS[0].id } catch { return RECITERS[0].id } })
  const r = RECITERS.find(x => x.id === rec) ?? RECITERS[0]
  const { refresh } = p, id = r.id
  useEffect(() => { refresh(...reciterFolders(id)) }, [id, refresh])
  // the word timings of every surah with audio on the phone (the basmala's file comes with any download)
  const have = p.haveOf(r.id)
  useEffect(() => { saveTimings(r.id, [...have].filter(f => f !== basmalaFile(r.id)).map(f => Number(f.slice(0, 3)))) }, [r.id, have])
  const all = new Set(reciterFolders(id).flatMap(f => [...p.haveOf(f)].map(n => (f === id ? n : `${f}/${n}`))))
  const files = useCallback((vs: V[]) => verseFiles(id, vs), [id])
  const wordsIn = (vs: V[]) => vs.reduce((n, v) => n + (words[v.s - 1]?.[v.a - 1] ?? 0), 0)
  return (
    <>
      <label className="mb-3 block">
        <span className="mb-1 block text-xs text-muted">القارئ</span>
        <select value={r.id} onChange={e => setRec(e.target.value)} className="w-full rounded-xl border border-line bg-bg px-3 py-2 text-sm">
          {RECITERS.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}
        </select>
      </label>
      <ScopeDownload key={r.id} folder={r.id} base={reciterBase} label={r.name} files={files} shared={basmalaFile(id)}
        onDownload={vs => saveTimings(r.id, vs.map(v => v.s))}
        estimate={vs => recitedBytes(r.id, id === ISMAIL ? [...new Set(vs.map(v => v.s))].reduce((n, s) => n + (words[s - 1] ?? []).reduce((x, y) => x + y, 0), 0) : wordsIn(vs))} {...p} have={all} refresh={() => refresh(...reciterFolders(id))} />
    </>
  )
}

// pick a surah / hizb / juz / the whole Quran, see how much of it is on the phone, download or delete it.
// A file named "x/file" is in the folder x, not in the card's own.
// shared: a file every part needs. It comes with any of them, is not counted, and goes when nothing else is left
function ScopeDownload({ folder, base, label, files, shared, estimate, have, surahs, juz, hizb, counts, jobs, refresh, onDownload }: ScopeProps & {
  folder: string; base: (folder: string) => string; label: string; files: (vs: V[]) => string[]; shared?: string; estimate: (vs: V[]) => number; have: Set<string>
  onDownload?: (vs: V[]) => void
}) {
  const [kind, setKind] = useState<Kind>('surah')
  const [id, setId] = useState(1)
  const options = kind === 'surah' ? surahs.map(s => [s.id, `${ar(s.id)}. ${s.name}`] as const)
    : kind === 'all' ? [] : (kind === 'juz' ? juz : hizb).map(d => [d.number, `${kind === 'juz' ? 'الجزء' : 'الحزب'} ${ar(d.number)}`] as const)
  const verses = useMemo(() => {
    if (!counts.length) return []
    if (kind === 'all') return versesBetween({ s: 1, a: 1 }, { s: 114, a: counts[113] }, counts)
    if (kind === 'surah') return versesBetween({ s: id, a: 1 }, { s: id, a: counts[id - 1] }, counts)
    const d = (kind === 'juz' ? juz : hizb).find(x => x.number === id)
    return d ? versesBetween(d.first, d.last, counts) : []
  }, [kind, id, counts, juz, hizb])
  const list = useMemo(() => files(verses), [files, verses])
  const present = useMemo(() => list.filter(f => have.has(f)), [list, have])
  const missing = list.length - present.length
  const scopeName = kind === 'all' ? 'القرآن كله' : options.find(o => o[0] === id)?.[1].replace(/^[٠-٩]+\. /, 'سورة ') ?? ''
  const keyIn = (f: string) => `${f}|${kind}|${id}`
  const byFolder = (names: string[]) => {
    const m = new Map<string, string[]>()
    for (const n of names) {
      const i = n.indexOf('/'), f = i < 0 ? folder : n.slice(0, i), of = m.get(f)
      if (of) of.push(n.slice(i + 1))
      else m.set(f, [n.slice(i + 1)])
    }
    return m
  }
  const mine = jobs.filter(j => active(j) && mainFolder(folderOf(j)) === folder && j.key === keyIn(folderOf(j)))
  const job = mine.find(j => folderOf(j) === folder) ?? mine[0]
  const full = list.length > 0 && missing === 0 && (!shared || have.has(shared))
  const pct = list.length ? Math.floor((present.length / list.length) * 100) : 0
  const est = useMemo(() => estimate(verses.filter(v => files([v]).some(f => !have.has(f)))), [estimate, verses, files, have])

  const download = () => {
    onDownload?.(verses)
    // the other folders' few files first, so what is waited for is the card's own
    for (const [f, names] of [...byFolder([...new Set(shared ? [shared, ...list] : list)].filter(x => !have.has(x)))].sort(([a], [b]) => Number(a === folder) - Number(b === folder)))
      audioBridge?.enqueue(JSON.stringify({ key: keyIn(f), title: `${label} — ${scopeName}`, folder: f, base: base(f), files: names }))
  }
  const remove = async () => {
    if (!await askConfirm('تنبيه: سيتم الحذف', `سيُحذف «${label} — ${scopeName}» من الجهاز. لا يمكن التراجع عن ذلك. إذا كنت متأكدًا فاضغط «احذف».`)) return
    const going = new Set(present), left = [...have].some(f => f !== shared && !going.has(f))
    if (shared && left) going.delete(shared)
    else if (shared) going.add(shared)
    for (const [f, names] of byFolder([...going])) audioBridge?.remove(f, JSON.stringify(names))
    refresh(folder)
  }

  return (
    <div>
      <div className="mb-2 grid grid-cols-4 gap-1 rounded-xl border border-line p-1">
        {KINDS.map(([k, name]) => (
          <button key={k} onClick={() => { setKind(k); setId(1) }}
            className={`rounded-lg py-1.5 text-xs transition ${kind === k ? 'bg-accent-soft text-accent' : 'text-muted hover:text-ink'}`}>{name}</button>
        ))}
      </div>
      {kind !== 'all' && (
        <select value={id} onChange={e => setId(Number(e.target.value))} className="mb-3 w-full rounded-xl border border-line bg-bg px-3 py-2 text-sm">
          {options.map(([v, name]) => <option key={v} value={v}>{name}</option>)}
        </select>
      )}
      <div className="mb-1 flex items-center justify-between text-[11px] text-muted">
        <span>{full ? <span className="inline-flex items-center gap-1 text-accent"><CheckIcon />منزّل بالكامل ويعمل دون إنترنت</span> : present.length ? `تم تنزيل ${ar(pct)}٪` : 'غير منزّل'}</span>
        <span>{ar(list.length)} ملف</span>
      </div>
      <Bar pct={pct} />
      <div className="mt-3 flex gap-2">
        {job ? (
          <button onClick={() => mine.forEach(j => audioBridge?.cancel(j.key))} className="flex-1 rounded-xl border border-line py-2 text-sm text-muted hover:text-ink">
            {job.state === 'queued' ? 'في قائمة الانتظار — إلغاء' : `جارٍ التنزيل ${ar(job.total ? Math.floor((job.done / job.total) * 100) : 0)}٪ — إيقاف`}
          </button>
        ) : !full && (
          <button onClick={download} disabled={!list.length} className="flex-1 rounded-xl border border-accent bg-accent-soft py-2 text-sm text-accent disabled:opacity-40">
            {present.length ? 'استئناف التنزيل' : 'تنزيل'} <span className="text-[11px] opacity-80">(نحو {size(est)})</span>
          </button>
        )}
        {present.length > 0 && !job && (
          <button onClick={remove} className="rounded-xl border border-line px-4 py-2 text-sm text-muted hover:border-red-400/60 hover:text-red-400">حذف</button>
        )}
      </div>
    </div>
  )
}
