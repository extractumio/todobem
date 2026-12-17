package model

import (
	"path/filepath"
	"strings"

	"github.com/extractumio/todobem/internal/classify"
)

type CallSample struct {
	Skill string `json:"skill,omitempty"`
	T     int64  `json:"t"`
	Model string `json:"model,omitempty"`
	TokenUsage
}

// Bytes measure decoded text only. Catalog entries are availability, not use.
type ContextEvent struct {
	T     int64    `json:"t"`
	Kind  string   `json:"kind"`
	Names []string `json:"names,omitempty"`
	Bytes int      `json:"bytes,omitempty"`
}

func SkillLabel(name, path string) string {
	switch {
	case strings.Contains(path, "/.system/"):
		return name + " (system)"
	case strings.Contains(path, "/plugins/"):
		return name + " (plugin)"
	default:
		return name
	}
}

func (o *Operation) NoteRead(path string) {
	base := filepath.Base(path)
	kind := "Document read"
	if base == "SKILL.md" {
		kind = "Skill read"
		base = SkillLabel(filepath.Base(filepath.Dir(path)), path)
	} else if !strings.HasSuffix(strings.ToLower(base), ".md") {
		return
	}
	o.Evidence = append(o.Evidence, ContextEvent{T: o.Start, Kind: kind, Names: []string{base}})
}

func (o *Operation) NoteCommand(cmd, other string) {
	if !strings.Contains(cmd, other) && !strings.Contains(strings.ToLower(cmd), ".md") {
		return
	}
	classify.VisitCommands(cmd, func(base string, args []string) {
		switch base {
		case other:
			kind := "CLI call"
			if len(args) > 0 && args[0] == "review" {
				kind = "Review command"
			}
			o.Evidence = append(o.Evidence, ContextEvent{T: o.Start, Kind: kind, Names: []string{base}})
		case "cat", "head", "tail", "less", "more", "bat":
			for _, path := range args {
				o.NoteRead(path)
			}
		case "sed", "awk":
			if len(args) > 1 && !strings.HasPrefix(args[0], "-i") {
				o.NoteRead(args[len(args)-1])
			}
		}
	})
}
