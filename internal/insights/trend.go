package insights

import "github.com/extractumio/todobem/internal/model"

// Trend excludes operation details, turn lists and active intervals.
type Trend struct {
	ID       string           `json:"id"`
	Source   string           `json:"source"`
	CLI      string           `json:"cli"`
	Started  int64            `json:"started"`
	Time     int64            `json:"time"`
	Tokens   model.TokenUsage `json:"tokens"`
	Changes  int              `json:"changes"`
	Verified bool             `json:"verified"`
	Pushes   int              `json:"pushes"`
	Agents   []AgentFacts     `json:"agents"`
}

func trend(f *Facts) Trend {
	t := Trend{ID: f.ID, Source: f.Source, CLI: f.CLI, Started: f.Started, Time: f.Root.InTurnMs, Tokens: f.Root.AllTokens, Changes: f.Delivery.Changes, Verified: f.Delivery.Verified, Pushes: len(f.Delivery.Pushes)}
	for _, a := range f.Agents {
		a.Active = nil
		t.Agents = append(t.Agents, a)
	}
	return t
}
