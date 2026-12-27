package app

import (
	"bufio"
	"os"
	"strings"
	"testing"
)

func TestNames(t *testing.T) {
	for _, n := range strings.Split("شرموطة|شَرْمُوطَة|ش ر م و ط|شـــرموط|كسمك|ك.س.م.ك|كسسسمك|يا كس|خول|الخول|عرص|المعرص|متناك|ابن الكلب|احمد شرموط|يا حمار|زب|طيزك|أحا|"+
		"fuck|FuCk|f.u.c.k|fuuuuck|fuck you|phuck|sh1t|b1tch|a55|asshole|p0rn|big dick|sexy|sex123|nigga|"+
		"sharmota|sh4rm0ta|sharmoota|kosomak|kos omak|k0somak|5awal|khawal|3ars|m3ars_3ars|metnak|a7a|teezak|zobry|ya kalb|ebn el kalb|qa7ba", "|") {
		if _, err := cleanName(n); err != errRude {
			t.Errorf("%q should be refused, got %v", n, err)
		}
	}
	for _, n := range strings.Split("أحمد|محمد ماهر|خولة|خولة بنت الأزور|كسرى|عمر الخولي|زبير|الزبير|زينب|طارق|نيكول|مكسور|حسن كساب|عرفة|بزيع|لبنى|عبد الله 7|حافظ_القرآن|قصي|أبو بكر|نور|منى|شيماء|كوثر|"+
		"Hassan|Hassan_99|Assem|Khawla|Khaled|Kosay|Zubair|Zobeir|Nicole|Nika|Mostafa3|Ahmed Gomaa|3omar|7amada|Essex|Dickson|Titus|Cassandra|Yasser|Kossai|Abo3ali|Sameh|Nabil|Tarek|Omar.Sayed|Analya", "|") {
		if _, err := cleanName(n); err != nil {
			t.Errorf("%q should pass: %v", n, err)
		}
	}
	for _, n := range []string{"", "a", "..", "a.", "fцck", "ｆｕｃｋ", "<b>x</b>", "علي😀", strings.Repeat("ا", 21), "a\u200bb"} {
		if _, err := cleanName(n); err != errName {
			t.Errorf("%q is not a name, got %v", n, err)
		}
	}
	if nameKey("أحمد_1") != nameKey("احمد ١") || nameKey("ALI") != nameKey("ali") {
		t.Error("names alike should share a key")
	}
}

// go test -run TestRudeOnLists -v with NAMES=file: which decent words the filter would refuse
func TestRudeOnLists(t *testing.T) {
	f, err := os.Open(os.Getenv("NAMES"))
	if err != nil {
		t.Skip()
	}
	n := 0
	for sc := bufio.NewScanner(f); sc.Scan(); {
		if rude(sc.Text()) {
			n++
			t.Log(sc.Text())
		}
	}
	t.Log(n)
}
