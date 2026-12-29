package desktopapi

import (
	"errors"
	"testing"

	"taskai/internal/agent"
	"taskai/internal/remote"
)

func TestGetAgentCatalogReturnsCapabilities(t *testing.T) {
	app := newApp(t.TempDir())
	catalog, err := app.GetAgentCatalog()
	if err != nil {
		t.Fatalf("GetAgentCatalog() error = %v", err)
	}
	if len(catalog.Agents) != 2 {
		t.Fatalf("agents = %d, want 2", len(catalog.Agents))
	}
	byID := make(map[string]agent.AgentDescriptor, len(catalog.Agents))
	for _, descriptor := range catalog.Agents {
		byID[descriptor.ID] = descriptor
	}
	if codex, found := byID[agent.AgentCodex]; !found || codex.DisplayName != "Codex" || !codex.Capabilities.Goal || len(codex.AppCommands) == 0 {
		t.Fatalf("codex descriptor = %+v", codex)
	}
	if claude, found := byID[agent.AgentClaude]; !found || claude.DisplayName != "Claude" || !claude.Capabilities.RewindFiles || len(claude.PermissionModes) != 6 {
		t.Fatalf("claude descriptor = %+v", claude)
	}
}

func TestAgentTimelineErrorMapping(t *testing.T) {
	cases := []struct {
		code   string
		status int
	}{
		{"agent_session_not_found", 404},
		{"session_history_not_found", 404},
		{"detail_expired", 404},
		{"invalid_cursor", 400},
		{"unsupported_view", 400},
		{"capability_unsupported", 400},
		{"session_history_unavailable", 500},
	}
	for _, testCase := range cases {
		mapped := mapAgentTimelineError(&agent.TimelineError{Code: testCase.code, Message: "失败"})
		var remoteErr *remote.Error
		if !errors.As(mapped, &remoteErr) {
			t.Fatalf("%s mapped error = %T", testCase.code, mapped)
		}
		if remoteErr.Status != testCase.status || remoteErr.Code != testCase.code || remoteErr.Message != "失败" {
			t.Fatalf("%s mapped = %+v", testCase.code, remoteErr)
		}
	}
	if mapAgentTimelineError(nil) != nil {
		t.Fatal("nil error should map to nil")
	}
}
