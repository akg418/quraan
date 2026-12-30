import { useCallback, useEffect, useMemo, useState } from 'react'
import { toArabicDigits as ar } from '../api'
import { CALLS_CLOSED, OLD_APP, allowed, askAllowed, playAdhan, endTrial, stopAdhan, useAdhan } from '../adhan'
import { CITIES } from '../cities'
import { METHODS, NAMES, nameAt, PRAYERS, locate, methodOf, placeOf, setPrayer, usePrayer, type Method, type Place, type Prayer as P } from '../prayer'
import { callsAfter, dayAt, timesOn } from '../prayerTimes'
import Credit from './Credit'
import { SvgIcon } from './Icons'
import Qibla from './Qibla'
import Select from './Select'
import Switch from './Switch'

// Prayer times and the qibla (#/prayer, #/prayer/qibla), and which prayers are called to.
const card = 'rounded-2xl border border-line bg-bg-2/70'
const quiet = 'rounded-xl border border-line px-4 py-2.5 text-sm transition hover:border-accent/50 hover:text-accent disabled:opacity-40'
const BELL = 'M6 16V11a6 6 0 0112 0v5l1.500 2h-15zM10 21h4'
const PIN = 'M12 21s7-6.200 7-11.500a7 7 0 10-14 0C5 14.800 12 21 12 21zM12 12a2.500 2.500 0 100-5 2.500 2.500 0 000 5z'
const inQibla = () => location.hash.startsWith('#/prayer/qibla')
const two = (n: number) => ar(String(n).padStart(2, '0'))

export default function Prayer() {
  const [qibla, setQibla] = useState(inQibla)
  useEffect(() => {
    const on = () => { if (location.hash.startsWith('#/prayer')) setQibla(inQibla()) }
    addEventListener('hashchange', on)
    return () => removeEventListener('hashchange', on)
  }, [])
  const cfg = usePrayer(), place = useMemo(() => placeOf(cfg), [cfg])
  return (
    <div className="mx-auto max-w-2xl">
      <header className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-semibold">الصلاة والقبلة</h1>
        <div className="flex rounded-xl border border-line bg-bg-2/60 p-0.5 text-sm" role="tablist" aria-label="الصلاة والقبلة">
          {([['#/prayer', 'المواقيت', false], ['#/prayer/qibla', 'القبلة', true]] as const).map(([hash, text, is]) => (
            <a key={hash} href={hash} role="tab" aria-selected={qibla === is} className={`rounded-lg px-4 py-1.5 transition ${qibla === is ? 'bg-accent-soft text-accent' : 'text-muted hover:text-ink'}`}>{text}</a>
          ))}
        </div>
      </header>
      <div className="space-y-4">
        <Where place={place} guessed={!cfg.place} />
        {place && (qibla ? <Qibla key={`${place.lat},${place.lng}`} place={place} /> : <Times place={place} />)}
      </div>
      <Credit />
    </div>
  )
}

function Where({ place, guessed }: { place: Place | null; guessed: boolean }) {
  const [busy, setBusy] = useState(false), [err, setErr] = useState('')
  const find = async () => {
    setBusy(true); setErr('')
    try { setPrayer({ place: await locate() }) } catch (e) { setErr((e as Error).message) }
    setBusy(false)
  }
  const at = CITIES.findIndex(c => c.name === place?.name && c.lat === place.lat)
  const cities = useMemo(() => CITIES.map((c, i) => ({ value: i, label: c.name })), [])
  return (
    <section className={`${card} px-5 py-4`}>
      <div className="flex flex-wrap items-center gap-3">
        <SvgIcon d={PIN} className="size-5 text-accent" />
        <Select wide title="اختر مدينة" value={at} options={at < 0 ? [{ value: -1, label: place?.name ?? 'اختر مدينتك' }, ...cities] : cities} onChange={i => { const c = CITIES[i]; if (c) { setErr(''); setPrayer({ place: { lat: c.lat, lng: c.lng, name: c.name, tz: c.tz } }) } }} className="min-w-0 flex-1" />
        <button onClick={find} disabled={busy} className={`${quiet} shrink-0`}>{busy ? 'لحظة…' : 'حدّد موقعي'}</button>
      </div>
      {err ? <p className="mt-2 text-sm text-[#e3a948]" role="alert">{err}</p>
        : <p className="mt-2 text-xs text-muted">{guessed && place ? 'خُمِّنت من توقيت جهازك. حدّد موقعك لتكون أدق.' : 'يبقى موقعك على جهازك ولا يُرسل إلى أحد.'}</p>}
    </section>
  )
}

