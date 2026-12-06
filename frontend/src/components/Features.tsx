import Credit from './Credit'
import TopNav from './TopNav'
import { APK_URL, IN_APP, countDownload } from '../app'
import { FEATURE_IDS, allOn, setAll, setFeature, useFeatures, type FeatureId } from '../features'

// Every feature in one place: what it does, how to use it, where to find it, and its on/off switch.
// id: the switch (cards can share one); basic: always on; neither: information only.
type F = { title: string; what: string; how: React.ReactNode; where: string; go?: { label: string; hash: string }; id?: FeatureId; basic?: boolean; appOnly?: boolean; webOnly?: boolean }
type Group = { name: string; d: string; items: F[] }

const k = (t: string) => <kbd className="rounded-md border border-line bg-bg px-1.5 py-0.5 font-sans text-[11px]">{t}</kbd>
const READ = '#/surah/2/2'

const GROUPS: Group[] = [
  {
    name: 'القراءة', d: 'M12 6c-2-1.5-5-2-8-2v14c3 0 6 .5 8 2 2-1.5 5-2 8-2V4c-3 0-6 .5-8 2zm0 0v14',
    items: [
      { basic: true, title: 'افتح سورة أو جزء أو صفحة', what: 'المصحف بخط مصحف المدينة، صفحة بصفحة زي المطبوع. وانت بتقرا تقدر تروح لأي سورة أو جزء، و«تابع القراءة» بيرجّعك لآخر مكان.', how: <>من صفحة <b>المصحف</b> دوس على أي سورة، أو اكتب في الخانة اللي فوق: «الكهف»، «جزء ٣٠»، «صفحة ٥٠». وجوه المصحف زرار {k('السور')}.</>, where: 'المصحف (الصفحة الرئيسية)', go: { label: 'افتح المصحف', hash: '#/' } },
      { id: 'horizontal', title: 'عرض رأسي أو أفقي', what: 'تقرا الصفحات تحت بعض بالتمرير (فوق وتحت)، أو بالسحب يمين وشمال (صفحة واحدة على الموبايل، وصفحتين جنب بعض على الشاشات الكبيرة).', how: <>فوق على الشمال: {k('رأسي')} / {k('أفقي')} (أو من قائمة العرض على الموبايل). في العرض الأفقي اسحب الصفحة يمين أو شمال أو استخدم الأسهم {k('←')} {k('→')}.</>, where: 'جوه المصحف، الشريط اللي فوق', go: { label: 'جرّب', hash: READ } },
      { basic: true, title: 'تكبير الخط', what: 'يكبّر الآيات لحد ٢٥٠٪ ويعيد ترتيب السطور عشان القراءة تبقى مريحة.', how: <>زرارين {k('أ−')} {k('أ+')} فوق، أو زرار {k('الخط')} على الموبايل.</>, where: 'جوه المصحف، الشريط اللي فوق' },
      { id: 'display', title: 'اختار المصحف اللي حافظ منه', what: 'الخط الأميري، مصحف المدينة ١٤٠٥هـ، مصحف المدينة ١٤٢٢هـ، أو مصحف التجويد الملوّن — بخطوط مجمع الملك فهد وترتيب سطورها.', how: <>زرار {k('العرض')} (أو {k('الخط')} على الموبايل) ← المصحف.</>, where: 'جوه المصحف، الشريط اللي فوق', go: { label: 'جرّب', hash: READ } },
      { id: 'display', title: 'ألوان الصفحة', what: 'ثيمات جاهزة (داكن، أسود تمامًا، ليلي، فاتح، كريمي، أبيض، أخضر)، أو اختار لون الصفحة ولون الكلام بنفسك، وارجع للافتراضي بضغطة.', how: <>زرار {k('العرض')} ← الألوان.</>, where: 'جوه المصحف، الشريط اللي فوق' },
      { id: 'marks', title: 'الفواصل', what: 'علامات بأسماء وألوان على مزاجك (ورد، ختمة، مراجعة…)، من غير حد أقصى، وكل فاصل بتنقله مع قراءتك.', how: <>دوس على رقم الآية ← {k('فاصل جديد هنا')} أو انقل فاصل موجود. كلها في أيقونة {k('علاماتي')} فوق.</>, where: 'جوه المصحف' },
      { id: 'marks', title: 'تمييز الآيات بالألوان', what: 'تلوّن أي عدد من الآيات بأي لون، وتضيف ألوانك الخاصة.', how: <>دوس على رقم الآية ← التمييز واختار لون. كلها في أيقونة {k('علاماتي')} فوق، وتقدر تفلترها باللون.</>, where: 'جوه المصحف' },
      { id: 'bookmark', title: 'علامة حفظ الصفحة', what: 'تحط علامة مكان ما وقفت (بتظهر شريطة على الصفحة)، وتلاقي كل علاماتك في الصفحة الرئيسية.', how: <>زرار {k('علامة')} فوق يحفظ الصفحة، وتبويب «العلامات» في الصفحة الرئيسية.</>, where: 'جوه المصحف، الشريط اللي فوق' },
    ],
  },
  {
    name: 'الاستماع', d: 'M4 14v-2a8 8 0 0116 0v2M4 14a2 2 0 012-2h1v7H6a2 2 0 01-2-2zM20 14a2 2 0 00-2-2h-1v7h1a2 2 0 002-2z',
    items: [
      { id: 'wordAudio', title: 'نطق أي كلمة', what: 'تسمع الكلمة لوحدها بنطق واضح.', how: 'دوس على الكلمة في المصحف. ولو فيه تلاوة شغالة، بتقف لحد ما الكلمة تخلص وبعدين تكمّل.', where: 'جوه المصحف', go: { label: 'جرّب', hash: READ } },
      { id: 'recitation', title: 'تلاوة بصوت ٢٠ قارئ', what: 'العفاسي، الدوسري، الحصري، المنشاوي، عبد الباسط، وغيرهم. الآية اللي بتتقري بتنوّر والصفحة بتقلب لوحدها، والآيات ورا بعض من غير تقطيع.', how: <>زرار {k('استماع')}، واختار من آية لآية والقارئ، أو اكتب جملة: «الدوسري البقرة من ١ لـ ٥»، «جزء عم بصوت المنشاوي»، «آية الكرسي ٣ مرات».</>, where: 'جوه المصحف، الشريط اللي فوق', go: { label: 'جرّب', hash: READ } },
      { id: 'recitation', title: 'استمع من آية معيّنة', what: 'تبدأ التلاوة من الآية اللي انت عندها لآخر السورة.', how: <>دوس على رقم الآية ← {k('استمع من هنا')}.</>, where: 'جوه المصحف' },
    ],
  },
  {
    name: 'التفسير والمعاني', d: 'M4 5a2 2 0 012-2h13v16H6a2 2 0 00-2 2zM4 19V5M8 7h7M8 11h5',
    items: [
      { id: 'tafsir', title: 'لوحة التفسير', what: '٧ تفاسير (الميسّر، السعدي، ابن كثير، الطبري، القرطبي، البغوي، الوسيط)، وأسباب النزول، وغريب القرآن، لأي آية، وتنقل بين الآيات بالأسهم.', how: <>زرار {k('التفسير')} فوق، أو دوس على رقم الآية. اسحب حافة اللوحة عشان تكبّرها أو تصغّرها.</>, where: 'جوه المصحف', go: { label: 'جرّب', hash: READ } },
      { title: 'خيارات الآية', what: 'تفسير، أسباب النزول، غريب الكلمات، استماع، ملاحظة، نسخ، فاصل، وتمييز بالألوان. بتظهر لما تفعّل التفسير أو التلاوة أو الملاحظات أو الفواصل، وفيها اللي مفعّل بس.', how: <>دوس على رقم الآية، أو ظلّل جزء منها، أو اضغط ضغطة طويلة على أي كلمة (كليك يمين على الكمبيوتر).</>, where: 'جوه المصحف' },
      { id: 'tafsir', title: 'أسباب النزول', what: 'سبب نزول الآية من «أسباب النزول» للواحدي و«المحرر في أسباب النزول».', how: <>دوس على رقم الآية ← {k('أسباب النزول')}.</>, where: 'جوه المصحف' },
      { id: 'tafsir', title: 'غريب القرآن لحسنين مخلوف', what: 'معاني الكلمات من «كلمات القرآن تفسير وبيان» لحسنين مخلوف، ومعاه ٣ كتب غريب تانية تختار منها.', how: <>دوس على رقم الآية ← {k('غريب الكلمات')}.</>, where: 'جوه المصحف' },
    ],
  },
  {
    name: 'البحث', d: 'M11 18a7 7 0 100-14 7 7 0 000 14zM20 20l-3.5-3.5',
    items: [
      { id: 'find', title: 'بحث وانت بتقرا', what: 'يلاقي الكلمة في المصحف كله، ويوديك لأقرب نتيجة بعد مكانك، ويقولك قبلها كام وبعدها كام.', how: <>زرار {k('بحث')} أو {k('Ctrl/⌘ + F')}، و{k('Enter')} للنتيجة التالية.</>, where: 'جوه المصحف' },
      { id: 'search', title: 'البحث المتقدم وعدّ الكلمات', what: 'كلمة ظهرت كام مرة، بكل أشكالها أو بالجذر، كلمتين في نفس الآية، عدّ الحروف، وإحصائيات لكل سورة.', how: <>من صفحة {k('البحث')}. فيها تبويب «الدليل» بيشرح كل خاصية بأمثلة تدوس عليها.</>, where: 'صفحة البحث', go: { label: 'افتح البحث', hash: '#/search' } },
    ],
  },
  {
    name: 'الحفظ والمراجعة', d: 'M4 19V6a2 2 0 012-2h12v15H6a2 2 0 00-2 2zM9 9l2 2 4-4',
    items: [
      { id: 'hifzTest', title: 'اختبار الحفظ على الصفحة', what: 'الكلمات بتستخبى وانت تسمّع، وتكشف كلمة أو سطر أو آية، وتبدأ من الآية اللي عايزها. تعلّم الكلمة اللي غلطت فيها وتقيّم الصفحة.', how: <>زرار {k('تسميع')} فوق. {k('مسافة')} تكشف اللي بعده. دوس على كلمة ظاهرة مرة = خطأ، مرتين = تردد.</>, where: 'جوه المصحف، الشريط اللي فوق', go: { label: 'جرّب', hash: READ } },
      { id: 'hifzPage', title: 'جدول المراجعة', what: 'كل صفحة قيّمتها بيتحدد لها ميعاد مراجعة (تكرار متباعد)، وخريطة للـ٦٠٤ صفحة بقوة حفظك، وقايمة أخطائك.', how: 'قيّم الصفحة بعد التسميع (نسيت / صعب / جيد / ممتاز)، وارجع للصفحة دي كل يوم.', where: 'صفحة الحفظ والمراجعة', go: { label: 'افتحها', hash: '#/hifz' } },
      { id: 'recite', title: 'تسميع الآيات (أكمل الآية)', what: 'تظهرلك آية وانت تسمّع اللي بعدها. تختار النطاق: أجزاء أو أحزاب أو سورة من آية لآية، وتجمع أكتر من نطاق مع بعض.', how: <>اختار النطاق، وابدأ بآية عشوائية أو من آية معيّنة. {k('مسافة')} تكشف الآية، وأزرار السابقة والتالية والعشوائية تنقلك. آخر ٢٠ آية في السجل تحت.</>, where: 'صفحة تسميع الآيات', go: { label: 'افتحها', hash: '#/recite' } },
    ],
  },
  {
    name: 'المتشابهات', d: 'M4 7h10M4 12h16M4 17h10M18 5l2 2-2 2',
    items: [
      { id: 'similar', title: 'الآيات المتشابهة', what: 'الآيات اللي ألفاظها قريبة جدًا من بعض، وكلمات الاختلاف ملوّنة. ١٣٤٢ زوج في القرآن كله.', how: 'اختار السورة، أو «الأشد تشابهًا». حط علامة «وقفت هنا» على أي آية وارجعلها بعدين.', where: 'صفحة المتشابهات', go: { label: 'افتحها', hash: '#/similar' } },
    ],
  },
  {
    name: 'تطبيق أندرويد', d: 'M7 2h10a2 2 0 012 2v16a2 2 0 01-2 2H7a2 2 0 01-2-2V4a2 2 0 012-2zM11 18h2',
    items: [
      { webOnly: true, title: 'نزّل التطبيق', what: 'نفس الموقع كتطبيق على الموبايل، بيلف مع الشاشة وبيتحدّث لوحده.', how: <>زرار {k('تحميل التطبيق')} فوق، وبعدين افتح الملف ووافق على التثبيت من مصادر غير معروفة.</>, where: 'الشريط اللي فوق في كل الصفحات', go: { label: 'تحميل', hash: APK_URL } },
      { id: 'downloads', appOnly: true, title: 'التنزيلات', what: 'تنزّل صوت التلاوة وخطوط المصاحف والتفاسير على الموبايل عشان تشتغل من غير نت.', how: <>صفحة {k('التنزيلات')} في الشريط اللي فوق.</>, where: 'الشريط اللي فوق', go: { label: 'افتحها', hash: '#/downloads' } },
    ],
  },
  {
    name: 'الملاحظات', d: 'M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4',
    items: [
      { id: 'notes', title: 'ملاحظة على آية', what: 'تكتب ملاحظتك على أي آية، وعلامة صغيرة بتفضل جنب رقمها.', how: <>دوس على رقم الآية ← {k('ملاحظة')}. كلها في {k('السور')} ← الملاحظات.</>, where: 'جوه المصحف' },
    ],
  },
]

