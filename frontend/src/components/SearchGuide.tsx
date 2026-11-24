// "How do I find…?" guide: every search feature as a goal, where to go, what to type, and a runnable example.
export type GuideAction =
  | { tab: 'words'; mode: 'text' | 'words' | 'root'; q: string; whole?: boolean; exact?: boolean; near?: number; scope?: string }
  | { tab: 'count'; q: string; script?: 'u' | 'i'; fold?: boolean; sort?: '' | 'count'; scope?: string }
  | { tab: 'stats'; scope?: string }

type Ex = { label: string; act: GuideAction; note?: string }
type Item = { goal: string; how: React.ReactNode; ex?: Ex[] }
type Section = { title: string; where: string; icon: string; items: Item[] }

const W = (q: string, mode: 'text' | 'words' | 'root' = 'text', more: Partial<Extract<GuideAction, { tab: 'words' }>> = {}): GuideAction => ({ tab: 'words', mode, q, ...more })
const K = (q: string, more: Partial<Extract<GuideAction, { tab: 'count' }>> = {}): GuideAction => ({ tab: 'count', q, script: 'u', ...more })

const k = (s: string) => <kbd className="rounded-md border border-line bg-bg px-1.5 py-0.5 font-quran text-[0.95em] text-ink">{s}</kbd>
const b = (s: string) => <b className="font-medium text-accent">{s}</b>

