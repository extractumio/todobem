package codex

import (
	"bytes"
	"encoding/json"
	"regexp"
	"strings"

	"github.com/extractumio/todobem/internal/model"
)

func historyBoundary(line []byte) int64 {
	var h struct {
		Payload struct {
			Start int64 `json:"subagent_history_start_ordinal"`
		} `json:"payload"`
	}
	if json.Unmarshal(line, &h) != nil {
		return 0
	}
	return h.Payload.Start
}

var catalogRoot = regexp.MustCompile("(?m)^- `(r[0-9]+)` = `([^`\\n]+)`")
var catalogLine = regexp.MustCompile(`(?m)^- ([^ \n]+): [^\n]*?\(file: ([^\n]+SKILL\.md)\)`)

func (p *laneParser) contextMessage(line []byte, ts int64) {
	if !bytes.Contains(line, []byte("host_skills.instructions")) && !bytes.Contains(line, []byte("model.base_instructions")) {
		return
	}
	var r struct {
		Payload userMsg `json:"payload"`
	}
	if json.Unmarshal(line, &r) != nil || r.Payload.Role != "developer" {
		return
	}
	p.Decoded += int64(len(line))
	for _, kind := range r.Payload.Meta.Kinds {
		text := joinText(r.Payload.Content)
		switch kind {
		case "model.base_instructions":
			p.lane.Context = append(p.lane.Context, model.ContextEvent{T: ts, Kind: "Base instructions", Bytes: len(text)})
		case "host_skills.instructions":
			_, body, ok := strings.Cut(text, "<skills_instructions>")
			if !ok {
				continue
			}
			body, _, ok = strings.Cut(body, "</skills_instructions>")
			if !ok {
				continue
			}
			e := model.ContextEvent{T: ts, Kind: "Skill catalog", Bytes: len(body)}
			roots := make(map[string]string)
			for _, m := range catalogRoot.FindAllStringSubmatch(body, -1) {
				roots[m[1]] = m[2]
			}
			for _, m := range catalogLine.FindAllStringSubmatch(body, -1) {
				path := m[2]
				if root, rest, ok := strings.Cut(path, "/"); ok && roots[root] != "" {
					path = roots[root] + "/" + rest
				}
				e.Names = append(e.Names, model.SkillLabel(m[1], path))
			}
			p.lane.Context = append(p.lane.Context, e)
		}
	}
}

// noteSkillSelection records that a skill was actually invoked in the current turn: it sets the
// turn's Skill (so model.Derive can flag review turns) and drops a point marker. Attributed to the
// open turn — the injection always follows this turn's task_started and user message.
func (p *laneParser) noteSkillSelection(ts int64, name, path string, src *model.Src) {
	turn := p.turnID()
	if turn != "" {
		for i := len(p.lane.Turns) - 1; i >= 0; i-- {
			if p.lane.Turns[i].ID == turn {
				if p.lane.Turns[i].Skill == "" {
					p.lane.Turns[i].Skill = name
				}
				break
			}
		}
	}
	text := name
	if path != "" {
		text = name + "\n" + path
	}
	p.addMarker(ts, "skill", turn, text, name, src)
}
