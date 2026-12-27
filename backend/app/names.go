package app

import (
	"errors"
	"regexp"
	"strings"
	"unicode/utf8"
)

// The names people compete under: what they may be made of, when two are the same, and which are indecent, in Arabic,
// English and Arabic written in Latin letters.

const nameMin, nameMax = 2, 20

var (
	errName = errors.New("الاسم من حرفين إلى ٢٠ حرفًا: حروف عربية أو إنجليزية وأرقام")
	errRude = errors.New("يا أخي اتقِ الله، هذا الاسم غير لائق. اختر اسمًا طيبًا.")
)

// Only these letters: one that merely looks like another (Cyrillic, full width) would slip past the filter
var nameRe = regexp.MustCompile(`^[\x{0621}-\x{063A}\x{0640}-\x{0652}\x{0660}-\x{0669}\x{0670}\x{0671}پچژگڤکیa-zA-Z0-9 ._-]+$`)

var (
	marks  = regexp.MustCompile(`[\x{0640}\x{064B}-\x{0652}\x{0670}]`)
	sameAs = strings.NewReplacer("أ", "ا", "إ", "ا", "آ", "ا", "ٱ", "ا", "ى", "ي", "ی", "ي", "ئ", "ي", "ؤ", "و", "ة", "ه", "پ", "ب", "چ", "ج", "ژ", "ز", "گ", "ك", "ڤ", "ف", "ک", "ك", "٠", "0", "١", "1", "٢", "2", "٣", "3", "٤", "4", "٥", "5", "٦", "6", "٧", "7", "٨", "8", "٩", "9")
	seps   = regexp.MustCompile(`[ ._-]+`)
	joiner = strings.NewReplacer(" ", "", ".", "", "_", "", "-", "")
)

func plainName(s string) string {
	return sameAs.Replace(marks.ReplaceAllString(strings.ToLower(s), ""))
}

// nameKey is the same for names that would be taken for one another: «أحمد» and «احمد», "Ali_1" and "ali 1"
func nameKey(s string) string { return joiner.Replace(plainName(s)) }

func cleanName(s string) (string, error) {
	s = strings.Join(strings.Fields(s), " ")
	if n := utf8.RuneCountInString(s); n < nameMin || n > nameMax || !nameRe.MatchString(s) || utf8.RuneCountInString(nameKey(s)) < nameMin {
		return "", errName
	}
	if rude(s) {
		return "", errRude
	}
	return s, nil
}

// How each letter of a word may be written: repeated, and in Latin with a digit or a like letter in its place
var latin = map[rune]string{'a': "[a4]", 'b': "[b8]", 'e': "[e3]", 'g': "[g9]", 'i': "[i1]", 'l': "[l1]", 'o': "[o0]", 's': "[s5z]", 't': "[t7]", 'u': "[uv]", 'z': "[z2]"}

func spread(word string) string {
	var b strings.Builder
	rs := []rune(word)
	for i := 0; i < len(rs); {
		n := 1
		for i+n < len(rs) && rs[i+n] == rs[i] {
			n++
		}
		c := string(rs[i])
		if x, ok := latin[rs[i]]; ok {
			c = x
		}
		b.WriteString(c)
		if n > 1 {
			b.WriteString("{2,}")
		} else {
			b.WriteString("+")
		}
		i += n
	}
	return b.String()
}

func anyOf(words string) string {
	out := []string{}
	for _, w := range strings.Fields(words) {
		out = append(out, spread(w))
	}
	return "(?:" + strings.Join(out, "|") + ")"
}

var (
	// Long and distinct enough to be refused wherever they are, spaces and dots left out
	rudeInside = regexp.MustCompile(anyOf(`
		شرموط شراميط شرمط متناك منيوك منتاك منيك معرص تعريص عرصات قحبه قحاب كسمك كسمين كسختك كساختك كسخت كسامك كسعمك كسدينك
		زبري زبرك زبرين طيزك طيزي مطيز خولات مخنث لوطي ديوث عاهره عاهرات زانيه نيكني نيكك نيكه انيكك هنيكك بنيك
		ابنالكلب ابنكلب بنتالكلب ولادالكلب ابنالوسخ ابنالقحبه ابنالحرام ابنالمره ينعلدين يلعندين ينعلابو يلعنابو احا2 سكسي قضيب شواذ
		fuck fuk phuck motherfuck bitch pussy nigger nigga faggot whore penis vagina porn dildo blowjob handjob asshole arsehole cocksuck
		bastard wanker masturbat orgasm slut dickhead bullshit jerkoff hentai xvideo xnxx
		sharmot sharmout sharmut sharmoot sharameet sharamit shrmot charmout charmouta metnak mtnak metnaka mitnak manyok manyak manyoun manyook
		kosom kosomak kosommak ksomk kosomk kusomak kusomk kosomen kosok kosek kosokhtak ksokhtk kos5t a7ba qa7ba ka7ba 9a7ba kahba qahba
		khawal 5awal khawalat 5awalat mo3aras m3rs mu3aras me3aras 3ars 3arsa teezak tezak 6eezak teezk tizak zobry zobri zebby zobrak
		labwa ebnelkalb ebnkalb ibnelkalb ibnkalb bentelkalb welad elkalb ebnelwes5a ebnelweskha neekak nekak aneekak`))
	// Short ones, which are also parts of decent words («كسرى», «خولة», "Hassan"): only as a word by themselves, with
	// what is commonly joined to them
	rudeWord = regexp.MustCompile(`^(?:` +
		`(?:يا|ال|و|ب|ل|ف)*` + anyOf(`كس كسم كسمه كسمها كساس زب زبر زوبر زبي ازبار طيز طياز اطياز بز بزاز لبوه عرص عرصه شرج نيك ناك تناك نياك نيكو كلب كلبه كلاب حمار حماره حيوان وسخ وسخه احا خرا خره خراء شخاخ زفت غبي متخلف حقير سافل سافله واطي نجس منحط مومس بغي خنزير عبيط اهبل سكس بورن`) + `(?:ك|كم|ي|ه|ها|هم|ين)?` +
		`|(?:يا|ال)*خ+و+ل+(?:ك|ات|ين)?` + // not «خولة» or «الخولي»
		`|(?:el|al|ya)*` + anyOf(`kos kus koss kuss kosy zeb zeby zebi zob zobr zebr teez tez teezy tiz 6eez 6iz khwal 5wal 3rs nik neek nek nak naik manek kalb klb 7mar 7omar homar 7ywan 7aywan khara 5ara khra 5ra a7a a7eh wes5 wes5a weskh`) +
		`|` + anyOf(`fck fuq ass arse anal anus cum cock dick dik tit tits boob boobs sex sexy xxx cunt twat nude nudes rape rapist shit crap hoe homo gay fag nazi hitler wtf stfu kys idiot stupid moron pimp suck sucker`) + `(?:s|er|y)?` +
		`)$`)
)

// rude tells whether a name is indecent, however it is spelled out: «ك س م ك», "f.u.c.k", "sh4rm0ta"
func rude(name string) bool {
	p := plainName(name)
	joined := joiner.Replace(p)
	letters := strings.Trim(joined, "0123456789")
	if rudeInside.MatchString(joined) || rudeWord.MatchString(joined) || rudeWord.MatchString(letters) {
		return true
	}
	for _, w := range seps.Split(p, -1) {
		if rudeWord.MatchString(w) || rudeWord.MatchString(strings.Trim(w, "0123456789")) {
			return true
		}
	}
	return false
}
