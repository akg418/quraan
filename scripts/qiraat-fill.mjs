// Puts in the narrators that Quranpedia leaves out of a reading, and takes out those it puts in one they do not read
// (scripts/qiraat-fill.json says who, where and by what text).
import fs from 'node:fs'
const { fill, wrong, books, reword } = JSON.parse(fs.readFileSync(new URL('qiraat-fill.json', import.meta.url), 'utf8'))

export function fillRawis(v, rawis) {
  const id = name => {
    const i = rawis.findIndex(r => r.join('/') === name)
    if (i < 0) throw new Error(`no narrator ${name}`)
    return i
  }
  for (const f of reword) { // a slip in the source's description
    const face = v[f.at]?.w.find(w => w[0] === f.pos)?.[3].find(x => x[0].normalize('NFC') === f.in.normalize('NFC'))
    if (face) face[0] = f.to
    else console.warn(`${f.at}: no such wording: ${f.in}`)
  }
  for (const f of wrong) {
    const face = v[f.at]?.w.find(w => w[0] === f.pos)?.[3].find(x => x[0].normalize('NFC') === f.in.normalize('NFC'))
    if (!face) throw new Error(`${f.at}: no such reading: ${f.in}`)
    const ids = f.rawis.map(id)
    face[1] = face[1].filter(i => !ids.includes(i))
    if (f.audio) face.splice(2, 2, f.audio[0], id(f.audio[1])) // the sound was one of theirs
    else if (ids.includes(face[3])) throw new Error(`${f.at}: the sound of this reading is by one who does not read it`)
  }
  for (const f of [...fill, ...books]) {
    const faces = v[f.at]?.w.find(w => w[0] === f.pos)?.[3]
    if (!faces) throw new Error(`${f.at}: no reading at word ${f.pos}`)
    const there = new Set(faces.flatMap(x => x[1]))
    const ids = f.rawis.map(id).filter(i => !there.has(i)) // the source may have mended it since
    if (!ids.length) continue
    let face = faces.find(x => x[0].normalize('NFC') === (f.to ?? f.new).normalize('NFC')) // the source is not steady in the order of its marks
    if (!face) {
      if (f.to) throw new Error(`${f.at}: no such reading: ${f.to}`)
      faces.push(face = [f.new, []])
    }
    face[1].push(...ids)
  }
}