const SECTIONS: Section[] = [
  {
    title: 'أدوّر على كلمة أو حروف', where: 'بحث الكلمات ← نص متتالي', icon: 'M11 18a7 7 0 100-14 7 7 0 000 14zM20 20l-3.5-3.5',
    items: [
      { goal: 'كلمة ذُكرت كام مرة؟', how: <>اكتب الكلمة بس. هتطلع كل الأماكن اللي فيها الحروف دي، حتى مع "و" أو "ل" أو "ب" قبلها (وموسى، لموسى). وتحت الرقم هتلاقي كل الصيغ اللي ظهرت فيها.</>, ex: [{ label: 'موسى', act: W('موسى'), note: '١٣٦ مرة' }, { label: 'الدنيا', act: W('الدنيا'), note: '١١٥ مرة' }] },
      { goal: 'عايز أشيل صيغة من العدّ', how: <>بعد البحث، شيل علامة ✓ من جنب الصيغة اللي مش عايزها (مثلًا {k('ياموسى')}) والرقم هيتحسب من غيرها. تقدر كمان تعمل {b('تحديد الكل')} أو {b('إلغاء الكل')}. ولو عايز تبحث عن صيغة لوحدها، دوس 🔍 جنبها.</>, ex: [{ label: 'موسى ← وشيل ياموسى', act: W('موسى') }] },
      { goal: 'حروف جوه كلمة أطول', how: <>اكتب الحروف وبس، وهيدوّر عليها في أي مكان جوه الكلمات.</>, ex: [{ label: 'واه', act: W('واه'), note: 'يجيب فسوّاها' }] },
      { goal: 'جملة بنفس ترتيب الحروف بالظبط', how: <>اكتب الجملة زي ما هي. الحروف لازم تيجي ورا بعض بنفس الترتيب، حتى لو بتعدّي من كلمة للي بعدها.</>, ex: [{ label: 'واذ اخذنا ميثاقكم', act: W('واذ اخذنا ميثاقكم'), note: '٣ آيات' }, { label: 'رب العالمين', act: W('رب العالمين') }] },
      { goal: 'الكلمة لوحدها (مش جزء من كلمة أطول)', how: <>حط {b('مسافة قبلها وبعدها')}. المسافة معناها "حد كلمة"، وأول الآية وآخرها بيتحسبوا حد كلمة كمان.</>, ex: [{ label: '" قل "', act: W(' قل ') }] },
      { goal: 'لازم أكتب التشكيل أو الهمزات صح؟', how: <>لأ. التشكيل بيتشال، و{k('أ إ آ ٱ')} = {k('ا')}، و{k('ى')} = {k('ي')}، و{k('ة')} = {k('ه')}. الهمزة على الواو أو الياء (ؤ، ئ) بتفضل حرف مختلف، عشان "يوم" ماتجيبش "يؤمنون". ولو كتبت برسم المصحف (زي الصلوة) هيلاقيها برضه.</>, ex: [{ label: 'الارض', act: W('الارض') }, { label: 'الصلوة', act: W('الصلوة') }] },
    ],
  },
  {
    title: 'كلمتين أو أكتر في نفس الآية', where: 'بحث الكلمات ← كلمات في نفس الآية', icon: 'M4 7h16M4 12h10M4 17h7',
    items: [
      { goal: 'الكلمتين موجودين في نفس الآية', how: <>اكتبهم وبينهم مسافة. ولكل كلمة هيقولك اتذكرت كام مرة، وكام مرة جت مع الباقيين.</>, ex: [{ label: 'موسى فرعون', act: W('موسى فرعون', 'words') }, { label: 'الصلاة الزكاة', act: W('الصلاة الزكاة', 'words') }] },
      { goal: 'كلمة من غير كلمة تانية', how: <>حط {k('-')} قبل الكلمة اللي مش عايزها.</>, ex: [{ label: 'موسى -فرعون', act: W('موسى -فرعون', 'words') }] },
      { goal: 'أي كلمة فيهم (واحدة أو أكتر)', how: <>افصل بينهم بـ {k('|')}.</>, ex: [{ label: 'عيسى|مريم', act: W('عيسى|مريم', 'words') }] },
      { goal: 'كلمات ورا بعض بالظبط', how: <>حط العبارة بين علامتين تنصيص {k('"…"')}.</>, ex: [{ label: '"قال رب"', act: W('"قال رب"', 'words') }] },
      { goal: 'الكلمتين قريبين من بعض', how: <>اختار من القايمة {b('متقاربة خلال N كلمات')} بدل "في أي مكان من الآية".</>, ex: [{ label: 'الله غفور (خلال كلمة)', act: W('الله غفور', 'words', { near: 1 }) }, { label: 'سميع عليم', act: W('سميع عليم', 'words', { near: 1 }) }] },
      { goal: 'كلمات بتبدأ أو بتنتهي بحروف معينة', how: <>استخدم {k('*')}: {k('مسلم*')} للي بتبدأ بـ "مسلم"، و{k('*ون')} للي بتنتهي بـ "ون"، و{k('*كتاب*')} للي فيها "كتاب" في أي مكان.</>, ex: [{ label: 'مسلم*', act: W('مسلم*', 'words') }, { label: '*كتاب*', act: W('*كتاب*', 'words') }] },
      { goal: 'الكلمة بالظبط (من غير ما تكون جزء من كلمة أطول)', how: <>فعّل {b('كلمة كاملة فقط')}. "موسى" هتجيب "موسى" و"وموسى" (الواو مش من الكلمة) بس مش "ياموسى".</>, ex: [{ label: 'موسى كلمة كاملة', act: W('موسى', 'words', { whole: true }) }] },
      { goal: 'مش متأكد من الكتابة', how: <>حط {k('~')} بعد الكلمة عشان يجيب الكلمات القريبة منها في الكتابة. ولو مفيش نتايج، هيقولك {b('هل تقصد…؟')}.</>, ex: [{ label: 'صبر~', act: W('صبر~', 'words') }, { label: 'موسا', act: W('موسا') }] },
      { goal: 'بتشكيل معيّن بالظبط', how: <>فعّل {b('مطابقة التشكيل')} واكتب الكلمة بتشكيلها.</>, ex: [{ label: 'مُوسَىٰ', act: W('مُوسَىٰ', 'words', { exact: true, whole: true }) }] },
    ],
  },
  {
    title: 'كل الكلمات اللي من نفس الأصل', where: 'بحث الكلمات ← الجذر، أو اكتب جذر: / أصل:', icon: 'M12 3v18M12 8l-5-4M12 8l5-4M12 14l-6-3M12 14l6-3',
    items: [
      { goal: 'كل الكلمات المشتقة من جذر', how: <>اختار وضع {b('الجذر')} واكتب الجذر بحروفه (رحم، علم، قول). هيجيب الرحمن والرحيم ورحمة وارحم… وكل كلمة متعدّة لوحدها.</>, ex: [{ label: 'رحم', act: W('رحم', 'root'), note: '٣٣٩ مرة' }, { label: 'صبر', act: W('صبر', 'root') }] },
      { goal: 'كل صيغ كلمة واحدة (الأصل الصرفي)', how: <>اكتب {k('أصل:')} قبل الكلمة. ده أدق من الحروف: {k('أصل:الله')} بيعدّ لفظ الجلالة بس (الله، لله، بالله، تالله)، لكن البحث بالحروف "الله" بيجيب كمان "اللهم".</>, ex: [{ label: 'أصل:الله', act: W('أصل:الله', 'words'), note: '٢٦٩٩' }, { label: 'أصل:موسى', act: W('أصل:موسى', 'words') }] },
      { goal: 'كلمتين ليهم نفس الحروف بمعنى مختلف', how: <>لو الأصل ليه أكتر من معنى، هيطلعلك اختيارات (مثلًا "عاد" قوم هود، و"عادَ" بمعنى رجع). دوس على المعنى اللي عايزه.</>, ex: [{ label: 'أصل:عاد', act: W('أصل:عاد', 'words') }] },
      { goal: 'جذرين في نفس الآية', how: <>اكتب الاتنين في وضع الجذر، أو {k('جذر:صبر جذر:صلو')} في "كلمات في نفس الآية".</>, ex: [{ label: 'جذر:صبر جذر:صلو', act: W('جذر:صبر جذر:صلو', 'words') }] },
    ],
  },
  {
    title: 'أحصر البحث في سورة أو جزء', where: 'أي تاب ← القايمة جنب أوضاع البحث', icon: 'M4 4h16v16H4zM4 10h16M10 4v16',
    items: [
      { goal: 'البحث في سورة أو جزء أو حزب بس', how: <>من القايمة اختار {b('سورة')} أو {b('جزء')} أو {b('حزب')}، وبعدين اختار رقمه. الأرقام والإحصائيات كلها هتتحسب جوه النطاق ده بس.</>, ex: [{ label: 'موسى في سورة طه', act: W('موسى', 'text', { scope: 'surah:20' }) }, { label: 'الله في جزء عمّ', act: W('الله', 'text', { scope: 'juz:30' }) }] },
      { goal: 'من الرسم البياني', how: <>تحت النتايج فيه {b('التوزيع على السور')}. دوس على أي عمود عشان تحصر البحث في السورة دي، وفيه زرار بيبدّل بين عدد المرات وعدد الآيات.</> },
    ],
  },
  {
    title: 'أعدّ الحروف', where: 'عدّ الحروف والنصوص', icon: 'M5 20V10M12 20V4M19 20v-7',
    items: [
      { goal: 'حرف معيّن اتكتب كام مرة؟', how: <>دوس على الحرف من الكيبورد أو اكتبه. للأرقام المشهورة استخدم {b('رسم المصحف')} من غير توحيد أشكال الحروف، لأن العدّ بيختلف حسب طريقة الكتابة.</>, ex: [{ label: 'ق في سورة ق', act: K('ق', { scope: 'surah:50' }), note: '٥٧' }, { label: 'ن في سورة القلم', act: K('ن', { scope: 'surah:68' }) }] },
      { goal: 'أكتر من حرف أو كلمة', how: <>اكتب الحروف، وهيعدّ كل مرة جت فيها، حتى لو المرات متداخلة في بعض.</>, ex: [{ label: 'الله (إملاء حديث)', act: K('الله', { script: 'i', fold: true }) }] },
      { goal: 'الإملاء الحديث أو أشكال الحروف موحّدة', how: <>اختار {b('الإملاء الحديث')}، أو فعّل {b('توحيد أشكال الحروف')} عشان أ وإ وآ يتعدّوا ا.</>, ex: [{ label: 'ا في الفاتحة (موحّد)', act: K('ا', { scope: 'surah:1', fold: true }) }] },
      { goal: 'أنهي آية فيها الحرف ده أكتر؟', how: <>اختار {b('الأكثر تكرارًا أولًا')} من قايمة الترتيب.</>, ex: [{ label: 'ق: الأكثر أولًا', act: K('ق', { sort: 'count' }), note: 'البقرة ٢٤٦' }] },
    ],
  },
  {
    title: 'إحصائيات عامة', where: 'إحصائيات', icon: 'M4 19h16M7 16V9M12 16V5M17 16v-4',
    items: [
      { goal: 'عدد الكلمات والحروف وأطول الكلمات', how: <>تاب {b('إحصائيات')} بيعرض: عدد الآيات والكلمات والحروف، أطول الكلمات (من غير و/ف)، أكتر الجذور والكلمات تكرارًا، وتكرار كل حرف. وكل حاجة فيه تقدر تدوس عليها وتبحث عنها.</>, ex: [{ label: 'القرآن كله', act: { tab: 'stats' } }, { label: 'سورة البقرة', act: { tab: 'stats', scope: 'surah:2' } }] },
    ],
  },
]

