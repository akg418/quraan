// A reading across two verses («الرَّحِيمِ مَالِكِ», 1:3-4) is heard in joining them. The mushafs are recorded verse by verse, and
// the reciter stops at the end of each, so the word that ends the first verse has the text alone: no recording. The word that
// opens the second plays its own verse, where its own part of the reading is heard (مالك or ملك); where nothing in it
// differs but the joining, it has the text alone as well.
//
// The build calls it. It needs the table's own recordings, so it is not run again on data it has been through.

// The schools whose count of the verses is the mushaf's own: their files have our numbers
const KUFI = new Set(['عاصم', 'حمزة', 'الكسائي', 'خلف'])

// The readings written at both words, by the first verse → is the second heard in its own verse?
const BOTH = {
  '1:3': true, // مالك or ملك
  '19:1': 'joined',
  '19:53': false,
  '26:57': false,
  '26:134': true, // the ya of إني
  '26:147': false,
  '29:1': 'joined',
  '33:68': true, // the madd of يا أيها
  '36:1': true, // القرءان or القران
  '40:35': false,
  '42:11': false,
  '44:52': false,
  '47:13': false,
  '51:15': false,
  '52:23': false,
  '71:16': false,
  '79:30': false,
  '101:10': false,
}

// The openings that only the Kufan count makes a verse of their own: in the other mushafs file 001 has the next verse in it,
// read in joining. 'joined' above: it is heard in those files alone.
const OPENINGS = new Set(['19:1', '29:1', '36:1'])

// The readings written at the first word alone
const FIRST = ['13:43', '14:52', '56:94', '77:6', '81:24']

// The readings written at the second word alone, in which nothing but the joining (or the word before it) differs
const SECOND = `
  2:106 2:271 2:286 3:186 3:192 3:194 4:50 4:164 5:78 11:100 12:9 13:11 13:14 13:18 14:27 14:28 14:51 15:46 17:21 17:48
  18:2 18:17 18:19 18:45 18:56 18:57 18:82 18:84 18:88 18:107 19:3 19:31 19:42 19:50 19:55 19:71 19:73 19:78 19:92 19:93
  20:15 20:24 20:40 20:42 20:43 20:101 24:37 24:38 25:9 28:3 34:6 37:4 38:16 38:42 38:66 38:85 40:43 40:57 41:31 41:32
  44:26 46:3 50:34 51:10 51:42 53:23 54:4 56:57 56:60 56:73 57:22 60:5 62:5 69:20 69:29 69:45 74:28 74:29 74:37 77:42
  79:7 79:17 82:9 85:15 88:23 97:3 97:4 106:3`.trim().split(/\s+/)

// Openings written at the second word, heard only where both verses are in one file
const SECOND_JOINED = ['3:2', '42:2']

const silent = faces => faces.map(([text, rawis]) => [text, rawis])

export function splitJoined(v, rawis) {
  const kufi = f => KUFI.has(rawis[f[3]][1])
  const joined = faces => faces.map(f => f[2] && !kufi(f) ? f : f.slice(0, 2))
  const left = new Set(Object.keys(BOTH))
  for (const [at, { w }] of Object.entries(v)) {
    const [s, a] = at.split(':').map(Number)
    for (const word of w) {
      const next = v[`${s}:${a + 1}`]?.w.find(x => x !== word && x[0] === 1 && x[2] === word[2] && JSON.stringify(x[3]) === JSON.stringify(word[3]))
      if (!next) continue
      if (!(at in BOTH)) throw new Error(`${at}: a new reading across two verses: say whether the second is heard in its own`)
      left.delete(at)
      // each mushaf numbers its files by its own count of the verses: its next verse is the next number
      const own = f => !f[2] || (OPENINGS.has(at) && !kufi(f)) ? f
        : [f[0], f[1], f[2].replace(/\d{3}(?=\.mp3$)/, n => String(Number(n) + 1).padStart(3, '0')), f[3]]
      next[3] = BOTH[at] === 'joined' ? joined(word[3]) : BOTH[at] ? word[3].map(own) : silent(word[3])
      word[3] = silent(word[3])
    }
  }
  if (left.size) throw new Error(`no reading across two verses at ${[...left].join(', ')}`)

  const change = (at, to, first) => {
    const found = (v[at]?.w ?? []).filter(x => x[2].split(' ').length > x[1] && (first || x[0] === 1))
    if (found.length !== 1) throw new Error(`${at}: ${found.length} readings across two verses, not one`)
    found[0][3] = to(found[0][3])
  }
  for (const at of FIRST) change(at, silent, true)
  for (const at of SECOND) change(at, silent)
  for (const at of SECOND_JOINED) change(at, joined)
}

// A word the source files under a verse beside its own (from) has the recordings of that verse, in which it is not heard:
// they are moved with it. A few rows have the right ones already, which the Kufan mushafs of the row tell.
export function moveAudio(faces, rawis, from, to) {
  const number = f => Number(f[2].slice(-7, -4))
  const heard = faces.filter(f => f[2])
  const kufi = heard.filter(f => KUFI.has(rawis[f[3]][1]))
  if (kufi.some(f => number(f) === to)) return
  for (const f of heard) f[2] = `${f[2].slice(0, -7)}${String(number(f) + to - from).padStart(3, '0')}.mp3`
}

// Recordings of a part of the verse in which the word is not heard: another count of the verses divides it, and the source
// has the part before (qiraat-audio.json: verse, word, the source's file, the one it is heard in). Found by writing down
// what is said in the recordings. Where the source has no such file, it is the file of another reader of the same face,
// named last.
export function mendAudio(v, rawis, mends) {
  for (const [at, word, file, right, reader] of mends) {
    const faces = (v[at]?.w ?? []).filter(x => x[2] === word).flatMap(x => x[3]).filter(f => f[2] === file)
    if (!faces.length) throw new Error(`${at} ${word}: no recording ${file} to mend`)
    for (const f of faces) {
      f[2] = right
      if (reader) f[3] = rawis.findIndex(r => r[0] === reader)
    }
  }
}
