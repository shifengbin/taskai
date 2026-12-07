//go:build !windows

package agent

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"taskai/internal/settings"
)

func TestManagerStartsMultipleClaudeSessionsForSameTask(t *testing.T) {
	directory := t.TempDir()
	padding := strings.Repeat("x", 100*1024)
	initJSON := fmt.Sprintf(`{"type":"system","subtype":"init","session_id":"test-session","model":"test-model","slash_commands":["compact"],"skills":[],"pad":"%s"}`, padding)
	script := "#!/bin/sh\nprintf '%s\\n' '" + initJSON + "'\nwhile IFS= read -r line; do :; done\n"
	writeFakeAgent(t, directory, "claude", script)

	events := make(chan Event, 100)
	manager := NewManager(func(event Event) { events <- event })

	info, err := manager.Start("task-1", directory, AgentClaude, settings.AgentChatPermissionModeBypass, "")
	if err != nil {
		t.Fatalf("Start() error = %v", err)
	}
	if info.ID == "" || info.Agent != AgentClaude {
		t.Fatalf("Start() info = %#v", info)
	}

	ready := waitForEvent(t, events, func(event Event) bool {
		return event.Type == EventSessionReady && strings.Contains(string(event.Data), `"sessionRef":"test-session"`)
	})
	if ready.SessionID != info.ID {
		t.Fatalf("就绪事件会话 ID = %q，期望 %q", ready.SessionID, info.ID)
	}

	second, err := manager.Start("task-1", directory, AgentClaude, settings.AgentChatPermissionModeBypass, "")
	if err != nil {
		t.Fatalf("第二次 Start() error = %v", err)
	}
	if second.ID == info.ID {
		t.Fatalf("同一任务下应创建新会话，实际复用 %q", info.ID)
	}
	if _, found := manager.Get("task-1", second.ID); !found {
		t.Fatal("第二个会话未注册")
	}

	if err := manager.Close("task-1", second.ID); err != nil {
		t.Fatalf("Close(second) error = %v", err)
	}
	if err := manager.Close("task-1", info.ID); err != nil {
		t.Fatalf("Close() error = %v", err)
	}
	if _, found := manager.Get("task-1", info.ID); found {
		t.Fatal("关闭后会话仍然存在")
	}
}

func TestManagerStartsClaudeSessionWithCustomCommand(t *testing.T) {
	directory := t.TempDir()
	initJSON := `{"type":"system","subtype":"init","session_id":"custom-session","model":"test-model","slash_commands":[],"skills":[]}`
	script := "#!/bin/sh\nprintf '%s\\n' '" + initJSON + "'\nwhile IFS= read -r line; do :; done\n"
	customPath := filepath.Join(directory, "custom-claude")
	if err := os.WriteFile(customPath, []byte(script), 0o755); err != nil {
		t.Fatalf("WriteFile(custom-claude) error = %v", err)
	}

	events := make(chan Event, 100)
	manager := NewManager(func(event Event) { events <- event })
	info, err := manager.Start("task-1", directory, AgentClaude, settings.AgentChatPermissionModeBypass, customPath)
	if err != nil {
		t.Fatalf("Start() error = %v", err)
	}
	if info.Command != customPath {
		t.Fatalf("会话启动命令 = %q，期望 %q", info.Command, customPath)
	}
	waitForEvent(t, events, func(event Event) bool {
		return event.Type == EventSessionReady && event.SessionID == info.ID
	})
	if err := manager.Close("task-1", info.ID); err != nil {
		t.Fatalf("Close() error = %v", err)
	}
}

func TestManagerReportsMissingCustomCommand(t *testing.T) {
	directory := t.TempDir()
	manager := NewManager(func(Event) {})
	if _, err := manager.Start("task-1", directory, AgentClaude, settings.AgentChatPermissionModeBypass, filepath.Join(directory, "missing-claude")); err == nil {
		t.Fatal("自定义命令不存在时未返回错误")
	}
}

func TestManagerStartsCodexAppServerHandshake(t *testing.T) {
	directory := t.TempDir()
	script := `#!/bin/sh
while IFS= read -r line; do
  case "$line" in
    *'"id":1,'*'"method":"initialize"'*) printf '%s\n' '{"jsonrpc":"2.0","id":1,"result":{}}' ;;
    *'"id":2,'*'"method":"thread/start"'*) printf '%s\n' '{"jsonrpc":"2.0","id":2,"result":{"thread":{"id":"thread-test","model":"test-model"}}}' ;;
    *'"id":3,'*'"method":"skills/list"'*) printf '%s\n' '{"jsonrpc":"2.0","id":3,"result":{"data":[{"skills":[{"name":"test-skill","description":"测试技能","path":"/tmp/skill","enabled":true}]}]}}' ;;
    *'"id":4,'*'"method":"model/list"'*) printf '%s\n' '{"jsonrpc":"2.0","id":4,"result":{"data":[{"id":"test-model","model":"test-model","displayName":"Test Model","description":"测试模型"}]}}' ;;
  esac
done
`
	writeFakeAgent(t, directory, "codex", script)

	events := make(chan Event, 100)
	manager := NewManager(func(event Event) { events <- event })
	info, err := manager.Start("task-1", directory, AgentCodex, settings.AgentChatPermissionModeBypass, "")
	if err != nil {
		t.Fatalf("Start() error = %v", err)
	}
	if info.SessionRef != "thread-test" || info.Model != "test-model" {
		t.Fatalf("Codex 会话信息 = %#v", info)
	}
	if len(info.Skills) != 1 || info.Skills[0].Name != "test-skill" {
		t.Fatalf("Codex skill 列表 = %#v", info.Skills)
	}
	if info.State != StateIdle {
		t.Fatalf("Codex 会话状态 = %q", info.State)
	}
	if err := manager.Close("task-1", info.ID); err != nil {
		t.Fatalf("Close() error = %v", err)
	}
}

