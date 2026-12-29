package agent

import (
	"strings"
	"testing"

	"taskai/internal/settings"
)

func TestAgentCatalogDescriptors(t *testing.T) {
	catalog := AgentCatalogSnapshot()
	if len(catalog.Agents) != 2 {
		t.Fatalf("agents = %d, want 2", len(catalog.Agents))
	}
	codex, found := GetAgentDescriptor(AgentCodex)
	if !found {
		t.Fatal("codex descriptor missing")
	}
	if codex.DisplayName != "Codex" || codex.Color != "violet" || codex.AutoMenuID != "auto.agent.codex" || codex.AutoMenuOrder != 0 {
		t.Fatalf("codex descriptor = %+v", codex)
	}
	if len(codex.PermissionModes) != 3 || codex.PermissionModes[0].Value != "bypass" || !codex.PermissionModes[0].Default {
		t.Fatalf("codex permission modes = %+v", codex.PermissionModes)
	}
	if !codex.Capabilities.Goal || !codex.Capabilities.Review || codex.Capabilities.RewindFiles || codex.Capabilities.RefreshUsage {
		t.Fatalf("codex capabilities = %+v", codex.Capabilities)
	}
	if len(codex.AppCommands) != 10 || len(codex.HandledCommands) == 0 || codex.LimitKindLabels["codex"] != "Codex 限额" {
		t.Fatalf("codex commands/labels = %+v %+v", codex.AppCommands, codex.LimitKindLabels)
	}
	claude, found := GetAgentDescriptor(AgentClaude)
	if !found {
		t.Fatal("claude descriptor missing")
	}
	if claude.DisplayName != "Claude" || len(claude.PermissionModes) != 6 || !claude.Capabilities.RefreshUsage || !claude.Capabilities.RewindFiles || !claude.Capabilities.BackgroundTaskStop {
		t.Fatalf("claude descriptor = %+v", claude)
	}
	if claude.Capabilities.Goal || claude.Capabilities.Review {
		t.Fatalf("claude should not declare codex-only capabilities: %+v", claude.Capabilities)
	}
	if _, found := GetAgentDescriptor("unknown"); found || IsRegisteredAgent("unknown") {
		t.Fatal("unknown agent should not be registered")
	}
	// 设置层默认权限模式必须与能力描述保持一致。
	for _, descriptor := range []AgentDescriptor{codex, claude} {
		modes := settings.AgentChatPermissionModes(descriptor.ID)
		if len(modes) != len(descriptor.PermissionModes) {
			t.Fatalf("%s permission modes mismatch: settings=%v descriptor=%v", descriptor.ID, modes, descriptor.PermissionModes)
		}
		for index, option := range descriptor.PermissionModes {
			if string(modes[index]) != option.Value {
				t.Fatalf("%s mode %d mismatch: settings=%s descriptor=%s", descriptor.ID, index, modes[index], option.Value)
			}
		}
	}
}

func TestAgentCapabilityErrorsAndErrorText(t *testing.T) {
	manager := NewManager(nil)
	if _, err := manager.Start("task-1", t.TempDir(), "unknown", settings.AgentChatPermissionModeBypass, "", "", ""); err == nil || !strings.Contains(err.Error(), "不支持的代理类型") {
		t.Fatalf("unknown agent start error = %v", err)
	}
	if _, err := manager.Start("task-1", t.TempDir(), AgentCodex, settings.AgentChatPermissionModePlan, "", "", ""); err == nil || !strings.Contains(err.Error(), "不支持的代理权限模式") {
		t.Fatalf("invalid mode error = %v", err)
	}
	if got := agentErrorText(AgentCodex, "Upstream gateway error: boom"); !strings.Contains(got, "提示：这是 Codex 上游模型网关返回的错误") {
		t.Fatalf("codex error text = %q", got)
	}
	if got := agentErrorText(AgentClaude, "Upstream gateway error: boom"); strings.Contains(got, "提示") {
		t.Fatalf("claude error text should stay unchanged: %q", got)
	}
}
