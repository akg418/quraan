import Credit from './Credit'
import { toArabicDigits } from '../api'
import { APK_URL, IN_APP, countDownload } from '../app'
import { SWITCHED, allOn, setAll, setFeature, useSwitches, type FeatureId } from '../features'
import { RECITERS, hasWordSync } from '../player'
import { WIRD_SHOWN } from '../wird'
import Switch from './Switch'
import { FromMarkChoice, PageMarkChoice } from './PageMark'
import { SvgIcon as Icon } from './Icons'

const WORD_SYNC_RECITERS = RECITERS.filter(r => hasWordSync(r.id)).map(r => r.name).join(' · ')

// Calm editorial overview of the app's capabilities, each with its on/off switch (also in the reader's menu).
type F = {
  title: string
  what: string
  hint?: string
  go?: { label: string; hash: string }
  id?: FeatureId
  basic?: boolean
  pageMark?: boolean // shows the one-page-or-several choice
  appOnly?: boolean
  webOnly?: boolean
}
type Group = { name: string; d: string; items: F[] }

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
        go: { label: 'المصحف', hash: '#/' },
      },
      {
        basic: true,
        title: 'الصفحة الرئيسية',
        what: 'الفهرس كله في صفحة واحدة: السور والأجزاء والأحزاب والعلامات، مع «تابع القراءة» من حيث وقفت. وفي أعلاها بحث واحد لكل شيء: اسم سورة، أو آية مثل «البقرة ٢٥٥»، أو «جزء ٥»، أو «صفحة ١٠٠»، أو كلمات من آية.',
        hint: 'من أيقونة المربعات أعلى القائمة الجانبية، أو بالضغط على الشعار بجانبها',
        go: { label: 'الرئيسية', hash: '#/home' },
      },
      {
        basic: true,
        title: 'تكبير الخط والقراءة بلا تشتيت',
        what: 'تكبير الآيات حتى ٢٥٠٪ بحركة إصبعين على الصفحة أو من الأزرار، مع إعادة تنسيق السطور، وإخفاء الأشرطة بلمسة على الصفحة، وخيار عدم إطفاء الشاشة.',
        go: { label: 'القراءة', hash: READ },
      },
      {
        basic: true,
        title: 'التلاوات الصوتية',
        what: '٢١ تلاوة لـ ١٨ قارئًا مع تكرار الآيات، وتظليل الآية المتلوّة، وانتقال الصفحة مع التلاوة، وخيار تظليل كلمة بكلمة من إعدادات المشغّل.',
        hint: `القراء المدعومون بتظليل كلمة بكلمة: ${WORD_SYNC_RECITERS}`,
      },
      {
        basic: true,
        title: 'شاشة الاستماع',
        what: 'الآية المتلوّة وحدها ملء الشاشة بخط مصحفك، مع التكرار والتفسير الميسّر تحت كل آية، والسحب يمينًا للآية التالية ويسارًا للسابقة.',
        hint: 'شغّل التلاوة، ثم المس زر التكبير في المشغّل',
      },
      ...(WIRD_SHOWN ? [{
        basic: true,
        title: 'الورد اليومي والاستمرارية',
        what: 'تحديد هدف ورد يومي (ربع حزب، نصف حزب، حزب، أو جزء) مع احتساب الصفحات تلقائيًا أو بزر «تم الورد»، ومتابعة الأيام المتواصلة مع حفظ السلسلة ليوم واحد أسبوعيًا.',
        hint: 'من أعلى القائمة الجانبية',
      }] : []),
      {
        id: 'prayer',
        title: 'مواقيت الصلاة والأذان والقبلة',
        what: 'مواقيت اليوم حسب مكانك وكم بقي على الصلاة القادمة، والأذان في وقته لما تختاره من الصلوات، وبوصلة تدلّك على القبلة. تُحسب كلها على جهازك، وتعمل دون اتصال.',
        hint: IN_APP ? undefined : 'يؤذّن الموقع ما دام مفتوحًا، وتطبيق أندرويد يؤذّن وهو مغلق',
        go: { label: 'المواقيت', hash: '#/prayer' },
      },
      {
        id: 'khatma',
        title: 'خطة ختمة',
        what: 'اختر مدة الختمة فيُقسَم المصحف على وردٍ يومي في جدول ثابت، وتعلّم كل يوم تتمّه بأي ترتيب. وما فاتك يبقى أمامك، ولك أن توزّعه على الأيام الباقية.',
        hint: 'ومن «على ورقة» تطبع الجدول أو ترسله على واتساب، فتتابعه بالقلم بعيدًا عن الهاتف',
        go: { label: 'الخطة', hash: '#/home' },
      },
      {
        id: 'autoscroll',
        title: 'التمرير التلقائي',
        what: 'تتحرك الصفحات وحدها بالسرعة التي تختارها، وتبقى الشاشة مضاءة.',
        hint: 'من زر السهم أسفل الصفحة، حين يكون اتجاه المصحف «رأسي»',
      },
      {
        id: 'sajda',
        title: 'موضع السجدة',
        what: 'تنبيه أعلى الصفحة التي فيها موضع سجدة تلاوة.',
      },
      {
        id: 'breath',
        title: 'وقفة للترديد',
        what: 'يسكت القارئ بعد كل آية بقدر طولها أو أطول، لتردّدها.',
        hint: 'من «التحفيظ والتكرار» في إعدادات المشغّل',
      },
      {
        id: 'sleep',
        title: 'مؤقت النوم',
        what: 'تتوقف التلاوة بعد المدة التي تختارها، عند نهاية الآية.',
        hint: 'من «تشغيل سريع» في إعدادات المشغّل',
      },
      {
        id: 'backup',
        title: 'نسخة احتياطية',
        what: 'حفظ علاماتك وملاحظاتك وحفظك وإعداداتك في ملف، واستعادتها على أي جهاز.',
        hint: 'من «العرض والتخصيص» في القائمة الجانبية',
      },
      {
        basic: true,
        title: 'دقيقة مع القرآن',
        what: 'وقفة سريعة مع ٣ آيات متتالية مع الاستماع والتفسير الميسّر، وإمكانية إكمال القراءة مباشرة من نفس الصفحة في المصحف.',
        hint: 'من «دقيقة مع القرآن» في القائمة الجانبية',
      },
      {
        basic: true,
        title: 'بطاقة مشاركة الآية كصورة',
        what: 'توليد بطاقة أنيقة لآية أو لعدة آيات متتالية بخط مصحف المدينة ١٤٤١هـ، بمقاس مربع (١:١) أو ستوري (٩:١٦) وبـ ٣ سمات، مع خيار إضافة التفسير الميسّر ومشاركتها أو حفظها.',
        hint: 'من «مشاركة» في قائمة الآية (بالضغط على رقم الآية أو بالزر الأيمن)',
      },
      {
        basic: true,
        pageMark: true,
        title: 'علامة الصفحة',
        what: 'احفظ الصفحة التي وقفت عندها بزر العلامة أعلى الصفحة. مع «صفحة واحدة» تحل كل علامة جديدة محل السابقة، ومع «أكثر من صفحة» تُحفظ كلها.',
      },
      {
        basic: true,
        title: 'الفواصل',
        what: 'حفظ فواصل متعددة لختماتك ووردك، لكل فاصل اسم ولون يظهر على آيته، والرجوع إليها من تبويب «العلامات».',
      },
      {
        basic: true,
        title: 'تحديد الآية',
        what: 'لوّن آية أو عدة آيات باللون الذي تختاره، كقلم التحديد. الآيات التي حددتها تجدها في تبويب «العلامات».',
        hint: 'من «تحديد» في قائمة الآية، ثم المس آخر آية تريدها أو اسحب طرف التحديد، واختر اللون، ثم اضغط علامة الصح',
      },
      {
        id: 'display',
        title: 'طبعات المصحف والألوان',
        what: 'الخط الأميري، ومصحف المدينة ١٤٠٥هـ و١٤٢٢هـ و١٤٤١هـ، ومصحف التجويد الملوّن، مع أشكال للصفحة وسمات لونية جاهزة وتخصيص الألوان.',
        hint: 'من «العرض والتخصيص» في القائمة الجانبية',
      },
    ],
  },
  {
    name: 'التفسير والبحث والملاحظات',
    d: 'M4 5a2 2 0 012-2h13v16H6a2 2 0 00-2 2zM4 19V5M8 7h7M8 11h5',
    items: [
      {
        basic: true,
        title: 'التفاسير والإعراب وأسباب النزول وغريب القرآن',
        what: '١١ تفسيرًا عربيًا موثوقًا، مع إعراب كل آية وأسباب النزول ومعاني الكلمات الغريبة لكل آية مباشرة من رقم الآية.',
      },
      {
        basic: true,
        title: 'تعريف ومقاصد السور',
        what: 'محاور السورة ومقاصدها وموضوعاتها وأسماؤها وفضلها وما ثبت من هدي النبي ﷺ المتعلق بها، متاحة كاملةً دون اتصال.',
        hint: 'من «تعريف السورة ومقاصدها» في القائمة الجانبية',
      },
      {
        id: 'qiraat',
        title: 'القراءات المتواترة وتوجيهها',
        what: 'خط سفلي منقّط خفيف تحت الكلمات التي فيها خلاف بين القراء العشرة؛ بالضغط عليها تُعرض أوجه القراءة والقرّاء والرواة مع استماع للرواية وتوجيه القراءة وإعرابها (موقوفة افتراضيًا للحفاظ على بساطة المصحف).',
      },
      {
        id: 'wordAudio',
        title: 'نطق الكلمة عند لمسها',
        what: 'المس كلمة في الصفحة لتسمعها وحدها. أما الكلمات الملوّنة فلمعانيها، وهي ميزة منفصلة.',
        hint: 'النطق برواية حفص عن عاصم',
      },
      {
        id: 'gharib',
        title: 'معاني غريب القرآن على الصفحة',
        what: 'كلمات غريب القرآن تظهر بلون السمة على صفحة المصحف، وبلمسة على الكلمة يظهر معناها في بطاقة صغيرة.',
      },
      {
        id: 'find',
        title: 'البحث السريع داخل المصحف',
        what: 'ابحث عن سورة أو أي عبارة أثناء القراءة، وانتقل إلى السورة أو إلى أقرب موضع بعد صفحتك الحالية.',
      },
      {
        id: 'search',
        title: 'البحث المتقدم وإحصاء الكلمات',
        what: 'البحث بالجذر والصيغ، واجتماع كلمتين في آية، وإحصاء الحروف، وتوزيع النتائج على السور.',
        go: { label: 'البحث', hash: '#/search' },
      },
      {
        id: 'notes',
        title: 'الملاحظات والفوائد',
        what: 'تدوين خواطرك على أي آية والرجوع إليها والبحث فيها من تبويب «الملاحظات» في القائمة الجانبية.',
      },
    ],
  },
  {
    name: 'الحفظ والمراجعة والمتشابهات',
    d: 'M4 19V6a2 2 0 012-2h12v15H6a2 2 0 00-2 2zM9 9l2 2 4-4',
    items: [
      {
        basic: true,
        title: 'التسميع بالصوت (بيتا)',
        what: 'اضغط الميكروفون واقرأ من أي موضع: تختفي الآيات، ويجد موضعك، وتظهر كل كلمة بعد أن تقرأها صحيحة. وإن أخطأت أو نسيت كلمة أوقفك: تسمع الكلمة أو تكشفها، ثم تتابع. و«اختبرني» يعطيك آية عشوائية مما تختاره لتكمل بعدها. يعمل على جهازك ولا يُرسل صوتك، ويحتاج تنزيل ٢٦ ميجابايت مرة واحدة.',
        hint: 'نسخة تجريبية توقفك عند الخطأ في الكلمات والتشكيل وأساسيات التجويد، وقد تخطئ. لا تغني عن القراءة على معلّم',
      },
      {
        id: 'hifzTest',
        title: 'اختبار الحفظ على الصفحة',
        what: 'إخفاء كلمات الصفحة للتسميع وكشفها تدريجيًا، مع تعليم الأخطاء ومواضع التردد وتقييم الصفحة.',
        hint: 'من «إخفاء الآيات للتسميع» في القائمة الجانبية',
      },
      {
        id: 'hifzPage',
        title: 'جدول المراجعة والاختبار العشوائي',
        what: 'تنظيم مواعيد المراجعة اليومية وخريطة للـ ٦٠٤ صفحات وسجل الأخطاء، مع اختبار مراجعة عشوائي من صفحاتك المحفوظة أو أي جزء أو سورة.',
        go: { label: 'الحفظ', hash: '#/hifz' },
      },
      {
        id: 'review',
        title: 'خطة المراجعة',
        what: 'اختر ما تحفظه من أجزاء كاملة أو سور أو من الاثنين معًا، والمدة، فيُقسَم على جدول يومي ثابت في الصفحة الرئيسية، وتعلّم كل يوم تتمّه بأي ترتيب. وما فاتك يبقى أمامك، ولك أن توزّعه على الأيام الباقية.',
        hint: 'ومن «على ورقة» تطبع الجدول أو ترسله على واتساب، فتتابعه بالقلم بعيدًا عن الهاتف',
        go: { label: 'الخطة', hash: '#/home' },
      },
      {
        id: 'recite',
        title: 'تسميع الآيات (أكمل الآية)',
        what: 'تُعرض لك آية وتكمل ما بعدها، آية أو أكثر، كاملة أو أولها فقط، من أي نطاق تختاره. أجب بصوتك فيُصحَّح لك، أو اكشف الإجابة بنفسك.',
        go: { label: 'التسميع', hash: '#/recite' },
      },
      {
        id: 'contest',
        title: 'مسابقة التسميع',
        what: 'سمّع مع غيرك عبر الإنترنت في غرفة عامة أو بكلمة مرور: بالدور أو في وقت واحد، ولكلٍّ نقاطه، وفي النهاية تقرير بمن فاز وأين أخطأ كل متسابق.',
        go: { label: 'المسابقة', hash: '#/contest' },
      },
      {
        id: 'similar',
        title: 'الآيات المتشابهة',
        what: 'استعراض الآيات المتشابهة في القرآن الكريم مع تمييز كلمات الاختلاف بالألوان والوصول لمتشابهات أي آية مباشرة من قائمة الآية.',
        go: { label: 'المتشابهات', hash: '#/similar' },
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
        what: 'يعمل كاملًا دون اتصال بالإنترنت، ويدعم قفل دوران الشاشة وعدم إطفاء الشاشة وتنزيل التلاوات والخطوط.',
        go: { label: 'تحميل', hash: APK_URL },
      },
      {
        id: 'downloads',
        appOnly: true,
        title: 'التنزيلات دون اتصال',
        what: 'تنزيل التلاوات ونطق الكلمات وخطوط المصاحف والتفاسير على الجهاز للعمل دون إنترنت.',
        go: { label: 'التنزيلات', hash: '#/downloads' },
      },
    ],
  },
]

