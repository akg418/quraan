import { CheckIcon, MenuIcon } from './Icons'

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

const k = (s: string) => <kbd className="inline-block max-w-full rounded-md border border-line bg-bg px-1.5 py-0.5 align-baseline font-quran text-[0.95em] text-ink">{s}</kbd>
const b = (s: string) => <b className="font-medium text-accent">{s}</b>

const SECTIONS: Section[] = [
  {
    title: 'البحث عن كلمة أو حروف', where: 'بحث الكلمات ← نص متتالي', icon: 'M11 18a7 7 0 100-14 7 7 0 000 14zM20 20l-3.5-3.5',
    items: [
      { goal: 'كم مرة ذُكرت كلمة؟', how: <>اكتب الكلمة فقط، وستظهر جميع المواضع التي تحتوي على هذه الحروف، حتى مع «و» أو «ل» أو «ب» قبلها (وموسى، لموسى)، وتحت العدد ستجد جميع الصيغ الواردة.</>, ex: [{ label: 'موسى', act: W('موسى'), note: '١٣٦ مرة' }, { label: 'الدنيا', act: W('الدنيا'), note: '١١٥ مرة' }] },
      { goal: 'استبعاد صيغة من الإحصاء', how: <>بعد البحث، أزل علامة <CheckIcon className="mx-0.5 size-3.5 text-accent" /> من جوار الصيغة التي لا تريدها (مثلًا {k('ياموسى')}) وسيُعاد احتساب العدد دونها. يمكنك أيضًا اختيار {b('تحديد الكل')} أو {b('إلغاء الكل')}، وللبحث عن صيغة منفردة اضغط أيقونة البحث بجانبها.</>, ex: [{ label: 'موسى ← ثم استبعاد ياموسى', act: W('موسى') }] },
      { goal: 'حروف داخل كلمة أطول', how: <>اكتب الحروف مباشرة، وسيبحث عنها المحرك في أي موضع داخل الكلمات.</>, ex: [{ label: 'واه', act: W('واه'), note: 'يُظهر فسوّاها' }] },
      { goal: 'عبارة بترتيب الحروف نفسه تمامًا', how: <>اكتب العبارة كما هي؛ يجب أن تتتابع الحروف بالترتيب نفسه حتى لو امتدّت من كلمة إلى التي تليها.</>, ex: [{ label: 'واذ اخذنا ميثاقكم', act: W('واذ اخذنا ميثاقكم'), note: '٣ آيات' }, { label: 'رب العالمين', act: W('رب العالمين') }] },
      { goal: 'الكلمة مستقلة (ليست جزءًا من كلمة أطول)', how: <>ضع {b('مسافة قبلها وبعدها')}؛ إذ تعني المسافة «حدّ كلمة»، وتُعدّ بداية الآية ونهايتها حدّ كلمة كذلك.</>, ex: [{ label: '" قل "', act: W(' قل ') }] },
      { goal: 'هل يشترط كتابة التشكيل أو الهمزات بدقة؟', how: <>لا؛ يُزال التشكيل تلقائيًا، وتُوحّد {k('أ إ آ ٱ')} إلى {k('ا')}، و{k('ى')} إلى {k('ي')}، و{k('ة')} إلى {k('ه')}. وتبقى الهمزة على الواو أو الياء (ؤ، ئ) حرفًا مستقلًا حتى لا تطابق «يوم» كلمة «يؤمنون». كما يُقبل رسم المصحف (مثل الصلوة).</>, ex: [{ label: 'الارض', act: W('الارض') }, { label: 'الصلوة', act: W('الصلوة') }] },
    ],
  },
  {
    title: 'كلمتان أو أكثر في الآية نفسها', where: 'بحث الكلمات ← كلمات في نفس الآية', icon: 'M4 7h16M4 12h10M4 17h7',
    items: [
      { goal: 'اجتماع كلمتين في آية واحدة', how: <>اكتبهما وبينهما مسافة، وسيعرض لك لكل كلمة عدد ورودها الكلي وعدد ورودها مع باقي الكلمات.</>, ex: [{ label: 'موسى فرعون', act: W('موسى فرعون', 'words') }, { label: 'الصلاة الزكاة', act: W('الصلاة الزكاة', 'words') }] },
      { goal: 'كلمة دون أخرى', how: <>ضع {k('-')} قبل الكلمة التي تريد استبعادها.</>, ex: [{ label: 'موسى -فرعون', act: W('موسى -فرعون', 'words') }] },
      { goal: 'أيّ كلمة منهما (إحداهما أو كلتاهما)', how: <>افصل بينهما بعلامة {k('|')}.</>, ex: [{ label: 'عيسى|مريم', act: W('عيسى|مريم', 'words') }] },
      { goal: 'كلمات متتالية بالترتيب نفسه', how: <>ضع العبارة بين علامتي تنصيص {k('"…"')}.</>, ex: [{ label: '"قال رب"', act: W('"قال رب"', 'words') }] },
      { goal: 'كلمتان متقاربتان', how: <>اختر من القائمة {b('متقاربة خلال N كلمات')} بدلًا من «في أي مكان من الآية».</>, ex: [{ label: 'الله غفور (خلال كلمة)', act: W('الله غفور', 'words', { near: 1 }) }, { label: 'سميع عليم', act: W('سميع عليم', 'words', { near: 1 }) }] },
      { goal: 'كلمات تبدأ أو تنتهي بحروف معيّنة', how: <>استخدم {k('*')}: مثل {k('مسلم*')} لما يبدأ بـ«مسلم»، و{k('*ون')} لما ينتهي بـ«ون»، و{k('*كتاب*')} لما يتضمن «كتاب» في أي موضع.</>, ex: [{ label: 'مسلم*', act: W('مسلم*', 'words') }, { label: '*كتاب*', act: W('*كتاب*', 'words') }] },
      { goal: 'الكلمة كاملة فقط (ليست جزءًا من غيرها)', how: <>فعّل خيار {b('كلمة كاملة فقط')}؛ فتطابق «موسى» كلمتي «موسى» و«وموسى» (لأن الواو حرف عطف)، دون «ياموسى».</>, ex: [{ label: 'موسى كلمة كاملة', act: W('موسى', 'words', { whole: true }) }] },
      { goal: 'البحث التقريبي عند عدم التأكد من الإملاء', how: <>ضع {k('~')} بعد الكلمة لإظهار الكلمات القريبة منها إملائيًا، وعند عدم وجود نتائج سيقترح المحرك {b('هل تقصد…؟')}.</>, ex: [{ label: 'صبر~', act: W('صبر~', 'words') }, { label: 'موسا', act: W('موسا') }] },
      { goal: 'البحث بتشكيل محدّد بدقة', how: <>فعّل خيار {b('مطابقة التشكيل')} واكتب الكلمة مشكّلة.</>, ex: [{ label: 'مُوسَىٰ', act: W('مُوسَىٰ', 'words', { exact: true, whole: true }) }] },
    ],
  },
  {
    title: 'جميع الكلمات من الأصل نفسه', where: 'بحث الكلمات ← الجذر، أو اكتب جذر: / أصل:', icon: 'M12 3v18M12 8l-5-4M12 8l5-4M12 14l-6-3M12 14l6-3',
    items: [
      { goal: 'جميع المشتقات من جذر واحد', how: <>اختر وضع {b('الجذر')} واكتب حروف الجذر (رحم، علم، قول)؛ لتظهر المشتقات مثل الرحمن والرحيم ورحمة وارحم، مع إحصاء كل كلمة على حدة.</>, ex: [{ label: 'رحم', act: W('رحم', 'root'), note: '٣٣٩ مرة' }, { label: 'صبر', act: W('صبر', 'root') }] },
      { goal: 'جميع صيغ كلمة واحدة (الأصل الصرفي)', how: <>اكتب {k('أصل:')} قبل الكلمة؛ وهو أدق من البحث بالحروف، فـ{k('أصل:الله')} يحصي لفظ الجلالة فقط (الله، لله، بالله، تالله)، بخلاف البحث الحرفي الذي يضمّ «اللهم» أيضًا.</>, ex: [{ label: 'أصل:الله', act: W('أصل:الله', 'words'), note: '٢٦٩٩' }, { label: 'أصل:موسى', act: W('أصل:موسى', 'words') }] },
      { goal: 'كلمتان متطابقتان رسمًا ومختلفتان معنى', how: <>إذا كان للأصل أكثر من معنى فستظهر لك الخيارات (مثلًا «عاد» قوم هود، و«عادَ» بمعنى رجع)؛ اضغط على المعنى المطلوب.</>, ex: [{ label: 'أصل:عاد', act: W('أصل:عاد', 'words') }] },
      { goal: 'اجتماع جذرين في آية واحدة', how: <>اكتبهما معًا في وضع الجذر، أو اكتب {k('جذر:صبر جذر:صلو')} في وضع «كلمات في نفس الآية».</>, ex: [{ label: 'جذر:صبر جذر:صلو', act: W('جذر:صبر جذر:صلو', 'words') }] },
    ],
  },
  {
    title: 'حصر البحث في سورة أو جزء', where: 'أي تبويب ← القائمة بجانب أوضاع البحث', icon: 'M4 4h16v16H4zM4 10h16M10 4v16',
    items: [
      { goal: 'البحث داخل سورة أو جزء أو حزب فقط', how: <>اختر من القائمة {b('سورة')} أو {b('جزء')} أو {b('حزب')} ثم حدّد رقمه، وستُحتسب الأرقام والإحصائيات داخل هذا النطاق وحده.</>, ex: [{ label: 'موسى في سورة طه', act: W('موسى', 'text', { scope: 'surah:20' }) }, { label: 'الله في جزء عمّ', act: W('الله', 'text', { scope: 'juz:30' }) }] },
      { goal: 'الحصر من الرسم البياني', how: <>أسفل النتائج يوجد رسم {b('التوزيع على السور')}؛ اضغط على أي عمود لحصر البحث في تلك السورة، مع زر للتبديل بين عدد المرات وعدد الآيات.</> },
    ],
  },
  {
    title: 'إحصاء الحروف', where: 'عدّ الحروف والنصوص', icon: 'M5 20V10M12 20V4M19 20v-7',
    items: [
      { goal: 'كم مرة ورد حرف معيّن؟', how: <>اضغط على الحرف من لوحة الحروف أو اكتبه. وللإحصاءات المشهورة استخدم {b('رسم المصحف')} دون توحيد أشكال الحروف، إذ يختلف العدد بحسب الرسم.</>, ex: [{ label: 'ق في سورة ق', act: K('ق', { scope: 'surah:50' }), note: '٥٧' }, { label: 'ن في سورة القلم', act: K('ن', { scope: 'surah:68' }) }] },
      { goal: 'إحصاء أكثر من حرف أو كلمة', how: <>اكتب الحروف المطلوبة وسيُحصى كل موضع وردت فيه، حتى إن تداخلت المواضع.</>, ex: [{ label: 'الله (إملاء حديث)', act: K('الله', { script: 'i', fold: true }) }] },
      { goal: 'الإملاء الحديث أو توحيد أشكال الحروف', how: <>اختر {b('الإملاء الحديث')} أو فعّل {b('توحيد أشكال الحروف')} لتُحتسب أ وإ وآ حرفًا واحدًا (ا).</>, ex: [{ label: 'ا في الفاتحة (موحّد)', act: K('ا', { scope: 'surah:1', fold: true }) }] },
      { goal: 'أي آية تحتوي على الحرف أكثر؟', how: <>اختر {b('الأكثر تكرارًا أولًا')} من قائمة الترتيب.</>, ex: [{ label: 'ق: الأكثر أولًا', act: K('ق', { sort: 'count' }), note: 'البقرة ٢٤٦' }] },
    ],
  },
  {
    title: 'إحصائيات عامة', where: 'إحصائيات', icon: 'M4 19h16M7 16V9M12 16V5M17 16v-4',
    items: [
      { goal: 'عدد الكلمات والحروف وأطول الكلمات', how: <>يعرض تبويب {b('إحصائيات')} عدد الآيات والكلمات والحروف، وأطول الكلمات (دون واو أو فاء العطف)، وأكثر الجذور والكلمات تكرارًا، وتكرار كل حرف؛ وكل عنصر قابل للنقر للبحث عنه مباشرة.</>, ex: [{ label: 'القرآن كاملًا', act: { tab: 'stats' } }, { label: 'سورة البقرة', act: { tab: 'stats', scope: 'surah:2' } }] },
    ],
  },
]

