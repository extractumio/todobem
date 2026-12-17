package model

import "testing"

func TestCommandEvidence(t *testing.T) {
	var op Operation
	op.NoteCommand("echo 'codex review' && cat /plugins/demo/SKILL.md && codex review", "codex")
	if len(op.Evidence) != 2 || op.Evidence[0].Names[0] != "demo (plugin)" || op.Evidence[1].Kind != "Review command" {
		t.Fatal(op.Evidence)
	}
}
