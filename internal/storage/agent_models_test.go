package storage

import (
	"path/filepath"
	"reflect"
	"testing"

	"taskai/internal/settings"
)

func TestRepositoryAgentModelPreference(t *testing.T) {
	dataPath := filepath.Join(t.TempDir(), "state.json")
	repository := New(dataPath, settings.Default(t.TempDir()))

	if err := repository.SaveAgentModelPreference(settings.AgentKindClaude, "  claude-a  "); err != nil {
		t.Fatalf("保存 Claude 模型偏好 error = %v", err)
	}
	if err := repository.SaveAgentModelPreference(settings.AgentKindCodex, "codex-b"); err != nil {
		t.Fatalf("保存 Codex 模型偏好 error = %v", err)
	}

	data, err := repository.Load()
	if err != nil {
		t.Fatalf("Load() error = %v", err)
	}
	want := map[string]string{"claude": "claude-a", "codex": "codex-b"}
	if !reflect.DeepEqual(data.Settings.AgentModels, want) {
		t.Fatalf("AgentModels = %#v, want %#v", data.Settings.AgentModels, want)
	}

	if err := repository.SaveAgentModelPreference(settings.AgentKindClaude, "claude-c"); err != nil {
		t.Fatalf("更新 Claude 模型偏好 error = %v", err)
	}
	data, err = repository.Load()
	if err != nil {
		t.Fatalf("Load() error = %v", err)
	}
	want = map[string]string{"claude": "claude-c", "codex": "codex-b"}
	if !reflect.DeepEqual(data.Settings.AgentModels, want) {
		t.Fatalf("更新后 AgentModels = %#v, want %#v", data.Settings.AgentModels, want)
	}

	if err := repository.SaveAgentModelPreference("cursor", "some-model"); err == nil {
		t.Fatal("未知代理类型未返回错误")
	}
}

func TestRepositorySaveSettingsPreservesAgentModels(t *testing.T) {
	dataPath := filepath.Join(t.TempDir(), "state.json")
	repository := New(dataPath, settings.Default(t.TempDir()))
	if err := repository.SaveAgentModelPreference(settings.AgentKindClaude, "claude-a"); err != nil {
		t.Fatalf("保存模型偏好 error = %v", err)
	}

	current, err := repository.Load()
	if err != nil {
		t.Fatalf("Load() error = %v", err)
	}
	stale := current.Settings
	stale.AgentModels = nil

	saved, err := repository.SaveSettings(stale)
	if err != nil {
		t.Fatalf("SaveSettings() error = %v", err)
	}
	if got := saved.AgentModels[settings.AgentKindClaude]; got != "claude-a" {
		t.Fatalf("旧设置快照覆盖了模型偏好，Claude = %q", got)
	}

	reloaded, err := repository.Load()
	if err != nil {
		t.Fatalf("重新 Load() error = %v", err)
	}
	if got := reloaded.Settings.AgentModels[settings.AgentKindClaude]; got != "claude-a" {
		t.Fatalf("重新加载后 Claude = %q", got)
	}
}

func TestRepositoryAgentEffortPreference(t *testing.T) {
	dataPath := filepath.Join(t.TempDir(), "state.json")
	repository := New(dataPath, settings.Default(t.TempDir()))

	if err := repository.SaveAgentEffortPreference(settings.AgentKindClaude, "  high  "); err != nil {
		t.Fatalf("保存 Claude 等级偏好 error = %v", err)
	}
	if err := repository.SaveAgentEffortPreference(settings.AgentKindCodex, "low"); err != nil {
		t.Fatalf("保存 Codex 等级偏好 error = %v", err)
	}
	data, err := repository.Load()
	if err != nil {
		t.Fatalf("Load() error = %v", err)
	}
	want := map[string]string{"claude": "high", "codex": "low"}
	if !reflect.DeepEqual(data.Settings.AgentEfforts, want) {
		t.Fatalf("AgentEfforts = %#v, want %#v", data.Settings.AgentEfforts, want)
	}

	if err := repository.SaveAgentEffortPreference(settings.AgentKindClaude, ""); err != nil {
		t.Fatalf("清除 Claude 等级偏好 error = %v", err)
	}
	data, err = repository.Load()
	if err != nil {
		t.Fatalf("Load() error = %v", err)
	}
	want = map[string]string{"codex": "low"}
	if !reflect.DeepEqual(data.Settings.AgentEfforts, want) {
		t.Fatalf("清除后 AgentEfforts = %#v, want %#v", data.Settings.AgentEfforts, want)
	}
	if err := repository.SaveAgentEffortPreference("cursor", "high"); err == nil {
		t.Fatal("未知代理类型未返回错误")
	}
}

func TestRepositorySaveSettingsPreservesAgentEfforts(t *testing.T) {
	dataPath := filepath.Join(t.TempDir(), "state.json")
	repository := New(dataPath, settings.Default(t.TempDir()))
	if err := repository.SaveAgentEffortPreference(settings.AgentKindClaude, "high"); err != nil {
		t.Fatalf("保存等级偏好 error = %v", err)
	}
	current, err := repository.Load()
	if err != nil {
		t.Fatalf("Load() error = %v", err)
	}
	stale := current.Settings
	stale.AgentEfforts = nil

	saved, err := repository.SaveSettings(stale)
	if err != nil {
		t.Fatalf("SaveSettings() error = %v", err)
	}
	if got := saved.AgentEfforts[settings.AgentKindClaude]; got != "high" {
		t.Fatalf("旧设置快照覆盖了等级偏好，Claude = %q", got)
	}
}