function Times({ place }: { place: Place }) {
  const cfg = usePrayer()
  const [now, setNow] = useState(Date.now)
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) }, [])
  const day = dayAt(now, place.tz).getTime()
  const times = useMemo(() => timesOn(new Date(day), place, cfg), [day, place, cfg])
  const [next, setNext] = useState(() => callsAfter(now, 1, place, cfg)[0])
  const over = !next || next.at <= now
  useEffect(() => { setNext(callsAfter(Date.now(), 1, place, cfg)[0]) }, [over, place, cfg])
  const clock = useMemo(() => new Intl.DateTimeFormat('ar-EG-u-nu-arab', { hour: 'numeric', minute: '2-digit', timeZone: place.tz }), [place.tz])
  const dates = useMemo(() => ['ar-EG-u-ca-gregory-nu-arab', 'ar-SA-u-ca-islamic-umalqura-nu-arab'].map((l, i) => new Intl.DateTimeFormat(l, { weekday: i ? undefined : 'long', day: 'numeric', month: 'long', year: i ? 'numeric' : undefined }).format(day)), [day])
  const friday = new Date(day).getDay() === 5
  const name = (p: P | 'sunrise') => (p === 'dhuhr' && friday ? 'الجمعة' : NAMES[p])
  const s = next ? Math.max(0, Math.ceil((next.at - now) / 1000)) : 0
  const flip = (p: P) => {
    const on = !cfg.adhan.includes(p)
    setPrayer({ adhan: PRAYERS.filter(x => (x === p ? on : cfg.adhan.includes(x))) })
    if (on) askAllowed()
  }
  return (
    <>
      <section className={`${card} overflow-hidden`}>
        <div className="border-b border-line px-5 py-5 text-center">
          <p className="text-xs text-muted">{dates[0]} · {dates[1]}</p>
          {next && <><p className="mt-3 text-sm">{nameAt(next.p, next.at, place.tz)} بعد</p>
            <p className="mt-1 text-4xl font-medium tabular-nums" dir="ltr" role="timer">{two(Math.floor(s / 3600))}:{two(Math.floor(s / 60) % 60)}:{two(s % 60)}</p></>}
        </div>
        <ul className="divide-y divide-line/70">
          {(['fajr', 'sunrise', 'dhuhr', 'asr', 'maghrib', 'isha'] as const).map(p => {
            const is = !!next && next.p === p && next.at === times[p].getTime(), on = p !== 'sunrise' && cfg.adhan.includes(p)
            return (
              <li key={p} className={`flex min-h-14 items-center gap-3 pr-5 pl-3 ${is ? 'bg-accent-soft/60 text-accent' : p === 'sunrise' ? 'text-muted' : ''}`}>
                <span className={`flex-1 ${is ? 'font-medium' : ''}`}>{name(p)}</span>
                <time className="tabular-nums" dateTime={Number.isNaN(times[p].getTime()) ? undefined : times[p].toISOString()}>{Number.isNaN(times[p].getTime()) ? '—' : clock.format(times[p])}</time>
                {p === 'sunrise' ? <span className="size-10" /> : (
                  <button role="switch" aria-checked={on} aria-label={`أذان ${NAMES[p]}`} title={on ? 'الأذان مفعّل' : 'الأذان مغلق'} onClick={() => flip(p)} className={`grid size-10 place-items-center rounded-full transition ${on ? 'text-accent' : 'text-muted/60 hover:text-ink'}`}>
                    <SvgIcon d={on ? BELL : `${BELL}M4 4l16 16`} className={`size-5 ${on ? 'fill-current/20' : ''}`} />
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      </section>
      <Calls />
      <section className={`${card} divide-y divide-line/70 text-sm`}>
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5">
          <span>طريقة الحساب</span>
          <Select<Method | 'auto'> wide value={cfg.method ?? 'auto'} className="w-56" onChange={m => setPrayer({ method: m === 'auto' ? null : m })}
            options={[{ value: 'auto', label: `حسب المكان: ${METHODS[methodOf({ ...cfg, method: null }, place)]}` }, ...(Object.keys(METHODS) as Method[]).map(m => ({ value: m, label: METHODS[m] }))]} />
        </div>
        <button role="switch" aria-checked={cfg.hanafi} onClick={() => setPrayer({ hanafi: !cfg.hanafi })} className="flex w-full items-center gap-3 px-5 py-3.5 text-right">
          <span className="flex-1">العصر على المذهب الحنفي<span className="block text-xs text-muted">حين يصير ظل الشيء مثليه، لا مثله</span></span><Switch soft on={cfg.hanafi} />
        </button>
      </section>
      <p className="px-1 text-xs leading-relaxed text-muted">المواقيت محسوبة فلكيًا، وقد تختلف دقيقة أو أكثر عن مسجدك. فإن اختلفت فاعتمد مواقيت بلدك.</p>
    </>
  )
}

// the call itself: all of them at once, its sound, and what stands in its way
function Calls() {
  const cfg = usePrayer(), { playing } = useAdhan()
  const [can, setCan] = useState(allowed)
  const look = useCallback(() => setCan(allowed()), [])
  useEffect(() => {
    addEventListener('prayer-state', look)
    document.addEventListener('visibilitychange', look) // back from the phone's settings
    return () => { removeEventListener('prayer-state', look); document.removeEventListener('visibilitychange', look) }
  }, [look])
  const any = cfg.adhan.length > 0
  useEffect(() => endTrial, [])
  useEffect(() => { if (!any) endTrial() }, [any])
  return (
    <section className={`${card} divide-y divide-line/70 text-sm`}>
      <button role="switch" aria-checked={any} onClick={() => { setPrayer({ adhan: any ? [] : [...PRAYERS] }); if (!any) askAllowed() }} className="flex w-full items-center gap-3 px-5 py-3.5 text-right">
        <span className="flex-1 font-medium">الأذان في وقت الصلاة
          <span className="block text-xs font-normal text-muted">{CALLS_CLOSED ? 'يؤذّن في وقته ولو كان التطبيق مغلقًا، ويصمت إن كان الهاتف صامتًا.' : OLD_APP ? 'يؤذّن والتطبيق مفتوح. حدّث التطبيق ليؤذّن وهو مغلق.' : 'يؤذّن ما دام الموقع مفتوحًا. وتطبيق أندرويد يؤذّن وهو مغلق.'}</span></span>
        <Switch soft on={any} />
      </button>
      {any && <div className="fade-in flex flex-wrap items-center gap-3 px-5 py-3.5">
        <div className="flex rounded-xl border border-line bg-bg-2/60 p-0.5 text-xs" role="radiogroup" aria-label="صوت التنبيه">
          {([['adhan', 'أذان'], ['tone', 'نغمة قصيرة']] as const).map(([v, text]) => <button key={v} role="radio" aria-checked={cfg.sound === v} onClick={() => { stopAdhan(); setPrayer({ sound: v }) }} className={`rounded-lg px-3 py-1.5 transition ${cfg.sound === v ? 'bg-accent-soft text-accent' : 'text-muted hover:text-ink'}`}>{text}</button>)}
        </div>
        {cfg.sound === 'adhan' && <button onClick={() => (playing ? stopAdhan() : playAdhan())} className="text-accent hover:underline">{playing ? 'إيقاف' : 'استمع'}</button>}
      </div>}
      {any && (!can.notify || !can.exact) && (
        <div className="flex flex-wrap items-center gap-3 px-5 py-3.5" role="alert">
          <p className="min-w-0 flex-1 text-[#e3a948]">{!can.notify ? (CALLS_CLOSED ? 'الإشعارات مغلقة، فلن تسمع الأذان.' : 'الإشعارات مغلقة لهذا الموقع. ستسمع الأذان ولن يظهر إشعار.') : 'الهاتف لا يسمح بالتنبيه في الدقيقة نفسها، فقد يتأخر الأذان.'}</p>
          {CALLS_CLOSED && <button onClick={askAllowed} className={quiet}>اسمح بها</button>}
        </div>
      )}
    </section>
  )
}
