// Runs the app (its file, as APP) once the pen of the opening is seen writing, and never later than WAIT. The worker, and
// then its canvas, are put in place by the page's own thread: the app coming first held them back for seconds on a phone.
(function (src) {
  var WAIT = 600 // ms
  var pen = document.getElementById('intro').pen, gone = false
  function run() {
    if (gone) return
    gone = true
    var s = document.createElement('script')
    s.type = 'module'
    s.crossOrigin = 'anonymous' // as it was fetched
    s.src = src
    document.head.appendChild(s)
  }
  if (!pen) { run(); return }
  pen.begun = function () { requestAnimationFrame(function () { setTimeout(run) }) }
  setTimeout(run, WAIT)
})(APP)