func TestManagerResumesCodexAppServerThread(t *testing.T) {
	directory := t.TempDir()
	script := `#!/bin/sh
while IFS= read -r line; do
  case "$line" in
    *'"id":1,'*'"method":"initialize"'*) printf '%s\n' '{"jsonrpc":"2.0","id":1,"result":{}}' ;;
    *'"id":2,'*'"method":"thread/resume"'*) printf '%s\n' '{"jsonrpc":"2.0","id":2,"result":{"thread":{"id":"thread-resumed","model":"test-model"}}}' ;;
    *'"id":3,'*'"method":"skills/list"'*) printf '%s\n' '{"jsonrpc":"2.0","id":3,"result":{"data":[]}}' ;;
    *'"id":4,'*'"method":"model/list"'*) printf '%s\n' '{"jsonrpc":"2.0","id":4,"result":{"data":[{"id":"test-model","model":"test-model","displayName":"Test Model","description":"测试模型"}]}}' ;;
  esac
done
`
	writeFakeAgent(t, directory, "codex", script)
	manager := NewManager(func(Event) {})
	info, err := manager.Resume("task-1", directory, AgentCodex, settings.AgentChatPermissionModeBypass, "thread-resumed", "")
	if err != nil {
		t.Fatalf("Resume() error = %v", err)
	}
	if info.SessionRef != "thread-resumed" {
		t.Fatalf("恢复后的线程 ID = %q", info.SessionRef)
	}
	manager.Close("task-1", info.ID)
}

func TestManagerResumesCodexWithCustomCommand(t *testing.T) {
	directory := t.TempDir()
	script := `#!/bin/sh
while IFS= read -r line; do
  case "$line" in
    *'"id":1,'*'"method":"initialize"'*) printf '%s\n' '{"jsonrpc":"2.0","id":1,"result":{}}' ;;
    *'"id":2,'*'"method":"thread/resume"'*) printf '%s\n' '{"jsonrpc":"2.0","id":2,"result":{"thread":{"id":"thread-resumed","model":"test-model"}}}' ;;
    *'"id":3,'*'"method":"skills/list"'*) printf '%s\n' '{"jsonrpc":"2.0","id":3,"result":{"data":[]}}' ;;
    *'"id":4,'*'"method":"model/list"'*) printf '%s\n' '{"jsonrpc":"2.0","id":4,"result":{"data":[{"id":"test-model","model":"test-model","displayName":"Test Model","description":"测试模型"}]}}' ;;
  esac
done
`
	customPath := filepath.Join(directory, "custom-codex")
	if err := os.WriteFile(customPath, []byte(script), 0o755); err != nil {
		t.Fatalf("WriteFile(custom-codex) error = %v", err)
	}
	manager := NewManager(func(Event) {})
	info, err := manager.Resume("task-1", directory, AgentCodex, settings.AgentChatPermissionModeBypass, "thread-resumed", customPath)
	if err != nil {
		t.Fatalf("Resume() error = %v", err)
	}
	if info.Command != customPath || info.SessionRef != "thread-resumed" {
		t.Fatalf("恢复后的会话信息 = %#v", info)
	}
	manager.Close("task-1", info.ID)
}

func writeFakeAgent(t *testing.T, directory, name, contents string) {
	t.Helper()
	path := filepath.Join(directory, name)
	if err := os.WriteFile(path, []byte(contents), 0o755); err != nil {
		t.Fatalf("WriteFile(%s) error = %v", name, err)
	}
	t.Setenv("PATH", directory+string(os.PathListSeparator)+os.Getenv("PATH"))
}

func TestManagerReportsUnexpectedAgentExit(t *testing.T) {
	directory := t.TempDir()
	script := "#!/bin/sh\nprintf '%s\\n' '{\"type\":\"system\",\"subtype\":\"init\",\"session_id\":\"test-session\",\"slash_commands\":[],\"skills\":[]}'\nexit 3\n"
	writeFakeAgent(t, directory, "claude", script)

	events := make(chan Event, 100)
	manager := NewManager(func(event Event) { events <- event })
	info, err := manager.Start("task-1", directory, AgentClaude, settings.AgentChatPermissionModeBypass, "")
	if err != nil {
		t.Fatalf("Start() error = %v", err)
	}
	waitForEvent(t, events, func(event Event) bool {
		return event.Type == EventExited && event.SessionID == info.ID
	})
	waitForEvent(t, events, func(event Event) bool {
		return event.Type == EventError && event.SessionID == info.ID
	})
	manager.Close("task-1", info.ID)
}

func waitForEvent(t *testing.T, events <-chan Event, match func(Event) bool) Event {
	t.Helper()
	timeout := time.After(5 * time.Second)
	for {
		select {
		case event := <-events:
			if match(event) {
				return event
			}
		case <-timeout:
			t.Fatal("等待代理事件超时")
			return Event{}
		}
	}
}
