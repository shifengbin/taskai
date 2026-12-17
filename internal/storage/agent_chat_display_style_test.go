package storage

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"taskai/internal/settings"
)

func TestRepositoryLoadsMissingAgentChatDisplayStyleAsUnset(t *testing.T) {
	dataPath := filepath.Join(t.TempDir(), "state.json")
	if err := os.WriteFile(dataPath, []byte(`{"tasks":[],"settings":{}}`), 0o600); err != nil {
		t.Fatalf("WriteFile() error = %v", err)
	}

	loaded, err := New(dataPath, settings.Default(t.TempDir())).Load()
	if err != nil {
		t.Fatalf("Load() error = %v", err)
	}
	if loaded.Settings.AgentChatDisplayStyle != settings.AgentChatDisplayStyleUnset {
		t.Fatalf("AgentChatDisplayStyle = %q，期望空值", loaded.Settings.AgentChatDisplayStyle)
	}
}

func TestRepositoryNormalizesInvalidAgentChatDisplayStyle(t *testing.T) {
	dataPath := filepath.Join(t.TempDir(), "state.json")
	if err := os.WriteFile(dataPath, []byte(`{"tasks":[],"settings":{"agentChatDisplayStyle":"unknown"}}`), 0o600); err != nil {
		t.Fatalf("WriteFile() error = %v", err)
	}

	loaded, err := New(dataPath, settings.Default(t.TempDir())).Load()
	if err != nil {
		t.Fatalf("Load() error = %v", err)
	}
	if loaded.Settings.AgentChatDisplayStyle != settings.AgentChatDisplayStyleUnset {
		t.Fatalf("AgentChatDisplayStyle = %q，期望空值", loaded.Settings.AgentChatDisplayStyle)
	}

	persisted, err := os.ReadFile(dataPath)
	if err != nil {
		t.Fatalf("ReadFile() error = %v", err)
	}
	if strings.Contains(string(persisted), "unknown") {
		t.Fatalf("设置文件仍保留非法样式: %s", persisted)
	}
}
