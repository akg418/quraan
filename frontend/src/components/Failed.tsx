// A request that failed: never the same as finding nothing, and it can be tried again.
export default function Failed({ text, retry, className = 'py-8' }: { text: string; retry: () => void; className?: string }) {
  return (
    <div role="alert" className={`text-center ${className}`}>
      <p className="text-sm text-muted">{text}</p>
      <button onClick={retry} className="mt-3 rounded-xl bg-accent px-4 py-2 text-xs font-medium text-bg transition hover:opacity-90">إعادة المحاولة</button>
    </div>
  )
}
