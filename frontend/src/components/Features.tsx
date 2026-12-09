import { useState } from 'react'
import Credit from './Credit'
import TopNav from './TopNav'
import { APK_URL, IN_APP, countDownload } from '../app'
import { setFeature, useFeatures, type FeatureId } from '../features'
import { ChevronDownIcon, ChevronUpIcon, MenuIcon } from './Icons'

// Feature showcase & guide: explains everything the app offers and directs users to toggle features from the side drawer.
type F = {
  title: string
  what: string
  how: React.ReactNode
  where: string
  go?: { label: string; hash: string }
  id?: FeatureId
  basic?: boolean
  appOnly?: boolean
  webOnly?: boolean
}
type Group = { name: string; d: string; items: F[] }

const k = (t: string) => (
  <kbd className="inline-block whitespace-nowrap rounded-md border border-line bg-bg px-1.5 py-0.5 align-baseline font-sans text-[11px] text-ink/90">{t}</kbd>
)
const READ = '#/surah/2/2'

const GROUPS: Group[] = [
  {
    name: 'القراءة والعرض',
    d: 'M12 6c-2-1.5-5-2-8-2v14c3 0 6 .5 8 2 2-1.5 5-2 8-2V4c-3 0-6 .5-8 2zm0 0v14',
    items: [
      {
        basic: true,
        title: 'تصفّح السور والأجزاء والصفحات',
        what: 'عرض المصحف برسم مصحف المدينة صفحةً بصفحة، مع العودة التلقائية إلى آخر موضع قراءة.',
        how: <>اختر أي سورة من الصفحة الرئيسية، أو ابحث بالاسم أو الرقم مثل: «الكهف»، «جزء ٣٠»، «صفحة ٥٠»، أو افتح {k('القائمة الجانبية')} داخل المصحف.</>,
        where: 'الصفحة الرئيسية وداخل المصحف',
        go: { label: 'افتح المصحف', hash: '#/' },
      },
      {
        basic: true,
        title: 'تكبير الخط والقراءة بلا تشتيت',
        what: 'تكبير الآيات حتى ٢٥٠٪ مع إعادة تنسيق السطور، وإخفاء الأشرطة بلمسة واحدة على الصفحة، وخيار عدم إطفاء الشاشة أثناء القراءة.',
        how: <>استخدم {k('أ−')} و{k('أ+')} في الشريط العلوي (أو زر {k('الخط')} على الهاتف)، والمس منتصف الصفحة لإخفاء الأشرطة أو إظهارها.</>,
        where: 'داخل المصحف، الشريط العلوي',
        go: { label: 'افتح القراءة', hash: READ },
      },
      {
        id: 'horizontal',
        title: 'العرض الرأسي أو الأفقي',
        what: 'التنقل بين الصفحات بالتمرير الرأسي، أو السحب الأفقي بصفحة واحدة على الهاتف وصفحتين متقابلتين على الشاشات الكبيرة.',
        how: <>اختر {k('رأسي')} أو {k('أفقي')} من الشريط العلوي أو من قسم «العرض والتخصيص» في {k('القائمة الجانبية')}. يمكنك التنقل بالأسهم {k('←')} {k('→')}.</>,
        where: 'الشريط العلوي والقائمة الجانبية',
      },
      {
        id: 'display',
        title: 'اختيار طبعة المصحف والألوان',
        what: 'التبديل بين الخط الأميري، ومصحف المدينة ١٤٠٥هـ، و١٤٢٢هـ، ومصحف التجويد الملوّن، مع سمات لونية جاهزة وتخصيص لون الصفحة والنص.',
        how: <>افتح {k('لوّن مصحفك')} من القائمة الجانبية أو إعدادات {k('العرض')} لاختيار طبعة المصحف والسمة اللونية المناسبة.</>,
        where: 'القائمة الجانبية وإعدادات العرض',
      },
      {
        id: 'marks',
        title: 'الفواصل وتمييز الآيات بالألوان',
        what: 'إنشاء فواصل مخصّصة (كالورد والختمة والمراجعة) ونقلها مع التقدّم في القراءة، وتلوين الآيات مع التصفية حسب اللون.',
        how: <>اضغط على رقم أي آية واختر {k('فاصل جديد هنا')} أو لون التمييز، وتُعرض كلها في تبويب {k('العلامات')} داخل القائمة الجانبية.</>,
        where: 'خيارات الآية والقائمة الجانبية',
      },
      {
        id: 'bookmark',
        title: 'علامة حفظ الصفحة',
        what: 'وضع شريطة مرجعية على الصفحة الحالية للرجوع السريع إليها من الصفحة الرئيسية.',
        how: <>اضغط زر {k('علامة')} في الشريط العلوي لحفظ الصفحة أو إزالتها، وستجدها في تبويب «العلامات» بالصفحة الرئيسية.</>,
        where: 'داخل المصحف والصفحة الرئيسية',
      },
    ],
  },
  {
    name: 'الاستماع والتلاوة',
    d: 'M4 14v-2a8 8 0 0116 0v2M4 14a2 2 0 012-2h1v7H6a2 2 0 01-2-2zM20 14a2 2 0 00-2-2h-1v7h1a2 2 0 002-2z',
    items: [
      {
        id: 'wordAudio',
        title: 'نطق الكلمة منفردة',
        what: 'الاستماع إلى نطق أي كلمة في المصحف بوضوح، مع إيقاف التلاوة مؤقتًا حتى ينتهي نطق الكلمة ثم استئنافها.',
        how: 'اضغط مباشرة على أي كلمة داخل صفحة المصحف للاستماع إلى نطقها.',
        where: 'داخل المصحف',
      },
      {
        id: 'recitation',
        title: 'تلاوة القرآن بصوت ٢٠ رواية وقارئًا',
        what: 'تلاوة متصلة بلا تقطيع بصوت العفاسي والدوسري والحصري والمنشاوي وعبد الباسط وغيرهم، مع تمييز الآية المقروءة وتقليب الصفحات تلقائيًا.',
        how: <>افتح {k('التلاوات الصوتية')} من القائمة الجانبية، أو اضغط على رقم أي آية واختر {k('استمع من هنا')}. يدعم المشغّل أوامر نصية مثل: «الدوسري البقرة ١–٥».</>,
        where: 'مشغّل التلاوة والقائمة الجانبية',
      },
    ],
  },
  {
    name: 'التفسير والبحث والملاحظات',
    d: 'M4 5a2 2 0 012-2h13v16H6a2 2 0 00-2 2zM4 19V5M8 7h7M8 11h5',
    items: [
      {
        id: 'tafsir',
        title: 'التفسير وأسباب النزول وغريب القرآن',
        what: 'سبعة تفاسير معتمدة (الميسّر، السعدي، ابن كثير، الطبري، القرطبي، البغوي، الوسيط)، مع كتابين في أسباب النزول وأربعة كتب في غريب القرآن.',
        how: <>افتح {k('التفاسير وأسباب النزول')} من القائمة الجانبية، أو اضغط على رقم أي آية للتنقل بين التفسير وأسباب النزول وغريب الكلمات.</>,
        where: 'لوحة التفسير والقائمة الجانبية',
      },
      {
        id: 'find',
        title: 'البحث السريع داخل المصحف',
        what: 'إيجاد أي عبارة في المصحف والانتقال إلى أقرب موضع بعد صفحتك الحالية مع عرض عدد النتائج السابقة واللاحقة.',
        how: <>افتح {k('البحث داخل المصحف')} من القائمة الجانبية أو اضغط {k('Ctrl/⌘ + F')}، واستخدم {k('Enter')} للتنقل بين النتائج.</>,
        where: 'داخل المصحف',
      },
      {
        id: 'search',
        title: 'البحث المتقدم وإحصاء الكلمات',
        what: 'البحث بالجذر والصيغ، واجتماع كلمتين في آية واحدة، وإحصاء الحروف، وتوزيع النتائج عبر السور برسوم بيانية.',
        how: <>افتح صفحة {k('البحث')} من الشريط العلوي أو من قسم «مكتبات» في القائمة الجانبية، وراجع تبويب «الدليل» لأمثلة تطبيقية.</>,
        where: 'صفحة البحث',
        go: { label: 'افتح البحث', hash: '#/search' },
      },
      {
        id: 'notes',
        title: 'الملاحظات على الآيات',
        what: 'تدوين خواطرك وفوائدك على أي آية مع ظهور علامة لطيفة بجوار رقمها والبحث فيها لاحقًا.',
        how: <>اضغط على رقم أي آية (أو ضغطة مطوّلة على كلمة) واختر {k('ملاحظة')}. تُعرض جميع ملاحظاتك في تبويب {k('الملاحظات')} بالقائمة الجانبية.</>,
        where: 'خيارات الآية والقائمة الجانبية',
      },
    ],
  },
  {
    name: 'الحفظ والمراجعة والمتشابهات',
    d: 'M4 19V6a2 2 0 012-2h12v15H6a2 2 0 00-2 2zM9 9l2 2 4-4',
    items: [
      {
        id: 'hifzTest',
        title: 'اختبار الحفظ على الصفحة',
        what: 'إخفاء كلمات الصفحة للتسميع وكشفها كلمةً أو سطرًا أو آية، مع تعليم مواضع الخطأ والتردد وتقييم إتقان الصفحة.',
        how: <>فعّل {k('إخفاء الآيات للتسميع')} من القائمة الجانبية. زر {k('المسافة')} يكشف التالي، والنقر على الكلمة يحدّد الخطأ أو التردد.</>,
        where: 'داخل المصحف والقائمة الجانبية',
      },
      {
        id: 'hifzPage',
        title: 'جدول المراجعة بالتكرار المتباعد',
        what: 'تحديد مواعيد مراجعة ذكية لكل صفحة قيّمتها، مع خريطة للـ ٦٠٤ صفحات حسب قوة الحفظ وقائمة بالأخطاء المسجّلة.',
        how: 'بعد تقييم أي صفحة في اختبار الحفظ، تُضاف تلقائيًا إلى جدول المراجعة اليومي في هذه الصفحة.',
        where: 'صفحة الحفظ والمراجعة',
        go: { label: 'افتح الصفحة', hash: '#/hifz' },
      },
      {
        id: 'recite',
        title: 'تسميع الآيات (أكمل الآية)',
        what: 'عرض آية لاختبار إكمال الآية التي تليها ضمن نطاق تختاره من الأجزاء أو الأحزاب أو السور، مع إمكانية دمج أكثر من نطاق.',
        how: <>حدّد النطاق وابدأ بآية عشوائية أو محدّدة. استخدم {k('المسافة')} لكشف الآية، وتصفّح آخر ٢٠ آية في السجل أسفل الصفحة.</>,
        where: 'صفحة تسميع الآيات',
        go: { label: 'افتح الصفحة', hash: '#/recite' },
      },
      {
        id: 'similar',
        title: 'الآيات المتشابهة',
        what: 'استعراض ١٣٤٢ زوجًا من الآيات المتشابهة في القرآن الكريم مع تمييز كلمات الاختلاف بالألوان، وحفظ موضع التوقّف.',
        how: 'اختر السورة المطلوبة أو اعرض «الأشد تشابهًا»، وضع علامة «توقّفت هنا» للعودة لاحقًا.',
        where: 'صفحة المتشابهات',
        go: { label: 'افتح الصفحة', hash: '#/similar' },
      },
    ],
  },
  {
    name: 'تطبيق أندرويد والعمل دون اتصال',
    d: 'M7 2h10a2 2 0 012 2v16a2 2 0 01-2 2H7a2 2 0 01-2-2V4a2 2 0 012-2zM11 18h2',
    items: [
      {
        webOnly: true,
        title: 'تطبيق أندرويد المستقل',
        what: 'نسخة كاملة من الموقع تعمل دون اتصال بالإنترنت، وتدعم قفل دوران الشاشة وعدم إطفاء الشاشة وتنزيل التلاوات والخطوط.',
        how: <>اضغط زر {k('تحميل التطبيق')} في الشريط العلوي، ثم افتح ملف التثبيت على هاتفك.</>,
        where: 'الشريط العلوي في جميع الصفحات',
        go: { label: 'تحميل التطبيق', hash: APK_URL },
      },
      {
        id: 'downloads',
        appOnly: true,
        title: 'التنزيلات للعمل دون اتصال',
        what: 'تنزيل تلاوات القرّاء ونطق الكلمات وخطوط المصاحف والتفاسير على الهاتف لتعمل كاملةً دون إنترنت.',
        how: <>افتح صفحة {k('التنزيلات')} من الشريط العلوي أو من قسم «مكتبات» في القائمة الجانبية.</>,
        where: 'صفحة التنزيلات (داخل التطبيق)',
        go: { label: 'افتح التنزيلات', hash: '#/downloads' },
      },
    ],
  },
]