function Switch({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)}
      className={`relative h-7 w-12 shrink-0 rounded-full border transition ${on ? 'border-accent bg-accent' : 'border-line bg-bg'}`}>
      <span className={`absolute top-0.5 size-[22px] rounded-full shadow transition-all ${on ? 'left-0.5 bg-bg' : 'left-[calc(100%-24px)] bg-muted'}`} />
    </button>
  )
}

const shown = (f: F) => !(f.appOnly && !('QuraanAudio' in window)) && !(f.webOnly && IN_APP)

export default function Features({ theme, onToggleTheme }: { theme: 'dark' | 'light'; onToggleTheme: () => void }) {
  const on = useFeatures()
  const all = allOn(on)
  const count = FEATURE_IDS.filter(id => on[id]).length
  return (
    <div className="scroll-thin h-full overflow-y-auto">
      <div className="mx-auto max-w-5xl px-4 pb-16 sm:px-8">
        <TopNav theme={theme} onToggleTheme={onToggleTheme} />
        <header className="mb-5">
          <h1 className="text-2xl font-semibold">المميزات</h1>
          <p className="mt-1.5 text-sm text-muted">كل ميزة: بتعمل إيه، تستخدمها إزاي، ومكانها فين، وزرار تفتحها أو تقفلها بيه.</p>
        </header>

        {/* why everything starts off, and one switch for all of it */}
        <div className="mb-6 rounded-2xl border border-accent/40 bg-bg-2/80 p-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="min-w-0 flex-1">
              <div className="font-medium">تفعيل كل المميزات</div>
              <div className="text-xs text-muted">مفعّل {count.toLocaleString('ar-EG')} من {FEATURE_IDS.length.toLocaleString('ar-EG')}</div>
            </div>
            <button onClick={() => setAll(!all)}
              className={`shrink-0 rounded-full px-4 py-2 text-sm font-medium transition ${all ? 'border border-line text-muted hover:text-ink' : 'bg-accent text-bg hover:opacity-90'}`}>
              {all ? 'قفل الكل' : 'تفعيل الكل'}
            </button>
          </div>
          <div className="mt-3 border-t border-line/70 pt-3 text-sm leading-relaxed text-muted">
            <div className="mb-1 font-medium text-accent">ليه المميزات مقفولة؟</div>
            <p>
              الموقع فيه مميزات كتير (بحث، تفسير، تلاوة، حفظ، متشابهات…)، وكترها ممكن يلخبط اللي عايز يفتح المصحف ويقرا وبس.
              عشان كده بيبدأ بالبسيط: القراءة وتكبير الخط. وأي ميزة تانية تفتحها لوحدك من هنا لما تحتاجها، أو تفعّل الكل مرة واحدة.
              تقدر تقفلها تاني في أي وقت، واختيارك بيتحفظ على الجهاز ده.
            </p>
          </div>
        </div>

        <div className="scroll-none mb-5 flex gap-2 overflow-x-auto">
          {GROUPS.map(g => <a key={g.name} href={`#/features`} onClick={e => { e.preventDefault(); document.getElementById(`f-${g.name}`)?.scrollIntoView({ behavior: 'smooth' }) }}
            className="shrink-0 rounded-full border border-line px-3 py-1 text-xs text-muted transition hover:border-accent/50 hover:text-accent">{g.name}</a>)}
        </div>

        {GROUPS.map(g => {
          const items = g.items.filter(shown)
          if (!items.length) return null
          return (
            <section key={g.name} id={`f-${g.name}`} className="mb-8 scroll-mt-28">
              <h2 className="mb-3 flex items-center gap-2 font-medium">
                <span className="grid size-8 place-items-center rounded-lg bg-accent-soft text-accent">
                  <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d={g.d} /></svg>
                </span>
                {g.name}
              </h2>
              <div className="grid gap-3 md:grid-cols-2">
                {items.map(f => {
                  const enabled = f.basic || !f.id || on[f.id]
                  return (
                    <article key={f.title} className={`flex flex-col rounded-2xl border bg-bg-2/70 p-4 transition ${f.id && on[f.id] ? 'border-accent/45' : 'border-line'}`}>
                      <div className="flex items-start justify-between gap-3">
                        <h3 className="font-medium">{f.title}</h3>
                        {f.id && <Switch on={on[f.id]} onChange={v => setFeature(f.id!, v)} label={f.title} />}
                        {f.basic && <span className="shrink-0 rounded-full bg-accent-soft px-2.5 py-1 text-[11px] text-accent">أساسية – شغالة دايمًا</span>}
                      </div>
                      <p className="mt-1 text-sm leading-relaxed text-ink/85">{f.what}</p>
                      <p className="mt-2 text-sm leading-relaxed text-muted"><span className="text-accent">إزاي: </span>{f.how}</p>
                      <div className="mt-auto flex items-center justify-between gap-2 pt-3 text-xs">
                        <span className="text-muted">📍 {f.where}</span>
                        {f.go && enabled && <a href={f.go.hash} {...(f.go.hash === APK_URL ? { download: 'quraan.apk', onClick: countDownload } : {})} className="shrink-0 rounded-full bg-accent px-3 py-1 font-medium text-bg transition hover:opacity-90">{f.go.label}</a>}
                      </div>
                    </article>
                  )
                })}
              </div>
            </section>
          )
        })}
        <p className="rounded-2xl border border-line bg-bg-2/50 p-4 text-sm leading-relaxed text-muted">
          🔒 علاماتك وملاحظاتك وجدول حفظك محفوظين في المتصفح ده بس، ومحدش غيرك يقدر يشوفهم. الموقع مجاني ومن غير تسجيل.
        </p>
        <Credit />
      </div>
    </div>
  )
}