const READER = [
  ['بحث وأنا بقرأ', <>دوس 🔍 فوق أو {k('Ctrl/⌘ + F')}. هيوديك لأقرب نتيجة بعد مكانك، ويقولك قبلها كام وبعدها كام. {k('Enter')} للتالية، و{k('Shift + Enter')} للسابقة، وزرار القايمة بيعرض كل النتايج.</>],
  ['أسمع تلاوة بصوت شيخ', <>دوس 🎧 فوق. اختار القارئ (٢٠ قارئ) ومن آية كام في سورة كام لحد آية كام في سورة كام، أو اكتب جملة زي {k('شغّل من البقرة ٢٥٥ لحد ٢٥٧ بصوت العفاسي')}. الآية اللي بتتقري بتنوّر، والصفحة بتقلب لوحدها. تقدر تكرر كل آية أو تعيد المدى كله.</>],
  ['تفسير الصفحة', <>زرار 📖 فوق بيفتح تفسير الصفحة كلها جنب المصحف، وبيتغيّر لوحده وانت بتقلّب. تختار التفسير من فوق اللوحة.</>],
  ['تفسير آية ومعاني كلماتها', <>دوس على رقم الآية ← {b('التفسير ومعاني الكلمات')}. تختار بين ٧ تفاسير (الميسّر، السعدي، ابن كثير، الطبري، القرطبي، البغوي، الوسيط) وتتنقل بين الآيات بالأسهم. ووقّف الماوس على أي كلمة غريبة في المصحف يظهر معناها.</>],
  ['أسمع نطق كلمة', <>دوس على أي كلمة في المصحف وهتتنطق لوحدها بنطق واضح.</>],
  ['ملاحظة على آية', <>دوس على رقم الآية ← ملاحظة، أو كليك يمين على أي كلمة (ضغطة مطوّلة على الموبايل). الملاحظات كلها في زرار ☰ ← الملاحظات.</>],
  ['أروح لسورة بسرعة', <>زرار ☰ فوق بيفتح قايمة بكل السور والأجزاء.</>],
  ['أسمّع وأختبر حفظي', <>زرار العين المشطوبة فوق بيخفي كلمات الصفحة. {k('مسافة')} بتكشف الكلمة التالية، وفيه زراير لكشف السطر أو الصفحة. دوس على كلمة ظاهرة غلطت فيها مرة تتعلّم خطأ، ومرتين تتعلّم تردد. وبعد ما تخلص قيّم الصفحة (نسيت، صعب، جيد، ممتاز)، وهي هتتجدول للمراجعة.</>],
  ['أعرف أراجع إيه النهارده', <>صفحة {b("الحفظ والمراجعة")} من الشريط اللي فوق فيها: الصفحات اللي عليها الدور، وخريطة الـ٦٠٤ صفحة، وأخطاءك. واختبار {b("أكمل الآية")}: تختار السور ومن آية كام لكام، وتسمّع بالتسلسل أو عشوائي.</>],
  ['آيات شبه بعض', <>صفحة {b('المتشابهات')} من الفهرس بتعرض الآيات المتقاربة في ألفاظها، ومواضع الاختلاف بينها ملوّنة.</>],
] as const

