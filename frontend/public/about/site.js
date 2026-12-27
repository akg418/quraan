// The site pages' only script: scroll reveals, the theme toggle and the samples on the home page.
(function () {
  var root = document.documentElement
  root.classList.add('js')

  // Headings are "written" in and paragraphs rise once each scrolls into view.
  var items = document.querySelectorAll('.write, .rise, .fihris li')
  if ('IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (!e.isIntersecting) return
        var el = e.target
        el.classList.add('in'); io.unobserve(el)
        // after its staggered entrance, hand the element back to its normal (undelayed) transitions
        var d = parseFloat(getComputedStyle(el).getPropertyValue('--d')) || 0
        setTimeout(function () { el.classList.add('settled') }, 1100 + d * 120 + 100)
      })
    }, { rootMargin: '0px 0px -12% 0px' })
    items.forEach(function (el) { io.observe(el) })
  } else {
    items.forEach(function (el) { el.classList.add('in') })
  }

  // Sections below the screen wait their turn (content-visibility in site.css). Once the page is up they are laid out one
  // by one while it rests: left to the scroll, each held it up as it came near.
  var rest = window.requestIdleCallback || function (f) { return setTimeout(f, 200) }
  var below = [].slice.call(document.querySelectorAll('section.read'))
  var next = function () {
    var el = below.shift()
    if (!el) return
    el.style.contentVisibility = 'visible'
    rest(next)
  }
  addEventListener('load', function () { setTimeout(function () { rest(next) }, 600) })

  // Theme toggle. It writes the reader's own setting, so the mushaf opens in the same mode: like the reader's own button
  // (toggleBase in settings.ts), it goes to the last look chosen on the other side, and keeps the one it leaves.
  var toggle = document.querySelector('.theme')
  if (toggle) {
    var sync = function () { toggle.setAttribute('aria-pressed', String(root.dataset.theme === 'dark')) }
    sync()
    toggle.addEventListener('click', function () {
      var dark = root.dataset.theme !== 'dark'
      root.dataset.theme = dark ? 'dark' : 'light'
      sync()
      try {
        var st = JSON.parse(localStorage.getItem('reader.settings') || 'null') || {}
        var kept = st.kept || {}, to = dark ? 'dark' : 'light'
        if (st.theme) kept[lights.test(st.theme) ? 'light' : 'dark'] = { theme: st.theme, page: st.page || null, ink: st.ink || null }
        var look = kept[to] || { theme: to, page: null, ink: null }
        kept[to] = look; st.kept = kept
        st.theme = look.theme; st.page = look.page; st.ink = look.ink
        st.autoTheme = false
        localStorage.setItem('reader.settings', JSON.stringify(st))
      } catch (e) { /* storage blocked: the switch still works for this page */ }
    })
  }

  // Reciting sample: each right word shows; a wrong one stops there until it is said right.
  var recite = document.querySelector('.recite')
  if (recite) {
    var ws = recite.querySelectorAll('.s-w'), at = 0, tell = recite.querySelector('.s-say')
    var stop = function (on) { recite.classList.toggle('stopped', on); ws.forEach(function (w, i) { w.classList.toggle('wrong', on && i === at) }) }
    recite.querySelector('.s-ok').addEventListener('click', function () {
      if (at === ws.length) { at = 0; ws.forEach(function (w) { w.classList.remove('said') }) }
      stop(false)
      ws[at++].classList.add('said')
      tell.textContent = at === ws.length ? 'أتممت الآية' : 'صحيح، أكمل'
    })
    recite.querySelector('.s-no').addEventListener('click', function () {
      if (at === ws.length) { at = 0; ws.forEach(function (w) { w.classList.remove('said') }) }
      stop(true)
      tell.textContent = 'كلمة مختلفة، أعدها'
    })
  }

  // Qira'at sample: pressing a reading rewrites the word in it.
  var word = document.querySelector('.sample .w')
  document.querySelectorAll('.sample .face').forEach(function (btn) {
    btn.addEventListener('click', function () {
      if (btn.getAttribute('aria-pressed') === 'true') return
      document.querySelectorAll('.sample .face').forEach(function (b) { b.setAttribute('aria-pressed', String(b === btn)) })
      word.classList.remove('swap')
      void word.offsetWidth // restart the animation
      word.textContent = btn.dataset.w
      word.classList.add('swap')
    })
  })

  // Word meanings sample: pressing a coloured word shows its meaning.
  var mean = document.querySelector('.sample .mean')
  document.querySelectorAll('.sample .g').forEach(function (btn) {
    btn.addEventListener('click', function () {
      document.querySelectorAll('.sample .g').forEach(function (b) { b.setAttribute('aria-pressed', String(b === btn)) })
      mean.querySelector('b').textContent = btn.textContent
      mean.querySelector('span').textContent = btn.dataset.m
    })
  })
})()
