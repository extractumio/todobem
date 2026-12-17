package claude

import (
	"bytes"
	"encoding/json"
	"path/filepath"

	"github.com/extractumio/todobem/internal/model"
	"github.com/extractumio/todobem/internal/source"
)

func (p *laneParser) contextAttachment(line []byte) {
	type doc struct{ Name, Path, Content string }
	var r struct {
		Timestamp  string
		Attachment struct {
			Type, Content, SkillName string
			Names, SystemPrompt      []string
			Files, Skills            []doc
		}
	}
	head := line[:min(len(line), 256)]
	_, rest, ok := bytes.Cut(head, []byte(`"attachment":{"type":"`))
	if !ok {
		return
	}
	tag, _, _ := bytes.Cut(rest, []byte{'"'})
	switch string(tag) {
	case "skill_listing", "instructions", "invoked_skills", "prompt_snapshot", "skill_mention":
	default:
		return
	}
	if json.Unmarshal(line, &r) != nil {
		return
	}
	p.Decoded += int64(len(line))
	a := r.Attachment
	add := func(kind string, names []string, size int) {
		p.lane.Context = append(p.lane.Context, model.ContextEvent{T: source.ParseTS(r.Timestamp), Kind: kind, Names: names, Bytes: size})
	}
	switch a.Type {
	case "skill_mention":
		add("Skill mention", []string{a.SkillName}, 0)
	case "skill_listing":
		add("Skill catalog", a.Names, len(a.Content))
	case "instructions":
		for _, f := range a.Files {
			add("Instructions", []string{filepath.Base(f.Path)}, len(f.Content))
		}
	case "invoked_skills":
		for _, s := range a.Skills {
			add("Skill restored", []string{model.SkillLabel(s.Name, s.Path)}, len(s.Content))
		}
	case "prompt_snapshot":
		size := 0
		for _, s := range a.SystemPrompt {
			size += len(s)
		}
		add("System snapshot", nil, size)
	}
}
