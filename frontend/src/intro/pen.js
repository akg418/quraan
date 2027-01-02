// The worker that writes the name of the opening (start.js). Its canvas reaches the screen without the page, so the pen
// moves on while the page is busy. The same drawing as the SVG's: the strokes, then the letters where a stroke has been.
// On a first opening the phone's graphics can stand still for seconds. The pen goes on from where it stood, and does not
// count that time as written: by the clock the name was done, and the opening left with half of it on the screen.
onmessage = function (e) {
  var d = e.data, c = d.canvas.getContext('2d'), k = d.canvas.width / 1500, last = 0, at = 0, told = 0, after = 0
  var STEP = 64 // ms: the most the pen moves in one frame
  var name = new Path2D(d.letters), end = 0
  d.strokes.forEach(function (s) { s.path = new Path2D(s.d); end = Math.max(end, s.at + s.dur) })
  c.setTransform(k, 0, 0, k, -250 * k, -250 * k)
  c.lineJoin = 'round'
  function draw() {
    var now = performance.now()
    at += Math.min(STEP, now - (last || now))
    last = now
    c.globalCompositeOperation = 'source-over'
    c.clearRect(0, 0, 2000, 2000)
    d.strokes.forEach(function (s) {
      var done = Math.min(1, (at - s.at) / s.dur)
      if (done <= 0) return
      c.lineWidth = s.wide
      c.lineCap = s.cap
      c.setLineDash([s.long, s.long])
      c.lineDashOffset = s.long * (1 - done)
      c.stroke(s.path)
    })
    c.globalCompositeOperation = 'source-in'
    c.fillStyle = d.ink
    c.fill(name, 'evenodd')
    if (at >= end && ++after === 3) { postMessage(0); return } // two frames after the last stroke: it is on the screen
    if (at > 30 && at < end && at - told > 100) postMessage(end - (told = at)) // ms still to write
    if (self.requestAnimationFrame) self.requestAnimationFrame(draw)
    else setTimeout(draw, 16)
  }
  draw()
}
