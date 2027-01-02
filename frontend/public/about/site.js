// The site pages' only script: scroll reveals, the theme toggle, the samples on the home page and the report form.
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
        setTimeout(function () { el.classList.add('settled') }, 500 + d * 30)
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

  // The colours of the mushaf: the picture of the one pressed comes over the one before it, once it is here.
  var stage = document.querySelector('.stage'), wanted = ''
  document.querySelectorAll('.look').forEach(function (btn) {
    var name = btn.dataset.look, src = '/about/mushaf/' + name + '.webp'
    btn.addEventListener('pointerenter', function () { new Image().src = src }) // on its way before the press
    btn.addEventListener('click', function () {
      if (wanted === name || (!wanted && btn.getAttribute('aria-pressed') === 'true')) return
      wanted = name
      document.querySelectorAll('.look').forEach(function (b) { b.setAttribute('aria-pressed', String(b === btn)) })
      var img = new Image(1300, 985)
      img.alt = 'صفحة من سورة الرحمن كما تظهر في المصحف باللون: ' + btn.textContent.trim()
      img.className = 'new'
      img.onload = function () {
        if (wanted !== name) return // another was pressed meanwhile
        var old = stage.querySelectorAll('img')
        stage.dataset.look = name
        stage.appendChild(img)
        setTimeout(function () { old.forEach(function (o) { o.remove() }) }, 500)
      }
      img.onerror = function () { if (wanted === name) wanted = '-' } // the picture before it stays, and a press tries again
      img.src = src
    })
  })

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

  // The report form. What was written stays in it until it has been sent.
  var report = document.querySelector('.report')
  if (report) {
    var said = report.querySelector('.r-say'), send = report.querySelector('.btn'), fields = [report.elements.title, report.elements.text]
    var say = function (text, bad) { said.textContent = text; said.classList.toggle('bad', !!bad) }
    fields.forEach(function (f) { f.addEventListener('input', function () { f.removeAttribute('aria-invalid'); say('') }) })
    report.addEventListener('submit', function (e) {
      e.preventDefault()
      if (send.disabled) return
      var empty = fields.filter(function (f) { return !f.value.trim() })
      fields.forEach(function (f) { if (empty.indexOf(f) < 0) f.removeAttribute('aria-invalid'); else f.setAttribute('aria-invalid', 'true') })
      if (empty.length) { say('اكتب عنوان الخطأ وتفاصيله.', true); empty[0].focus(); return }
      send.disabled = true
      say('جارٍ الإرسال…')
      fetch('/api/report', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: fields[0].value, text: fields[1].value, site: report.elements.site.value }),
      }).then(function (r) {
        if (!r.ok) throw r.status
        report.reset()
        say('وصل بلاغك، جزاك الله خيرًا.')
      }).catch(function (why) {
        say(why === 429 ? 'أرسلت بلاغات كثيرة اليوم. حاول غدًا.' : 'تعذّر الإرسال، وما كتبته باقٍ هنا. حاول مرة أخرى.', true)
      }).then(function () { send.disabled = false })
    })
  }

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
