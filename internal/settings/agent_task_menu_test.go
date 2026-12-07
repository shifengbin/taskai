package settings

import (
	"errors"
	"reflect"
	"testing"
)

func TestDetectAgentCommandsChecksCandidatesIndependently(t *testing.T) {
	tests := []struct {
		name     string
		resolved map[string]string
		failed   map[string]error
		want     DetectedAgentCommands
	}{
		{
			name:     "两个命令都存在",
			resolved: map[string]string{"codex": "/tools/codex", "claude": "/tools/claude"},
			want:     DetectedAgentCommands{Codex: true, Claude: true},
		},
		{
			name:     "仅 Codex 存在",
			resolved: map[string]string{"codex": "/tools/codex"},
			want:     DetectedAgentCommands{Codex: true},
		},
		{
			name:     "仅 Claude 存在",
			resolved: map[string]string{"claude": "/tools/claude"},
			want:     DetectedAgentCommands{Claude: true},
		},
		{
			name: "两个命令都不存在",
			want: DetectedAgentCommands{},
		},
		{
			name:     "单个检测错误不影响另一个命令",
			resolved: map[string]string{"claude": `C:\tools\claude.cmd`},
			failed:   map[string]error{"codex": errors.New("PATH 不可读")},
			want:     DetectedAgentCommands{Claude: true},
		},
	}

	for _, current := range tests {
		t.Run(current.name, func(t *testing.T) {
			calls := make([]string, 0, 2)
			lookup := func(command string) (string, error) {
				calls = append(calls, command)
				if err := current.failed[command]; err != nil {
					return "", err
				}
				if path := current.resolved[command]; path != "" {
					return path, nil
				}
				return "", errors.New("命令不存在")
			}

			if got := DetectAgentCommands(lookup); got != current.want {
				t.Fatalf("DetectAgentCommands() = %#v，期望 %#v", got, current.want)
			}
			if want := []string{"codex", "claude"}; !reflect.DeepEqual(calls, want) {
				t.Fatalf("命令检测顺序 = %#v，期望 %#v", calls, want)
			}
		})
	}
}

func TestMergeDetectedAgentTaskMenuItemsAppendsExactDefaults(t *testing.T) {
	existing := append(DefaultTaskMenuItems(), TaskMenuItem{
		ID: "custom.deploy", Kind: TaskMenuItemKindCommand, Name: "部署", Command: "deploy", ShowTerminal: false,
	})

	merged, changed := MergeDetectedAgentTaskMenuItems(existing, DetectedAgentCommands{Codex: true, Claude: true})

	if !changed {
		t.Fatal("MergeDetectedAgentTaskMenuItems() changed = false，期望 true")
	}
	if got := merged[:len(existing)]; !reflect.DeepEqual(got, existing) {
		t.Fatalf("已有菜单项被修改 = %#v，期望 %#v", got, existing)
	}
	want := []TaskMenuItem{
		{
			ID: TaskMenuItemDetectedCodexID, Kind: TaskMenuItemKindAgentChat, Name: "codex", Agent: AgentKindCodex,
		},
		{
			ID: TaskMenuItemDetectedClaudeID, Kind: TaskMenuItemKindAgentChat, Name: "claude", Agent: AgentKindClaude,
		},
	}
	if got := merged[len(existing):]; !reflect.DeepEqual(got, want) {
		t.Fatalf("追加的代理菜单项 = %#v，期望 %#v", got, want)
	}
}

func TestMergeDetectedAgentTaskMenuItemsIsIdempotentByStableID(t *testing.T) {
	modifiedCodex := TaskMenuItem{
		ID: TaskMenuItemDetectedCodexID, Kind: TaskMenuItemKindCommand, Name: "我的 Codex", Command: "codex-wrapper",
		Arguments: []string{"--custom"}, ShowTerminal: false,
	}
	existing := []TaskMenuItem{
		fixedTaskMenuItem(TaskMenuItemEditTaskID),
		modifiedCodex,
		fixedTaskMenuItem(TaskMenuItemCreateTerminalID),
	}

	merged, changed := MergeDetectedAgentTaskMenuItems(existing, DetectedAgentCommands{Codex: true, Claude: true})

	if !changed {
		t.Fatal("缺少 Claude 自动项时 changed = false，期望 true")
	}
	if !reflect.DeepEqual(merged[:len(existing)], existing) {
		t.Fatalf("已有 Codex 自动项或位置被改变 = %#v", merged)
	}
	if got := merged[len(merged)-1]; got.ID != TaskMenuItemDetectedClaudeID {
		t.Fatalf("最后追加项 ID = %q，期望 %q", got.ID, TaskMenuItemDetectedClaudeID)
	}

	second, changed := MergeDetectedAgentTaskMenuItems(merged, DetectedAgentCommands{Codex: true, Claude: true})
	if changed {
		t.Fatal("重复合并 changed = true，期望 false")
	}
	if !reflect.DeepEqual(second, merged) {
		t.Fatalf("重复合并结果 = %#v，期望 %#v", second, merged)
	}
}

