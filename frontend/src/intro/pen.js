// The worker that writes the name of the opening (start.js). Its canvas reaches the screen without the page, so the pen
// moves on while the page is busy. The same drawing as the SVG's: the strokes, then the letters where a stroke has been.
onmessage = function (e) {
  var d = e.data, c = d.canvas.getContext('2d'), k = d.canvas.width / 1500, from = 0, frames = 0
  var name = new Path2D(d.letters), end = 0
  d.strokes.forEach(function (s) { s.path = new Path2D(s.d); end = Math.max(end, s.at + s.dur) })
  c.setTransform(k, 0, 0, k, -250 * k, -250 * k)
  c.lineJoin = 'round'
  function draw() {
    var now = performance.now()
    if (!from) from = now
    if (++frames === 3) postMessage(performance.timeOrigin + from + end) // it is on the screen by now; when it will be written
    c.globalCompositeOperation = 'source-over'
    c.clearRect(0, 0, 2000, 2000)
    d.strokes.forEach(function (s) {
      var done = Math.min(1, (now - from - s.at) / s.dur)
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
    if (now - from >= end) return
    if (self.requestAnimationFrame) self.requestAnimationFrame(draw)
    else setTimeout(draw, 16)
  }
  draw()
}
