import { useCallback, useEffect, useState } from 'react'
import type { Latest } from '../app'
import { CheckIcon } from './Icons'

// Owner dashboard (#/admin, not linked anywhere): visitor / download / app-user counts, and the update
// notice the Android app shows when its version is older than the one published here.
type Counts = { total: number; today: number; week: number; month: number }
type Stats = { store: string; web: Counts; app: Counts; downloads: Counts; builds: Record<string, number> }

const TOKEN = 'admin.token'
const n = (x: number) => x.toLocaleString('ar-EG')
const input = 'w-full rounded-xl border border-line bg-bg px-3 py-2 text-sm outline-none focus:border-accent'

function Card({ title, c, note }: { title: string; c: Counts; note: string }) {
  return (
    <div className="rounded-2xl border border-line bg-bg-2/70 p-4">
      <div className="text-sm text-muted">{title}</div>
      <div className="mt-1 text-3xl font-semibold tabular-nums">{n(c.month)}</div>
      <div className="text-[11px] text-muted">آخر ٣٠ يومًا</div>
      <div className="mt-3 grid grid-cols-3 gap-2 text-center text-xs">
        {([['اليوم', c.today], ['٧ أيام', c.week], ['الإجمالي', c.total]] as const).map(([l, v]) => (
          <div key={l} className="rounded-lg bg-bg/60 py-1.5"><div className="font-medium tabular-nums">{n(v)}</div><div className="text-muted">{l}</div></div>
        ))}
      </div>
      <p className="mt-2 text-[11px] leading-relaxed text-muted">{note}</p>
    </div>
  )
}

