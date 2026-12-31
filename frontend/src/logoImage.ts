import { LETTERS } from './introArt'
import { MARKS } from './logoMarks'

// The logo as a picture, for what is drawn on a canvas: its letters in one colour and their marks in another
const made = new Map<string, Promise<HTMLImageElement>>()
export function loadLogoImage(ink: string, mark: string): Promise<HTMLImageElement> {
  const key = `${ink}:${mark}`
  let p = made.get(key)
  if (!p) {
    const marksSvg = MARKS.map(([d, t]) => `<path d="${d}" transform="${t}"/>`).join('')
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="250 230 1500 1500"><path d="${LETTERS}" fill-rule="evenodd" fill="${ink}"/><g fill="${mark}">${marksSvg}</g></svg>`
    p = new Promise((resolve, reject) => {
      const img = new Image()
      const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }))
      img.onload = () => { URL.revokeObjectURL(url); resolve(img) }
      img.onerror = e => { URL.revokeObjectURL(url); reject(e) }
      img.src = url
    })
    p.catch(() => made.delete(key))
    made.set(key, p)
  }
  return p
}