func TestMergeDetectedAgentTaskMenuItemsPreservesSimilarCustomItemsAndUnavailableEntries(t *testing.T) {
	existing := []TaskMenuItem{
		{ID: "custom.codex", Kind: TaskMenuItemKindCommand, Name: "codex", Command: "codex-wrapper", Arguments: []string{"--yolo"}, ShowTerminal: true},
		{ID: TaskMenuItemDetectedClaudeID, Kind: TaskMenuItemKindCommand, Name: "保留的 claude", Command: "claude-old", ShowTerminal: true},
	}

	merged, changed := MergeDetectedAgentTaskMenuItems(existing, DetectedAgentCommands{Codex: true})

	if !changed {
		t.Fatal("Codex 自动项缺失时 changed = false，期望 true")
	}
	if !reflect.DeepEqual(merged[:len(existing)], existing) {
		t.Fatalf("相似自定义项或不可用的已有 Claude 项被改变 = %#v", merged)
	}
	if got := merged[len(merged)-1]; got.ID != TaskMenuItemDetectedCodexID {
		t.Fatalf("追加项 ID = %q，期望 %q", got.ID, TaskMenuItemDetectedCodexID)
	}

	unchanged, changed := MergeDetectedAgentTaskMenuItems(existing, DetectedAgentCommands{})
	if changed || !reflect.DeepEqual(unchanged, existing) {
		t.Fatalf("无可用命令时结果 = (%#v, %t)，期望保留已有设置", unchanged, changed)
	}
}

func TestMergeDetectedAgentTaskMenuItemsAppendsChatItemsAlongsideExactCommands(t *testing.T) {
	existing := []TaskMenuItem{
		{ID: "custom.codex", Kind: TaskMenuItemKindCommand, Name: "我的代理", Command: "codex", Arguments: []string{"--custom"}},
		{ID: "custom.claude", Kind: TaskMenuItemKindCommand, Name: "另一个代理", Command: "claude"},
	}

	merged, changed := MergeDetectedAgentTaskMenuItems(existing, DetectedAgentCommands{Codex: true, Claude: true}, nil)

	if !changed {
		t.Fatal("已有精确命令时 changed = false，期望追加聊天项")
	}
	if !reflect.DeepEqual(merged[:len(existing)], existing) {
		t.Fatalf("已有命令项被修改 = %#v", merged[:len(existing)])
	}
	if got := []string{merged[len(merged)-2].ID, merged[len(merged)-1].ID}; !reflect.DeepEqual(got, []string{TaskMenuItemDetectedCodexID, TaskMenuItemDetectedClaudeID}) {
		t.Fatalf("追加项 ID = %#v", got)
	}
}

func TestMergeDetectedAgentTaskMenuItemsDoesNotTreatNameOrNonCommandKindAsConfigured(t *testing.T) {
	existing := []TaskMenuItem{
		{ID: "custom.named-codex", Kind: TaskMenuItemKindCommand, Name: "codex", Command: "codex-wrapper"},
		{ID: "custom.kind-claude", Kind: TaskMenuItemKindOpenFolder, Name: "claude", Command: "claude"},
	}

	merged, changed := MergeDetectedAgentTaskMenuItems(existing, DetectedAgentCommands{Codex: true, Claude: true}, nil)

	if !changed {
		t.Fatal("名称相同或非命令类型时 changed = false，期望追加自动项")
	}
	if got := []string{merged[len(merged)-2].ID, merged[len(merged)-1].ID}; !reflect.DeepEqual(got, []string{TaskMenuItemDetectedCodexID, TaskMenuItemDetectedClaudeID}) {
		t.Fatalf("追加自动项 ID = %#v", got)
	}
}