const READER = [
  ['البحث أثناء القراءة', <>اضغط أيقونة البحث في الشريط العلوي، أو {k('Ctrl/⌘ + F')}؛ ينقلك إلى أقرب نتيجة بعد موضعك مع عرض عدد النتائج السابقة واللاحقة. استخدم {k('Enter')} للتالية و{k('Shift + Enter')} للسابقة.</>],
  ['الاستماع إلى التلاوة', <>افتح «الاستماع والتلاوة» من القائمة، واختر القارئ والنطاق، أو اكتب أمرًا نصيًا مثل {k('الدوسري البقرة من ٢٥٥ إلى ٢٥٧')}. تُميَّز الآية المقروءة وتُقلّب الصفحات تلقائيًا، مع خيارات التكرار.</>],
  ['تفسير الصفحة', <>افتح زر التفسير لعرض التفسير بجانب المصحف بدءًا من أول آية في الصفحة، ثم اضغط على رقم أي آية لينتقل إليها، أو تنقّل بالأسهم، مع إمكانية اختيار التفسير من أعلى اللوحة.</>],
  ['تفسير آية ومعاني كلماتها', <>اضغط على رقم الآية ← {b('تفسير')}؛ للاختيار بين ١١ تفسيرًا (الميسّر، السعدي، ابن كثير، الطبري، القرطبي، البغوي، الوسيط، المختصر، الجلالين، أيسر التفاسير، التحرير والتنوير) والتنقل بالأسهم، كما يظهر معنى الكلمة الغريبة عند الضغط عليها.</>],
  ['الاستماع إلى نطق كلمة', <>فعّل {b('نطق الكلمة عند لمسها')} من صفحة المميزات، ثم اضغط على أي كلمة في المصحف للاستماع إلى نطقها منفردة.</>],
  ['إضافة ملاحظة على آية', <>اضغط على رقم الآية ← المزيد ← ملاحظة، أو بالزر الأيمن على أي كلمة (ضغطة مطوّلة على الهاتف)، وتُجمع الملاحظات في تبويب «الملاحظات» داخل القائمة الجانبية.</>],
  ['الانتقال السريع إلى سورة أو جزء', <>افتح القائمة الجانبية <MenuIcon className="mx-0.5 size-3.5 text-accent" /> ثم «الفهرس» للسور والأجزاء والأحزاب، أو تبويب «العلامات» لعلاماتك وملاحظاتك.</>],
  ['اختبار الحفظ وتسميع الصفحة', <>فعّل «اختبار الحفظ» لإخفاء كلمات الصفحة؛ زر {k('المسافة')} يكشف التالي، والنقر على كلمة ظاهرة يعلّمها خطأً ثم ترددًا، ثم قيّم الصفحة (نسيت، صعب، جيد، ممتاز) لتُجدول للمراجعة.</>],
  ['معرفة ورد المراجعة اليومي', <>تضمّ صفحة {b('الحفظ والمراجعة')} الصفحات المستحقة للمراجعة اليوم، وخريطة الـ ٦٠٤ صفحات، وسجل الأخطاء، إلى جانب صفحة {b('تسميع الآيات')} لاختبار إكمال الآية.</>],
  ['جدول لمراجعة ما تحفظه', <>فعّل {b('خطة المراجعة')} من المميزات، ثم اختر من الصفحة الرئيسية الأجزاء والسور والمدة، فيُقسَم ما اخترته على أيامها.</>],
  ['الآيات المتشابهة', <>تعرض صفحة {b('المتشابهات')} الآيات المتقاربة في ألفاظها مع تمييز مواضع الاختلاف بالألوان.</>],
] as const