const WHY = [
  ['"الله" بالحروف ٢٥٥٧، وبالأصل ٢٦٩٩', 'البحث بالحروف بيدوّر على تتابع الحروف "الله"، و"لله" مفيهاش التتابع ده. أما الأصل الصرفي فبيعدّ لفظ الجلالة بكل أشكاله.'],
  ['جذر "يوم" ٤٧٥، وفي corpus.quran.com ٤٠٥', 'الفرق هو "يومئذ" (٧٠ مرة). إحنا وموقع tanzil بنحسبها على جذر يوم، والـ corpus لأ.'],
  ['"بسم الله الرحمن الرحيم" مرتين بس', 'البسملة اللي في أول السور مش آية مرقّمة (ما عدا الفاتحة)، فبتظهر في الفاتحة ١ والنمل ٣٠ بس.'],
  ['الأرقام المشهورة زي "يوم ٣٦٥"', 'دي بتعدّ صيغ مختارة بطرق مختلفة. استخدم الإعدادات اللي تناسب طريقة العدّ اللي انت عايزها.'],
] as const

export default function SearchGuide({ run }: { run: (a: GuideAction) => void }) {
  const card = 'rounded-2xl border border-line bg-bg-2/70'
  return (
    <div className="space-y-5">
      <div className={`${card} p-5 text-sm leading-relaxed`}>
        <h2 className="mb-1 text-base font-medium">إزاي تطلّع اللي انت عايزه</h2>
        <p className="text-muted">كل جزء تحت فيه حاجة ممكن تكون عايز تعرفها، وتعملها منين، وتكتب إيه. دوس على أي مثال {b('جرّب ←')} وهيشتغل على طول.</p>
      </div>

      {SECTIONS.map(sec => (
        <section key={sec.title} className={card}>
          <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3.5">
            <h3 className="flex items-center gap-2.5 font-medium">
              <span className="grid size-8 place-items-center rounded-lg bg-accent-soft text-accent">
                <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={sec.icon} /></svg>
              </span>
              {sec.title}
            </h3>
            <span className="rounded-full border border-line px-2.5 py-0.5 text-[11px] text-muted">{sec.where}</span>
          </header>
          <div className="divide-y divide-line">
            {sec.items.map(it => (
              <div key={it.goal} className="grid gap-2 px-5 py-3.5 sm:grid-cols-[200px_1fr] sm:gap-5">
                <div className="text-sm font-medium">{it.goal}</div>
                <div className="text-sm leading-relaxed text-ink/85">
                  {it.how}
                  {it.ex && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {it.ex.map(e => (
                        <button key={e.label} onClick={() => run(e.act)}
                          className="group inline-flex items-center gap-1.5 rounded-full border border-accent/30 bg-accent-soft/50 py-1 pr-3 pl-2 text-xs transition hover:border-accent hover:bg-accent-soft">
                          <span className="text-[10px] text-accent">جرّب</span>
                          <span className="font-quran text-base leading-none">{e.label}</span>
                          {e.note && <span className="text-[10px] text-muted">({e.note})</span>}
                          <span className="text-accent transition group-hover:-translate-x-0.5">←</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      ))}

      <section className={card}>
        <header className="border-b border-line px-5 py-3.5 font-medium">وانت بتقرأ في المصحف</header>
        <div className="divide-y divide-line">
          {READER.map(([g, h]) => (
            <div key={g} className="grid gap-2 px-5 py-3.5 text-sm sm:grid-cols-[200px_1fr] sm:gap-5">
              <div className="font-medium">{g}</div><div className="leading-relaxed text-ink/85">{h}</div>
            </div>
          ))}
        </div>
      </section>

      <section className={card}>
        <header className="border-b border-line px-5 py-3.5 font-medium">ليه الرقم مختلف عن مواقع تانية؟</header>
        <div className="divide-y divide-line">
          {WHY.map(([g, h]) => (
            <div key={g} className="grid gap-2 px-5 py-3.5 text-sm sm:grid-cols-[200px_1fr] sm:gap-5">
              <div className="font-medium">{g}</div><div className="leading-relaxed text-muted">{h}</div>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}
