// Right after the opening in the page: gives its writing to a worker (pen.js, here as PEN). The page's own thread is busy
// all that while, with the app starting and the mushaf laid out under this, and the strokes it moved by CSS stood still
// for up to a second at a time. A browser that can't do this keeps those: the SVG stays.
(function (code) {
  try {
    var el = document.getElementById('intro'), svg = el.querySelector('svg'), canvas = document.createElement('canvas')
    var wide = svg.getBoundingClientRect().width
    if (!wide || !canvas.transferControlToOffscreen || !window.OffscreenCanvasRenderingContext2D) return
    canvas.width = canvas.height = Math.round(wide * Math.min(3, window.devicePixelRatio || 1))
    canvas.style.width = canvas.style.height = wide + 'px'
    var all = 0, end = 0
    var strokes = [].map.call(svg.querySelectorAll('mask path'), function (p) {
      var s = { d: p.getAttribute('d'), wide: +p.getAttribute('stroke-width'), cap: p.getAttribute('stroke-linecap') || 'round', long: p.getTotalLength(), at: parseFloat(p.style.animationDelay) * 1000, dur: parseFloat(p.style.animationDuration) * 1000 }
      all = Math.max(all, s.at + s.dur)
      return s
    })
    var url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' })), worker = new Worker(url)
    var pen = {
      left: function () { return end ? Math.max(0, end - performance.now()) : all }, // ms still to write (components/Intro.tsx)
      stop: function () { worker.terminate(); URL.revokeObjectURL(url) },
      begun: function () {}, // app.js waits for it
    }
    worker.onmessage = function (e) { end = e.data - performance.timeOrigin; pen.begun() }
    worker.onerror = function () { pen.stop(); el.pen = null; canvas.replaceWith(svg); pen.begun() } // the SVG, from its beginning
    var off = canvas.transferControlToOffscreen()
    worker.postMessage({ canvas: off, letters: svg.lastElementChild.getAttribute('d'), strokes: strokes, ink: getComputedStyle(document.documentElement).getPropertyValue('--opening-ink').trim() }, [off])
    el.pen = pen
    svg.replaceWith(canvas)
  } catch (e) { /* the SVG writes it */ }
})(PEN)
