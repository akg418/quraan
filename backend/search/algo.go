package search

import (
	"container/heap"
	"sort"
)

// A posting is one word occurrence: verse index in the high bits, word position in the low 8.
// Sorting postings therefore orders by (verse, position).
type posting = uint32

func mkPost(v, w int) posting { return posting(v)<<8 | posting(w) }
func pv(p posting) int        { return int(p >> 8) }
func pw(p posting) int        { return int(p & 0xff) }

// gallop finds the first index >= from in a where a[i] >= x, by exponential then binary search:
// O(log d) where d is the distance moved — what makes skewed intersections fast.
func gallop(a []int, from, x int) int {
	step, hi := 1, from
	for hi < len(a) && a[hi] < x {
		from = hi + 1
		hi += step
		step <<= 1
	}
	if hi > len(a) {
		hi = len(a)
	}
	return from + sort.SearchInts(a[from:hi], x)
}

// intersect two sorted unique lists, galloping through the longer one.
func intersect(a, b []int) []int {
	if len(a) > len(b) {
		a, b = b, a
	}
	out := make([]int, 0, len(a))
	j := 0
	for _, x := range a {
		j = gallop(b, j, x)
		if j == len(b) {
			break
		}
		if b[j] == x {
			out = append(out, x)
		}
	}
	return out
}

// subtract b from a (both sorted).
func subtract(a, b []int) []int {
	out := make([]int, 0, len(a))
	j := 0
	for _, x := range a {
		for j < len(b) && b[j] < x {
			j++
		}
		if j < len(b) && b[j] == x {
			continue
		}
		out = append(out, x)
	}
	return out
}

// verseSet collapses sorted postings to sorted unique verse indexes.
func verseSet(ps []posting) []int {
	out := make([]int, 0)
	last := -1
	for _, p := range ps {
		if v := pv(p); v != last {
			out = append(out, v)
			last = v
		}
	}
	return out
}

// mergeK unions k sorted posting lists with a min-heap: O(N log k).
func mergeK(lists [][]posting) []posting {
	switch len(lists) {
	case 0:
		return nil
	case 1:
		return lists[0]
	}
	h := &cursorHeap{}
	total := 0
	for i, l := range lists {
		if len(l) > 0 {
			*h = append(*h, cursor{l[0], i, 0})
			total += len(l)
		}
	}
	heap.Init(h)
	out := make([]posting, 0, total)
	for h.Len() > 0 {
		c := (*h)[0]
		if len(out) == 0 || out[len(out)-1] != c.val {
			out = append(out, c.val)
		}
		if c.idx+1 < len(lists[c.list]) {
			(*h)[0] = cursor{lists[c.list][c.idx+1], c.list, c.idx + 1}
			heap.Fix(h, 0)
		} else {
			heap.Pop(h)
		}
	}
	return out
}

type cursor struct {
	val       posting
	list, idx int
}
type cursorHeap []cursor

func (h cursorHeap) Len() int           { return len(h) }
func (h cursorHeap) Less(i, j int) bool { return h[i].val < h[j].val }
func (h cursorHeap) Swap(i, j int)      { h[i], h[j] = h[j], h[i] }
func (h *cursorHeap) Push(x any)        { *h = append(*h, x.(cursor)) }
func (h *cursorHeap) Pop() any          { o := *h; x := o[len(o)-1]; *h = o[:len(o)-1]; return x }

// smallestWindow returns the minimal span (max-min) of word positions that contains at least one
// position from every list — the classic "smallest range covering k sorted lists" sweep.
func smallestWindow(lists [][]int) int {
	type item struct{ pos, list int }
	var all []item
	for i, l := range lists {
		for _, p := range l {
			all = append(all, item{p, i})
		}
	}
	sort.Slice(all, func(i, j int) bool { return all[i].pos < all[j].pos })
	need := len(lists)
	have := make([]int, need)
	covered, best, lo := 0, 1<<30, 0
	for hi := range all {
		if have[all[hi].list] == 0 {
			covered++
		}
		have[all[hi].list]++
		for covered == need {
			if d := all[hi].pos - all[lo].pos; d < best {
				best = d
			}
			have[all[lo].list]--
			if have[all[lo].list] == 0 {
				covered--
			}
			lo++
		}
	}
	return best
}

// editDistanceAtMost computes Levenshtein distance with a band of width k; returns k+1 if larger.
func editDistanceAtMost(a, b []rune, k int) int {
	if d := len(a) - len(b); d > k || -d > k {
		return k + 1
	}
	prev := make([]int, len(b)+1)
	cur := make([]int, len(b)+1)
	for j := range prev {
		prev[j] = j
	}
	for i := 1; i <= len(a); i++ {
		cur[0] = i
		rowMin := cur[0]
		for j := 1; j <= len(b); j++ {
			cost := 1
			if a[i-1] == b[j-1] {
				cost = 0
			}
			cur[j] = min(prev[j]+1, cur[j-1]+1, prev[j-1]+cost)
			rowMin = min(rowMin, cur[j])
		}
		if rowMin > k {
			return k + 1
		}
		prev, cur = cur, prev
	}
	return prev[len(b)]
}
