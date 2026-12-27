import { useRef, useState } from 'react'
import { canBackup, readBackup, restoreBackup, saveBackup, type Backup } from '../backup'
import { Card, Go, Main, Sheet } from './Sheet'

// Saving the reader's marks, notes and settings in a file, and putting them back (feature: backup).
export default function BackupSheet({ onClose }: { onClose: () => void }) {
  const file = useRef<HTMLInputElement>(null)
  const [got, setGot] = useState<Backup | null>(null)
  const [err, setErr] = useState('')
  const day = got && !Number.isNaN(Date.parse(got.date)) ? new Date(got.date).toLocaleDateString('ar-EG', { dateStyle: 'long' }) : ''
  return (
    <Sheet name="نسخة احتياطية" onClose={onClose}>{close => (
      <>
        <h2 className="mb-1 font-medium">نسخة احتياطية</h2>
        <p className="mb-4 text-sm leading-relaxed text-muted">علاماتك وملاحظاتك وحفظك وإعداداتك في ملف تحفظه عندك وتستعيده على أي جهاز.</p>
        {!canBackup() ? <p className="mb-4 text-sm">حدّث التطبيق لاستخدام النسخ الاحتياطي.</p> : got ? (
          <>
            <p className="mb-4 text-sm leading-relaxed">ستحل النسخة{day && ` (${day})`} محل ما على هذا الجهاز الآن. هل تتابع؟</p>
            <Main onClick={() => { if (!restoreBackup(got)) { setGot(null); setErr('لا توجد مساحة كافية، ولم يتغير شيء.') } }}>استعد النسخة</Main>
            <button onClick={() => setGot(null)} className="mt-2 min-h-11 w-full text-sm text-muted transition hover:text-ink">إلغاء</button>
          </>
        ) : (
          <Card>
            <Go title="حفظ نسخة" onClick={() => { saveBackup(); close() }} />
            <Go title="استعادة نسخة" onClick={() => file.current?.click()} />
          </Card>
        )}
        {err && <p role="alert" className="mt-3 text-center text-sm text-[#e0626f]">{err}</p>}
        <input ref={file} type="file" accept=".json,application/json" hidden onChange={async e => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (!f) return
          const b = await readBackup(f)
          setGot(b)
          setErr(b ? '' : 'هذا الملف ليس نسخة احتياطية من هنا.')
        }} />
      </>
    )}</Sheet>
  )
}
