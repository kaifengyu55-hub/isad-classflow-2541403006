package bank

import (
	_ "embed"
	"encoding/json"
	"sync"
)

//go:embed bank.json
var rawBank []byte

type Chapter struct {
	Code  string `json:"code"`
	Title string `json:"title"`
	URL   string `json:"url"`
}

type Question struct {
	ID       int      `json:"id"`
	Category string   `json:"category"`
	Stem     string   `json:"stem"`
	Options  []string `json:"options"`
	Answer   int      `json:"answer"`
	Explain  string   `json:"explain"`
}

type Bank struct {
	Source    string     `json:"source"`
	Chapters  []Chapter  `json:"chapters"`
	Questions []Question `json:"questions"`
}

type PracticeItem struct {
	ID      int      `json:"id"`
	Stem    string   `json:"stem"`
	Options []string `json:"options"`
	Answer  int      `json:"answer"`
	Explain string   `json:"explain"`
}

type PracticeResponse struct {
	Chapter   Chapter        `json:"chapter"`
	Questions []PracticeItem `json:"questions"`
}

var (
	once     sync.Once
	instance *Bank
	loadErr  error
)

func Default() (*Bank, error) {
	once.Do(func() {
		var b Bank
		loadErr = json.Unmarshal(rawBank, &b)
		if loadErr == nil {
			instance = &b
		}
	})
	return instance, loadErr
}

func (b *Bank) FindChapter(code string) Chapter {
	for _, c := range b.Chapters {
		if c.Code == code {
			return c
		}
	}
	if len(b.Chapters) > 0 {
		return b.Chapters[0]
	}
	return Chapter{Code: "ch01", Title: "第 01 章 · 信息系统与智能体概述"}
}

func (b *Bank) PracticeQuestions(code string) PracticeResponse {
	ch := b.FindChapter(code)
	h := 0
	for _, r := range ch.Code {
		h = (h*31 + int(r)) % 9973
	}
	items := make([]PracticeItem, 0, 3)
	n := len(b.Questions)
	if n > 0 {
		for i := 0; i < 3; i++ {
			q := b.Questions[(h+i*19)%n]
			items = append(items, PracticeItem{
				ID:      q.ID,
				Stem:    q.Stem,
				Options: q.Options,
				Answer:  q.Answer,
				Explain: q.Explain,
			})
		}
	}
	return PracticeResponse{
		Chapter:   ch,
		Questions: items,
	}
}

func (b *Bank) MatchRef(refID int, stem string, correct int, options []string) *Question {
	for i := range b.Questions {
		q := &b.Questions[i]
		if q.ID != refID || q.Stem != stem || q.Answer != correct || len(q.Options) != len(options) {
			continue
		}
		same := true
		for j := range options {
			if q.Options[j] != options[j] {
				same = false
				break
			}
		}
		if same {
			return q
		}
	}
	return nil
}
