// Right after the opening in the page: gives its writing to a worker (pen.js, here as PEN). The page's own thread is busy
// all that while, with the app starting and the mushaf laid out under this, and the strokes it moved by CSS stood still
// for up to a second at a time. A browser that can't do this keeps the SVG, and so does Safari, where a worker's canvas
// reaches the screen through the page: there the page moves the strokes, and they too go on from where they stood.
(function (code) {
  // the strokes of the SVG, moved by the page a step a frame and not by the clock
  function byPage(svg) {
    var strokes = svg.getAnimations ? svg.getAnimations({ subtree: true }) : [], at = 0, last = 0, end = 0, over = false
    if (!strokes.length) return null // an old browser: CSS moves them, and how much is left can't be known
    strokes = strokes.map(function (a) {
      var end_ = a.effect.getComputedTiming().endTime
      end = Math.max(end, end_)
      a.pause()
      return { a: a, end: end_ }
    })
    function step(now) {
      if (over) return
      at += Math.min(64, now - (last || now))
      last = now
      strokes = strokes.filter(function (s) { s.a.currentTime = Math.min(at, s.end); return at < s.end })
      if (at < end) requestAnimationFrame(step)
    }
    requestAnimationFrame(step)
    return { left: function () { return Math.max(0, end - at) }, stop: function () { over = true }, begun: function () {} }
  }
  try {
    var el = document.getElementById('intro'), svg = el.querySelector('svg'), canvas = document.createElement('canvas')
    var wide = svg.getBoundingClientRect().width
    if (!wide || !canvas.transferControlToOffscreen || !window.OffscreenCanvasRenderingContext2D || window.GestureEvent) { el.pen = byPage(svg); return }
    canvas.width = canvas.height = Math.round(wide * Math.min(3, window.devicePixelRatio || 1))
    canvas.style.width = canvas.style.height = wide + 'px'
    var left = 0, seen = false
    var strokes = [].map.call(svg.querySelectorAll('mask path'), function (p) {
      var s = { d: p.getAttribute('d'), wide: +p.getAttribute('stroke-width'), cap: p.getAttribute('stroke-linecap') || 'round', long: p.getTotalLength(), at: parseFloat(p.style.animationDelay) * 1000, dur: parseFloat(p.style.animationDuration) * 1000 }
      left = Math.max(left, s.at + s.dur)
      return s
    })
    var url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' })), worker = new Worker(url)
    var pen = {
      left: function () { return left }, // ms still to write, as the worker last told (components/Intro.tsx)
      stop: function () { worker.terminate(); URL.revokeObjectURL(url) },
      begun: function () {}, // app.js waits for it
    }
    worker.onmessage = function (e) { left = e.data; if (!seen) { seen = true; pen.begun() } }
    worker.onerror = function () { pen.stop(); canvas.replaceWith(svg); el.pen = byPage(svg); pen.begun() } // the SVG, from its beginning
    var off = canvas.transferControlToOffscreen()
    worker.postMessage({ canvas: off, letters: svg.lastElementChild.getAttribute('d'), strokes: strokes, ink: getComputedStyle(document.documentElement).getPropertyValue('--opening-ink').trim() }, [off])
    el.pen = pen
    svg.replaceWith(canvas)
  } catch (e) { /* the SVG writes it */ }
})(PEN)
