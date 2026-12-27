import { toArabicDigits } from '../api'

const link = 'font-medium text-ink/80 transition hover:text-accent'

// Site credit, shown at the bottom of the main pages.
export default function Credit() {
  return (
    <footer dir="ltr" className="mt-12 border-t border-line/60 pt-5 pb-2 text-center text-xs text-muted">
      © {toArabicDigits(new Date().getFullYear())}{' '}
      <a href="https://portfolio-akg418.vercel.app/" target="_blank" rel="noopener" className={link}>Ahmed Khaled</a>
      {' & '}
      <a href="https://maherdev.vercel.app/" target="_blank" rel="noopener" className={link}>Mohamed Maher</a>
    </footer>
  )
}
