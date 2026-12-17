package claude

import "github.com/extractumio/todobem/internal/model"

// ---- tokens

// countUsage counts one model call per assistant message: the lane's usage, the open turn's,
// and the re-read after an armed compaction (the same accounting as codex/tokens.go).
func (p *laneParser) countUsage(msg message, ts int64, skill string) {
	if msg.Usage == nil {
		return
	}
	u := model.TokenUsage{Input: msg.Usage.Input + msg.Usage.CacheRead + msg.Usage.CacheCreate, Cached: msg.Usage.CacheRead, CacheWrite: msg.Usage.CacheCreate, Output: msg.Usage.Output}
	u.Total = u.Input + u.Output
	if u.Total <= 0 {
		return
	}
	if msg.ID != "" && msg.ID == p.countedMsg {
		if skill != "" {
			p.lane.Calls[len(p.lane.Calls)-1].Skill = skill
		}
		d := model.TokenUsage{Input: u.Input - p.countedUse.Input, Cached: u.Cached - p.countedUse.Cached, CacheWrite: u.CacheWrite - p.countedUse.CacheWrite, Output: u.Output - p.countedUse.Output, Total: u.Total - p.countedUse.Total}
		if d == (model.TokenUsage{}) {
			return
		}
		p.countedUse = u
		if c := p.countedCompaction; c != nil {
			c.Tokens = &u
		}
		p.lastCall = u
		calls := p.lane.Calls
		calls[len(calls)-1].TokenUsage = u
		if t := p.turn; t != nil && t.Responses > 0 && t.Responses <= len(calls) {
			if t.Responses == 1 {
				t.First = &u
			}
			t.ContextPeak = 0
			for _, c := range calls[len(calls)-t.Responses:] {
				t.ContextPeak = max(t.ContextPeak, c.Input)
			}
		}
		p.lane.Tokens.Add(&d)
		if p.turn != nil && p.turn.Tokens != nil {
			p.turn.Tokens.Add(&d)
		}
		return
	}
	p.lane.Calls = append(p.lane.Calls, model.CallSample{Skill: skill, T: ts, Model: msg.Model, TokenUsage: u})
	p.countedMsg, p.countedUse = msg.ID, u
	if p.lane.Tokens == nil {
		p.lane.Tokens = &model.TokenUsage{}
	}
	p.lane.Tokens.Add(&u)
	p.lastCall = u
	p.countedCompaction = p.compaction
	if c := p.compaction; c != nil {
		re := u
		c.Tokens = &re
		p.compaction = nil
	}
	t := p.turn
	if t == nil || t.Status != "open" {
		return
	}
	if t.Tokens == nil {
		t.Tokens = &model.TokenUsage{}
	}
	t.Tokens.Add(&u)
	t.Responses++
	if t.First == nil {
		first := u
		t.First = &first
	}
	if u.Input > t.ContextPeak {
		t.ContextPeak = u.Input
	}
}