func TestMergeDetectedAgentTaskMenuItemsSkipsDismissedAutomaticItems(t *testing.T) {
	merged, changed := MergeDetectedAgentTaskMenuItems(nil, DetectedAgentCommands{Codex: true, Claude: true}, []string{TaskMenuItemDetectedCodexID})

	if !changed || len(merged) != 1 || merged[0].ID != TaskMenuItemDetectedClaudeID {
		t.Fatalf("删除记录抑制后的合并结果 = (%#v, %t)，期望只追加 Claude", merged, changed)
	}
}

func TestNormalizeTaskMenuItemsAcceptsDetectedAgentChatItems(t *testing.T) {
	normalized, err := NormalizeTaskMenuItems([]TaskMenuItem{
		{
			ID: TaskMenuItemDetectedCodexID, Kind: TaskMenuItemKindAgentChat, Name: " codex ",
			Command: "codex", Arguments: []string{"--yolo"}, ShowTerminal: true,
			BeforeScript: &TaskScript{Script: "ignored"},
		},
		{
			ID: TaskMenuItemDetectedClaudeID, Kind: TaskMenuItemKindAgentChat, Name: "claude",
		},
	})
	if err != nil {
		t.Fatalf("NormalizeTaskMenuItems() error = %v", err)
	}
	for _, item := range normalized {
		switch item.ID {
		case TaskMenuItemDetectedCodexID:
			if item.Kind != TaskMenuItemKindAgentChat || item.Agent != AgentKindCodex || item.Name != "codex" || item.Command != "" || len(item.Arguments) != 0 || item.ShowTerminal || item.BeforeScript != nil {
				t.Fatalf("Codex 聊天项规范化结果 = %#v", item)
			}
		case TaskMenuItemDetectedClaudeID:
			if item.Kind != TaskMenuItemKindAgentChat || item.Agent != AgentKindClaude || item.Name != "claude" {
				t.Fatalf("Claude 聊天项规范化结果 = %#v", item)
			}
		}
	}
}

func TestNormalizeTaskMenuItemsAcceptsCustomAgentChatItem(t *testing.T) {
	normalized, err := NormalizeTaskMenuItems([]TaskMenuItem{{
		ID: "custom.claude-chat", Kind: TaskMenuItemKindAgentChat, Name: " Claude 聊天 ",
		Agent: AgentKindClaude, Command: " /opt/claude/bin/claude ", Arguments: []string{"--ignored"},
		ShowTerminal: true, BeforeScript: &TaskScript{Script: "ignored"}, AfterScript: &TaskScript{Script: "ignored"},
	}})
	if err != nil {
		t.Fatalf("NormalizeTaskMenuItems() error = %v", err)
	}
	var got TaskMenuItem
	for _, item := range normalized {
		if item.ID == "custom.claude-chat" {
			got = item
		}
	}
	if got.Kind != TaskMenuItemKindAgentChat || got.Agent != AgentKindClaude || got.Name != "Claude 聊天" || got.Command != "/opt/claude/bin/claude" || len(got.Arguments) != 0 || got.ShowTerminal || got.BeforeScript != nil || got.AfterScript != nil {
		t.Fatalf("自建聊天项规范化结果 = %#v", got)
	}
}

func TestNormalizeTaskMenuItemsRejectsIncompleteCustomAgentChatItems(t *testing.T) {
	tests := []TaskMenuItem{
		{ID: "custom.agent", Kind: TaskMenuItemKindAgentChat, Name: "自定义聊天"},
		{ID: "custom.agent", Kind: TaskMenuItemKindAgentChat, Name: "自定义聊天", Agent: "gemini", Command: "gemini"},
		{ID: "custom.agent", Kind: TaskMenuItemKindAgentChat, Name: "自定义聊天", Agent: AgentKindClaude, Command: "  "},
	}
	for _, item := range tests {
		if _, err := NormalizeTaskMenuItems([]TaskMenuItem{item}); err == nil {
			t.Fatalf("不完整的自建聊天项未返回错误: %#v", item)
		}
	}
}