// A page that belongs to a switched-off feature: say so, and offer to switch it on right here.
export function FeatureOff({ id, name, theme, onToggleTheme }: { id: FeatureId; name: string; theme: 'dark' | 'light'; onToggleTheme: () => void }) {
  return (
    <div className="scroll-thin h-full overflow-y-auto">
      <div className="mx-auto max-w-5xl px-4 pb-16 sm:px-8">
        <TopNav theme={theme} onToggleTheme={onToggleTheme} />
        <div className="mx-auto mt-16 max-w-md rounded-2xl border border-line bg-bg-2/70 p-6 text-center">
          <h1 className="text-lg font-semibold">«{name}» مقفولة</h1>
          <p className="mt-2 text-sm leading-relaxed text-muted">عشان الموقع يفضل بسيط، المميزات الإضافية بتبدأ مقفولة. تقدر تفتحها دلوقتي، أو تشوف كل المميزات.</p>
          <div className="mt-5 flex justify-center gap-2">
            <button onClick={() => setFeature(id, true)} className="rounded-xl bg-accent px-5 py-2 text-sm font-medium text-bg">فعّلها</button>
            <a href="#/features" className="rounded-xl border border-line px-5 py-2 text-sm text-muted hover:text-ink">كل المميزات</a>
          </div>
        </div>
      </div>
    </div>
  )
}