const Icon = ({ d, className = 'size-4 shrink-0' }: { d: string; className?: string }) => (
  <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={d} />
  </svg>
)

const shown = (f: F) => !(f.appOnly && !('QuraanAudio' in window)) && !(f.webOnly && IN_APP)

export default function Features({ theme, onToggleTheme }: { theme: 'dark' | 'light'; onToggleTheme: () => void }) {
  const on = useFeatures()
  const [openCards, setOpenCards] = useState<Record<string, boolean>>({})
  const toggleCard = (title: string) => setOpenCards(prev => ({ ...prev, [title]: !prev[title] }))

  const visibleGroups = GROUPS.map(g => ({ ...g, items: g.items.filter(shown) })).filter(g => g.items.length > 0)

  return (
    <div className="scroll-thin h-full overflow-y-auto">
      <div className="mx-auto max-w-5xl px-4 pb-16 sm:px-8">
        <TopNav theme={theme} onToggleTheme={onToggleTheme} />

        <header className="mb-5">
          <h1 className="text-2xl font-semibold">دليل الميزات</h1>
          <p className="mt-1.5 text-sm leading-relaxed text-muted">تعرّف على جميع الإمكانيات المتاحة في تطبيق قرآني للقراءة والتلاوة والتدبّر والحفظ.</p>
        </header>

        {/* Pointer to the side drawer where features are toggled */}
        <div className="mb-6 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-accent/35 bg-bg-2/80 p-4">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 font-medium text-accent">
              <MenuIcon className="size-4.5" />
              <span>التحكم في الميزات من القائمة الجانبية</span>
            </div>
            <p className="mt-1 text-sm leading-relaxed text-muted">
              لتبقى واجهة المصحف هادئة وبسيطة، يمكنك تفعيل أي ميزة أو تعطيلها — أو اختيار باقة جاهزة — مباشرةً من قسم {k('التحكم في الميزات')} داخل القائمة الجانبية أثناء القراءة.
            </p>
          </div>
          <a href={READ} className="inline-flex min-h-10 shrink-0 items-center rounded-full bg-accent px-4 py-2 text-sm font-medium text-bg transition hover:opacity-90">
            افتح المصحف
          </a>
        </div>

        <div className="scroll-none mb-6 flex gap-1.5 overflow-x-auto pb-0.5">
          {visibleGroups.map(g => (
            <button
              key={g.name}
              onClick={() => document.getElementById(`f-${g.name}`)?.scrollIntoView({ behavior: 'smooth' })}
              className="min-h-9 shrink-0 rounded-full border border-line px-3.5 py-1.5 text-xs text-muted transition hover:border-accent/50 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              {g.name}
            </button>
          ))}
        </div>

        {visibleGroups.map(g => (
          <section key={g.name} id={`f-${g.name}`} className="mb-8 scroll-mt-28">
            <h2 className="mb-3 flex items-center gap-2.5 font-medium">
              <span className="grid size-8 place-items-center rounded-lg bg-accent-soft text-accent">
                <Icon d={g.d} className="size-4" />
              </span>
              <span>{g.name}</span>
            </h2>

            <div className={`grid gap-3 ${g.items.length === 1 ? 'md:grid-cols-1' : 'md:grid-cols-2'}`}>
              {g.items.map(f => {
                const enabled = f.basic || !f.id || on[f.id]
                const isOpen = !!openCards[f.title]
                return (
                  <article
                    key={f.title}
                    className={`flex flex-col rounded-2xl border p-4 transition-colors ${f.id && on[f.id] ? 'border-accent/45 bg-accent-soft/15' : 'border-line bg-bg-2/70'}`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <h3 className="pt-0.5 font-medium leading-snug">{f.title}</h3>
                      {f.basic ? (
                        <span className="shrink-0 rounded-full bg-accent-soft px-2.5 py-1 text-[11px] font-medium text-accent">أساسية</span>
                      ) : f.id ? (
                        <span className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-medium ${on[f.id] ? 'bg-accent-soft text-accent' : 'border border-line text-muted'}`}>
                          {on[f.id] ? 'مفعّلة' : 'من القائمة الجانبية'}
                        </span>
                      ) : null}
                    </div>

                    <p className="mt-1.5 text-sm leading-relaxed text-ink/85">{f.what}</p>

                    {isOpen && (
                      <div className="mt-3 space-y-2 rounded-xl border border-line/70 bg-bg/55 p-3 text-xs leading-relaxed">
                        <p className="text-muted">
                          <span className="font-medium text-accent">طريقة الاستخدام: </span>
                          {f.how}
                        </p>
                        <p className="flex items-center gap-1.5 text-muted">
                          <Icon d="M12 21s-6-5.3-6-10a6 6 0 1112 0c0 4.7-6 10-6 10zM12 11a2 2 0 100-4 2 2 0 000 4z" className="size-3.5 text-accent/80" />
                          <span>{f.where}</span>
                        </p>
                      </div>
                    )}

                    <div className="mt-auto flex items-center justify-between gap-2 pt-3 text-xs">
                      <button
                        onClick={() => toggleCard(f.title)}
                        aria-expanded={isOpen}
                        className="inline-flex min-h-8 items-center gap-1 text-muted transition hover:text-accent focus-visible:outline-none focus-visible:text-accent"
                      >
                        <span>{isOpen ? 'إخفاء التفاصيل' : 'طريقة الاستخدام'}</span>
                        {isOpen ? <ChevronUpIcon className="size-3.5" /> : <ChevronDownIcon className="size-3.5" />}
                      </button>

                      {f.go && enabled && (
                        <a
                          href={f.go.hash}
                          {...(f.go.hash === APK_URL ? { download: 'quraan.apk', onClick: countDownload } : {})}
                          className="inline-flex min-h-8 shrink-0 items-center rounded-full bg-accent px-3.5 py-1 font-medium text-bg transition hover:opacity-90"
                        >
                          {f.go.label}
                        </a>
                      )}
                    </div>
                  </article>
                )
              })}
            </div>
          </section>
        ))}

        <div className="flex items-start gap-3 rounded-2xl border border-line bg-bg-2/50 p-4 text-sm leading-relaxed text-muted">
          <Icon d="M7 11V7a5 5 0 0110 0v4M5 11h14a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2z" className="mt-0.5 size-4.5 shrink-0 text-accent" />
          <p>تُحفظ علاماتك وملاحظاتك وجدول حفظك محليًا على هذا الجهاز فقط، دون الحاجة إلى تسجيل أو إرسال أي بيانات.</p>
        </div>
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
          <h1 className="text-lg font-semibold">ميزة «{name}» معطّلة حاليًا</h1>
          <p className="mt-2 text-sm leading-relaxed text-muted">للحفاظ على بساطة المصحف تبدأ الميزات الإضافية معطّلة؛ يمكنك تفعيلها الآن أو التحكم في جميع الميزات من القائمة الجانبية داخل المصحف.</p>
          <div className="mt-5 flex justify-center gap-2">
            <button onClick={() => setFeature(id, true)} className="min-h-10 rounded-xl bg-accent px-5 py-2 text-sm font-medium text-bg transition hover:opacity-90">تفعيل الميزة</button>
            <a href="#/features" className="inline-flex min-h-10 items-center rounded-xl border border-line px-5 py-2 text-sm text-muted transition hover:text-ink">دليل الميزات</a>
          </div>
        </div>
      </div>
    </div>
  )
}