func TestMergeDetectedAgentTaskMenuItemsSkipsAgentsWithCustomChatItems(t *testing.T) {
	existing := []TaskMenuItem{
		{ID: "custom.claude-chat", Kind: TaskMenuItemKindAgentChat, Name: "Claude 聊天", Agent: AgentKindClaude, Command: "/opt/claude/bin/claude"},
	}

	merged, changed := MergeDetectedAgentTaskMenuItems(existing, DetectedAgentCommands{Codex: true, Claude: true})

	if !changed {
		t.Fatal("已有自建聊天项时 changed = false，期望补充 Codex")
	}
	if !reflect.DeepEqual(merged[:len(existing)], existing) {
		t.Fatalf("已有自建聊天项被修改 = %#v", merged[:len(existing)])
	}
	if len(merged) != len(existing)+1 || merged[len(existing)].ID != TaskMenuItemDetectedCodexID {
		t.Fatalf("自建 Claude 聊天项抑制后的合并结果 = %#v", merged)
	}

	second, changed := MergeDetectedAgentTaskMenuItems(merged, DetectedAgentCommands{Codex: true, Claude: true})
	if changed || !reflect.DeepEqual(second, merged) {
		t.Fatalf("重复合并结果 = (%#v, %t)，期望保持不变", second, changed)
	}
}

func TestMigrateDetectedAgentCommandMenuItems(t *testing.T) {
	defaultItems := []TaskMenuItem{
		{ID: TaskMenuItemDetectedCodexID, Kind: TaskMenuItemKindCommand, Name: "我的 Codex", Command: AgentKindCodex, Arguments: []string{"--yolo"}, ShowTerminal: true},
		{ID: TaskMenuItemDetectedClaudeID, Kind: TaskMenuItemKindCommand, Name: "claude", Command: AgentKindClaude, Arguments: []string{"--dangerously-skip-permissions"}, ShowTerminal: true},
	}
	migrated, changed := MigrateDetectedAgentCommandMenuItems(defaultItems)
	if !changed {
		t.Fatal("默认旧项未迁移")
	}
	if migrated[0].Kind != TaskMenuItemKindAgentChat || migrated[0].Agent != AgentKindCodex || migrated[0].Name != "我的 Codex" || migrated[0].Command != "" || migrated[0].Arguments != nil || migrated[0].ShowTerminal {
		t.Fatalf("Codex 迁移结果 = %#v", migrated[0])
	}
	if migrated[1].Kind != TaskMenuItemKindAgentChat || migrated[1].Agent != AgentKindClaude {
		t.Fatalf("Claude 迁移结果 = %#v", migrated[1])
	}

	modifiedItems := []TaskMenuItem{
		{ID: TaskMenuItemDetectedCodexID, Kind: TaskMenuItemKindCommand, Name: "codex", Command: "codex-wrapper", Arguments: []string{"--yolo"}, ShowTerminal: true},
		{ID: TaskMenuItemDetectedClaudeID, Kind: TaskMenuItemKindCommand, Name: "claude", Command: AgentKindClaude, Arguments: []string{"--dangerously-skip-permissions"}, ShowTerminal: false},
		{ID: "custom.codex", Kind: TaskMenuItemKindCommand, Name: "自定义", Command: AgentKindCodex, Arguments: []string{"--yolo"}, ShowTerminal: true},
	}
	unchanged, changed := MigrateDetectedAgentCommandMenuItems(modifiedItems)
	if changed || !reflect.DeepEqual(unchanged, modifiedItems) {
		t.Fatalf("修改过的旧项被迁移 = (%#v, %t)", unchanged, changed)
	}
}

func TestNormalizeAgentChatPermissionMode(t *testing.T) {
	cases := map[AgentChatPermissionMode]AgentChatPermissionMode{
		"":                              AgentChatPermissionModeBypass,
		"unknown":                       AgentChatPermissionModeBypass,
		AgentChatPermissionModeBypass:   AgentChatPermissionModeBypass,
		AgentChatPermissionModeApproval: AgentChatPermissionModeApproval,
	}
	for input, want := range cases {
		if got := NormalizeAgentChatPermissionMode(input); got != want {
			t.Errorf("NormalizeAgentChatPermissionMode(%q) = %q, want %q", input, got, want)
		}
	}
}