const WHY = [
  ['«الله» بالحروف ٢٥٥٧، وبالأصل ٢٦٩٩', 'البحث بالحروف يبحث عن تتابع حروف «الله»، وكلمة «لله» لا تحوي هذا التتابع؛ أما الأصل الصرفي فيُحصي لفظ الجلالة بجميع صيغه.'],
  ['جذر «يوم» ٤٧٥، وفي إحصاءات أخرى ٤٠٥', 'الفرق هو كلمة «يومئذ» (٧٠ موضعًا)؛ إذ نحتسبها ضمن جذر «يوم»، وبعض الإحصاءات لا تحتسبها.'],
  ['«بسم الله الرحمن الرحيم» مرتان فقط', 'البسملة في أوائل السور ليست آية مرقّمة (عدا سورة الفاتحة)، لذا تظهر في الفاتحة ١ والنمل ٣٠ فحسب.'],
  ['الأعداد المشهورة مثل «يوم ٣٦٥»', 'تعتمد هذه الأعداد على احتساب صيغ مختارة بطرق محددة؛ يمكنك ضبط إعدادات البحث بما يوافق طريقة الإحصاء التي تريدها.'],
] as const

export default function SearchGuide({ run }: { run: (a: GuideAction) => void }) {
  const card = 'rounded-2xl border border-line bg-bg-2/70'
  return (
    <div className="space-y-5">
      <div className={`${card} p-5 text-sm leading-relaxed`}>
        <h2 className="mb-1 text-base font-medium">دليل البحث والاستخدام</h2>
        <p className="text-muted">يوضّح كل قسم أدناه ما يمكنك الوصول إليه، وموضعه، وصيغة البحث المناسبة. اضغط على أي مثال {b('جرّب ←')} لتشغيله فورًا.</p>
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
        <header className="border-b border-line px-5 py-3.5 font-medium">أثناء القراءة في المصحف</header>
        <div className="divide-y divide-line">
          {READER.map(([g, h]) => (
            <div key={g} className="grid gap-2 px-5 py-3.5 text-sm sm:grid-cols-[200px_1fr] sm:gap-5">
              <div className="font-medium">{g}</div><div className="leading-relaxed text-ink/85">{h}</div>
            </div>
          ))}
        </div>
      </section>

      <section className={card}>
        <header className="border-b border-line px-5 py-3.5 font-medium">لماذا يختلف العدد عن مواقع أخرى؟</header>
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
