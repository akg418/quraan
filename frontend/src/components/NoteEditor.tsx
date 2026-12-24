import { useEffect, useRef, useState } from 'react'
import type { Surah } from '../api'
import { toArabicDigits } from '../api'
import { closeNote, deleteNote, draftOf, keepDraft, saveNote, useEditing, useNotes } from '../notes'
import { CloseButton } from './Icons'
import { leaves } from '../leaves'
import { useBack } from '../back'

// Modal for writing / editing the note on one verse.
export default function NoteEditor({ surahs }: { surahs: Surah[] }) {
  const t = useEditing()
  const notes = useNotes()
  const existing = t ? notes.find(n => n.s === t.s && n.a === t.a) : undefined
  const [text, setText] = useState('')
  const box = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    if (!t) return
    setText(draftOf(t) ?? existing?.text ?? '')
    requestAnimationFrame(() => { const el = box.current; if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length) } })
  }, [t?.s, t?.a]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!t) return
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') closeNote() }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [t])

  useBack(!!t, closeNote)
  if (!t) return null
  const saved = existing?.text ?? '', unsaved = text !== saved
  const write = (v: string) => { setText(v); keepDraft(t, v === saved ? null : v) }
  const save = () => { saveNote(t, text); closeNote() }
  const name = surahs.find(s => s.id === t.s)?.name

  return (
    <div ref={leaves} className="fade-in fixed inset-0 z-[60] grid place-items-center bg-black/50 p-4 backdrop-blur-sm" onPointerDown={e => { if (e.target === e.currentTarget) closeNote() }}>
      <div role="dialog" aria-modal="true" aria-label="ملاحظة" className="w-full max-w-lg rounded-2xl border border-accent/30 bg-bg-2 p-5 shadow-2xl">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-medium">ملاحظة على <span className="font-quran text-lg text-accent">سورة {name}</span> – آية {toArabicDigits(t.a)}</h2>
          <CloseButton onClick={closeNote} className="-my-1 -ml-1" />
        </div>
        <textarea ref={box} value={text} onChange={e => write(e.target.value)} rows={6} dir="auto"
          onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) save() }}
          placeholder="اكتب ملاحظتك هنا: تدبّر، تفسير، سؤال، موضع حفظ…"
          className="w-full resize-y rounded-xl border border-line bg-bg p-3 text-sm leading-relaxed outline-none placeholder:text-muted/70 focus:border-accent" />
        <div className="mt-3 flex items-center justify-between gap-2">
          <span className="text-[11px] text-muted">{unsaved ? <>مسودة، تبقى هنا حتى لو أغلقتها <button onClick={() => write(saved)} className="relative text-accent before:absolute before:-inset-x-2 before:-inset-y-3.5 hover:underline">تجاهلها</button></> : existing ? `آخر تعديل ${new Date(existing.at).toLocaleDateString('ar-EG')}` : 'تُحفظ في هذا المتصفح'}</span>
          <div className="flex gap-2">
            {existing && (
              <button onClick={() => { deleteNote(t); closeNote() }} className="rounded-xl px-3 py-2 text-sm text-[#e0626f] hover:bg-[#e0626f]/10">حذف</button>
            )}
            <button onClick={save} disabled={!text.trim() && !existing}
              className="rounded-xl bg-accent px-4 py-2 text-sm font-medium text-bg transition hover:opacity-90 disabled:opacity-40">حفظ</button>
          </div>
        </div>
      </div>
    </div>
  )
}
