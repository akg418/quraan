import { setSettings, themeOf, useSettings } from '../settings'

// The reader's own page and ink colours, over the chosen theme.
export default function CustomColors() {
  const s = useSettings()
  const t = themeOf(s.theme)
  return (
    <>
      <ColorRow label="لون الصفحة" value={s.page ?? t.page} customised={!!s.page} onChange={v => setSettings({ page: v })} onReset={() => setSettings({ page: null })} />
      <ColorRow label="لون النص" value={s.ink ?? t.ink} customised={!!s.ink} onChange={v => setSettings({ ink: v })} onReset={() => setSettings({ ink: null })} />
      <div className="mt-2 grid h-12 place-items-center rounded-lg border border-line font-quran text-xl" style={{ background: s.page ?? t.page, color: s.ink ?? t.ink }}>ٱلْحَمْدُ لِلَّهِ رَبِّ ٱلْعَـٰلَمِينَ</div>
    </>
  )
}

function ColorRow({ label, value, customised, onChange, onReset }: { label: string; value: string; customised: boolean; onChange: (v: string) => void; onReset: () => void }) {
  return (
    <div className="flex items-center gap-3 py-1">
      <label className="relative size-8 shrink-0 cursor-pointer overflow-hidden rounded-full border border-line shadow-inner" style={{ background: value }}>
        <input type="color" value={value} onChange={e => onChange(e.target.value)} className="absolute inset-0 cursor-pointer opacity-0" aria-label={label} />
      </label>
      <span className="flex-1 text-sm">{label}</span>
      {customised && <button onClick={onReset} className="text-[11px] text-muted hover:text-ink">إلغاء</button>}
    </div>
  )
}
