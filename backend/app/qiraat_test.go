package app

import (
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"
)

// a page answers with the simplified tawjih of its verses, and every reference to a text is to one that is there
func TestPageQiraat(t *testing.T) {
	r := httptest.NewRecorder()
	Handler().ServeHTTP(r, httptest.NewRequest("GET", "/api/qiraat/1", nil))
	var d struct {
		Easy   map[string]string `json:"easy"`
		Tawjih map[string]string `json:"tawjih"`
		V      map[string]struct {
			E  []int   `json:"e"`
			EM [][]int `json:"em"`
		} `json:"v"`
	}
	if err := json.Unmarshal(r.Body.Bytes(), &d); err != nil || r.Code != 200 {
		t.Fatal(r.Code, err)
	}
	if len(d.Tawjih) == 0 || len(d.V["1:4"].E) == 0 || len(d.Easy) == 0 {
		t.Fatalf("1:4 has no tawjih: %+v", d.V["1:4"])
	}
	for k, v := range qiraatData.V {
		var words []json.RawMessage
		if err := json.Unmarshal(v.W, &words); err != nil {
			t.Fatal(k, err)
		}
		if len(v.E) != len(v.EM) {
			t.Errorf("%s: %d texts, %d lists of words", k, len(v.E), len(v.EM))
		}
		for _, i := range v.E {
			if i < 0 || i >= len(qiraatData.Easy) {
				t.Errorf("%s: no text %d", k, i)
			}
		}
		for _, m := range v.EM {
			for _, w := range m {
				if w < 0 || w >= len(words) {
					t.Errorf("%s: no word %d", k, w)
				}
			}
		}
	}
	for i, h := range qiraatData.Easy {
		if strings.Count(h, "<p>") != strings.Count(h, "</p>") || strings.Count(h, "<span") != strings.Count(h, "</span>") {
			t.Errorf("text %d: tags are not closed", i)
		}
	}
}
