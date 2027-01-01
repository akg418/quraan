// A reading across two verses («الرَّحِيمِ مَالِكِ», 1:3-4) stands at both, and the table gives both the recording of the first alone.
// The mushafs are recorded verse by verse, and the reciter stops at the end of each: here each of the two verses keeps only the
// recording in which its own part of the difference is heard. What is heard in joining alone has the text and no recording.
//
// The build calls it. It needs the table's own recordings, so it is not run again on data it has been through.

const ALL = 'all'
// verse → the folders of the recordings that are heard [in the first verse, in the second]
const HEARD = {
  '1:3': [[], ALL], // the first differs in the idgham of the two meems; the second is مالك or ملك
  '19:1': [['283', '270', '275', '261', '257'], []], // not the idgham of صاد in ذكر, but where both verses are in one file
  '19:53': [['257', '261', '288', '269'], []], // not the joining of نبيا to the waw
  '26:57': [ALL, []], // the vowel of عيون
  '26:134': [['257', '286', '268', '32', '273', '278', '280', '275', '277'], ALL], // عيون; then the ya of إني
  '26:147': [ALL, []],
  '29:1': [['283', '261'], ['283', '261']], // both verses are in one file
  '33:68': [['32', '261', '286', '288', '278'], ALL], // كبيرا or كثيرا; then the madd of يا أيها
  '36:1': [['282', '32', '274', '269', '277'], ['282', '274', '269']], // the second: in one file with the first
  '40:35': [['280', '261', '257'], []], // the alif of جبار
  '42:11': [[], []], // the ra of البصير in joining
  '44:52': [ALL, []],
  '47:13': [['272', '270'], []], // not the meem of لهم joined to a hamza
  '51:15': [['257', '279', '277'], []], // not the naql
  '52:23': [[], []], // the end of تأثيم, which a stop takes away
  '71:16': [['272', '261', '257'], []], // the seen and the ra
  '79:30': [['280'], []], // the imala; not the madd before أخرج
  '101:10': [[], []], // the ha of ماهيه: all stop on it
}

// The openings that only the Kufan count makes a verse of their own: in the other mushafs file 001 has the next verse in it
const OPENINGS = new Set(['19:1', '29:1', '36:1'])

export function splitJoined(v) {
  const left = new Set(Object.keys(HEARD))
  for (const [at, { w }] of Object.entries(v)) {
    const [s, a] = at.split(':').map(Number)
    for (const word of w) {
      const next = v[`${s}:${a + 1}`]?.w.find(x => x !== word && x[0] === 1 && x[2] === word[2] && JSON.stringify(x[3]) === JSON.stringify(word[3]))
      if (!next) continue
      if (!HEARD[at]) throw new Error(`${at}: a new reading across two verses: say in which of them it is heard`)
      left.delete(at)
      const keep = (heard, file) => word[3].map(([text, rawis, audio, rawi]) =>
        audio && (heard === ALL || heard.includes(audio.split('/').at(-2))) ? [text, rawis, file(audio), rawi] : [text, rawis])
      const [first, second] = HEARD[at]
      // each mushaf numbers its files by its own count of the verses: its next verse is the next number
      next[3] = keep(second, f => OPENINGS.has(at) ? f : f.replace(/\d{3}(?=\.mp3$)/, n => String(Number(n) + 1).padStart(3, '0')))
      word[3] = keep(first, f => f)
    }
  }
  if (left.size) throw new Error(`no reading across two verses at ${[...left].join(', ')}`)
}

// The schools whose count of the verses is the mushaf's own: their files have our numbers
const KUFI = new Set(['عاصم', 'حمزة', 'الكسائي', 'خلف'])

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