export default function Admin() {
  const [token, setToken] = useState(() => { try { return localStorage.getItem(TOKEN) ?? '' } catch { return '' } })
  const [stats, setStats] = useState<Stats | null>(null)
  const [cfg, setCfg] = useState<Latest>({ version: 0, name: '', message: '', url: '' })
  const [err, setErr] = useState('')
  const [saved, setSaved] = useState(false)

  const api = useCallback(async (path: string, init?: RequestInit) => {
    const r = await fetch(path, { ...init, headers: { ...init?.headers, Authorization: `Bearer ${token}` } })
    if (!r.ok) throw new Error((await r.text()) || r.statusText)
    return r.json()
  }, [token])

  const load = useCallback(async () => {
    if (!token) return
    setErr('')
    try {
      const [s, c] = await Promise.all([api('/api/admin/stats'), api('/api/admin/config')])
      setStats(s); setCfg(c)
      try { localStorage.setItem(TOKEN, token) } catch { /* blocked: asked for again next time */ }
    } catch (e) { setStats(null); setErr(String((e as Error).message)) }
  }, [api, token])
  useEffect(() => { load() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    setErr(''); setSaved(false)
    try {
      setCfg(await api('/api/admin/config', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cfg) }))
      setSaved(true)
    } catch (e) { setErr(String((e as Error).message)) }
  }

  const builds = stats ? Object.entries(stats.builds).sort((a, b) => Number(b[0]) - Number(a[0])) : []

  return (
    <div className="scroll-thin h-full overflow-y-auto">
      <div className="mx-auto max-w-4xl px-4 py-8 sm:px-8">
        <div className="mb-6 flex items-center justify-between gap-3">
          <h1 className="text-2xl font-semibold">لوحة التحكم</h1>
          <a href="#/" className="text-sm text-muted hover:text-accent">الموقع ←</a>
        </div>

        <div className="mb-6 flex gap-2">
          <input type="password" value={token} onChange={e => setToken(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') load() }}
            placeholder="كلمة سر اللوحة (ADMIN_TOKEN)" className={input} dir="ltr" />
          <button onClick={load} className="shrink-0 rounded-xl bg-accent px-4 text-sm font-medium text-bg">دخول / تحديث</button>
        </div>
        {err && <p className="mb-4 rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-sm" dir="auto">{err}</p>}

        {stats && (
          <>
            {stats.store === 'memory' && (
              <p className="mb-4 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
                الإحصائيات والإعدادات محفوظة في الذاكرة فقط (لا يوجد اتصال بـ Upstash Redis)، وتُفقد عند إعادة التشغيل.
              </p>
            )}
            <div className="grid gap-3 md:grid-cols-3">
              <Card title="زوار الموقع" c={stats.web} note="أجهزة مختلفة فتحت الموقع من المتصفح (خارج التطبيق)." />
              <Card title="تحميلات التطبيق" c={stats.downloads} note="مرات الضغط على تحميل التطبيق أو زر التحديث." />
              <Card title="مستخدمو التطبيق" c={stats.app} note="أجهزة مختلفة فتحت التطبيق أثناء الاتصال بالإنترنت." />
            </div>
            {builds.length > 0 && (
              <div className="mt-3 rounded-2xl border border-line bg-bg-2/70 p-4">
                <div className="mb-2 text-sm text-muted">مستخدمو التطبيق حسب الإصدار (آخر ٣٠ يومًا)</div>
                <div className="flex flex-wrap gap-2 text-sm">
                  {builds.map(([b, c]) => (
                    <span key={b} className="rounded-full border border-line px-3 py-1">
                      {b === '0' ? 'قديمة (١٫٧ أو أقدم)' : `رقم ${n(Number(b))}`}: <b className="tabular-nums">{n(c)}</b>
                    </span>
                  ))}
                </div>
              </div>
            )}

            <section className="mt-8 rounded-2xl border border-accent/40 bg-bg-2/70 p-5">
              <h2 className="font-medium">رسالة التحديث</h2>
              <p className="mt-1 text-xs leading-relaxed text-muted">
                كل تطبيق رقم إصداره (versionCode) أقل من هذا الرقم سيظهر له إشعار «يتوفّر تحديث جديد» بهذه الرسالة والرابط. القيمة ٠ تعني عدم إظهار إشعار.
                الإصدارات القديمة (١٫٧ أو أقدم) تُحتسب كـ ٠، فأي رقم أكبر من ٠ يصل إليها.
              </p>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <label className="text-sm">رقم آخر إصدار (versionCode)
                  <input type="number" min={0} value={cfg.version} onChange={e => setCfg({ ...cfg, version: Math.max(0, parseInt(e.target.value || '0', 10)) })} className={`${input} mt-1`} dir="ltr" />
                </label>
                <label className="text-sm">اسم الإصدار المعروض (مثلًا ١٫٨)
                  <input value={cfg.name} onChange={e => setCfg({ ...cfg, name: e.target.value })} className={`${input} mt-1`} />
                </label>
              </div>
              <label className="mt-3 block text-sm">الرسالة
                <textarea value={cfg.message} onChange={e => setCfg({ ...cfg, message: e.target.value })} rows={3}
                  placeholder="توفّر إصدار جديد من التطبيق. حدّث الآن للحصول على أحدث الميزات والإصلاحات." className={`${input} mt-1`} />
              </label>
              <label className="mt-3 block text-sm">الرابط
                <input value={cfg.url} onChange={e => setCfg({ ...cfg, url: e.target.value })} placeholder="اتركه فارغًا لاستخدام ملف التطبيق على الموقع" className={`${input} mt-1`} dir="ltr" />
              </label>
              <p className="mt-1 text-[11px] text-muted">
                إذا كان الرابط صفحة على الموقع نفسه، يفتحها التطبيق (1.14 وأحدث) في متصفح الهاتف؛ وإذا كان فارغًا أو كان الإصدار أقدم، يفتح ملف APK على GitHub. لا يظهر إشعار التحديث إلا إذا كان ملف APK على الموقع أحدث من الإصدار المثبّت.
              </p>
              <div className="mt-4 flex items-center gap-3">
                <button onClick={save} className="rounded-xl bg-accent px-5 py-2 text-sm font-medium text-bg">حفظ</button>
                {saved && <span className="inline-flex items-center gap-1 text-sm text-accent"><CheckIcon className="size-4" />تم الحفظ</span>}
              </div>
            </section>
          </>
        )}
      </div>
    </div>
  )
}