const shown = (f: F) => !(f.appOnly && !('QuraanAudio' in window)) && !(f.webOnly && IN_APP)

export default function Features() {
  const on = useSwitches()
  const all = allOn(on)
  const ids = SWITCHED
  const visibleGroups = GROUPS.map(g => ({ ...g, items: g.items.filter(shown) })).filter(g => g.items.length > 0)

  return (
    <div>

        <header className="mb-6">
          <h1 className="font-quran text-3xl leading-snug">دليل المميزات</h1>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            مصحف هادئ يبدأ بالأساسيات، ويضمّ أدوات للقراءة والتلاوة والتدبّر والحفظ يمكنك إظهار ما تحتاجه منها فقط.
          </p>
        </header>

        <div className="mb-8 flex items-center justify-between gap-4 rounded-2xl border border-accent/40 bg-bg-2/80 p-4">
          <div>
            <div className="text-[15px] font-medium">تفعيل كل المميزات</div>
            <div className="mt-0.5 text-xs text-muted">مفعّل {toArabicDigits(ids.filter(id => on[id]).length)} من {toArabicDigits(ids.length)}</div>
          </div>
          <button onClick={() => setAll(!all)}
            className={`shrink-0 rounded-full px-4 py-2 text-sm font-medium transition ${all ? 'border border-line text-muted hover:text-ink' : 'bg-accent text-bg hover:opacity-90'}`}>
            {all ? 'تعطيل الكل' : 'تفعيل الكل'}
          </button>
        </div>

        {/* Grouped, calm list sections matching SearchGuide & Home */}
        <div className="space-y-6">
          {visibleGroups.map(g => (
            <section key={g.name} className="overflow-hidden rounded-2xl border border-line bg-bg-2/60">
              <header className="flex items-center gap-2.5 border-b border-line/80 bg-bg/35 px-4 py-3 sm:px-5">
                <Icon d={g.d} className="size-4.5 text-accent" />
                <h2 className="text-sm font-medium">{g.name}</h2>
              </header>
              <div className="divide-y divide-line/60">
                {g.items.map(f => {
                  const enabled = f.basic || !f.id || on[f.id]
                  return (
                    <div key={f.title} className="flex items-start justify-between gap-4 px-4 py-3.5 sm:px-5">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <h3 className="text-[15px] font-medium leading-snug">{f.title}</h3>
                        </div>
                        <p className="mt-1 text-sm leading-relaxed text-muted">{f.what}</p>
                        {f.hint && <p className="mt-1 text-xs text-accent/80">{f.hint}</p>}
                        {f.pageMark && <div className="mt-2.5"><PageMarkChoice /><FromMarkChoice /></div>}
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-2">
                      {f.id && (
                        <button role="switch" aria-checked={on[f.id]} aria-label={f.title} onClick={() => setFeature(f.id!, !on[f.id!])} className="p-1">
                          <Switch on={on[f.id]} />
                        </button>
                      )}
                      {f.basic && <span className="text-[11px] text-muted">مفعّلة دائمًا</span>}
                      {f.go && enabled && (
                        <a
                          href={f.go.hash}
                          {...(f.go.hash === APK_URL ? { download: 'quraan.apk', onClick: countDownload } : {})}
                          className="shrink-0 text-xs font-medium text-accent hover:underline"
                        >
                          {f.go.label} ←
                        </a>
                      )}
                      </div>
                    </div>
                  )
                })}
              </div>
            </section>
          ))}
        </div>

        <p className="mt-8 text-center text-xs leading-relaxed text-muted">
          تُحفظ علاماتك وملاحظاتك وجدول حفظك محليًا على هذا الجهاز فقط، دون تسجيل أو إرسال أي بيانات.
        </p>
        <Credit />
    </div>
  )
}

// A page that belongs to a switched-off feature: say so, and offer to switch it on right here.
export function FeatureOff({ id, name }: { id: FeatureId; name: string }) {
  return (
    <div>
        <div className="mx-auto mt-16 max-w-md rounded-2xl border border-line bg-bg-2/70 p-6 text-center">
          <h1 className="text-lg font-semibold">ميزة «{name}» معطّلة حاليًا</h1>
          <p className="mt-2 text-sm leading-relaxed text-muted">للحفاظ على بساطة المصحف تبدأ الميزات الإضافية معطّلة؛ يمكنك تفعيلها الآن أو التحكم في جميع الميزات من صفحة المميزات.</p>
          <div className="mt-5 flex justify-center gap-2">
            <button onClick={() => setFeature(id, true)} className="min-h-10 rounded-xl bg-accent px-5 py-2 text-sm font-medium text-bg transition hover:opacity-90">تفعيل الميزة</button>
            <a href="#/features" className="inline-flex min-h-10 items-center rounded-xl border border-line px-5 py-2 text-sm text-muted transition hover:text-ink">دليل المميزات</a>
          </div>
        </div>
    </div>
  )
}
