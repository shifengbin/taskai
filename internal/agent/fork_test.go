//go:build !windows

package agent

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"taskai/internal/settings"
)

func writeClaudeForkFixture(t *testing.T, directory, sessionRef string) {
	t.Helper()
	home := os.Getenv("CLAUDE_CONFIG_DIR")
	path := filepath.Join(home, "projects", claudeProjectSlug(directory), sessionRef+".jsonl")
	writeHistoryFixture(t, path,
		`{"type":"user","uuid":"u1","sessionId":"`+sessionRef+`","cwd":"`+directory+`","message":{"role":"user","content":[{"type":"text","text":"你好"}]}}`,
	)
}

func writeCodexForkFixture(t *testing.T, directory, sessionRef string) {
	t.Helper()
	home := os.Getenv("CODEX_HOME")
	path := filepath.Join(home, "sessions", "2026", "12", "16", "rollout-2026-12-16T00-00-00-"+sessionRef+".jsonl")
	writeHistoryFixture(t, path,
		`{"type":"session_meta","timestamp":"2026-12-16T00:00:00.000Z","payload":{"session_id":"`+sessionRef+`","id":"`+sessionRef+`","cwd":"`+directory+`"}}`,
		`{"type":"response_item","payload":{"type":"message","id":"m1","role":"user","content":[{"type":"input_text","text":"你好"}]}}`,
	)
}

func readArgFile(t *testing.T, directory, sessionRef string) string {
	t.Helper()
	deadline := time.Now().Add(3 * time.Second)
	for {
		contents, err := os.ReadFile(filepath.Join(directory, "args-"+sessionRef+".txt"))
		if err == nil {
			return string(contents)
		}
		if time.Now().After(deadline) {
			t.Fatalf("读取 %s 启动参数超时: %v", sessionRef, err)
		}
		time.Sleep(10 * time.Millisecond)
	}
}

func claudeForkScript() string {
	return `#!/bin/sh
sid=""
prev=""
for arg in "$@"; do
  if [ "$prev" = "--session-id" ]; then sid="$arg"; fi
  prev="$arg"
done
printf '%s\n' "$@" > "args-$sid.txt"
while IFS= read -r line; do printf '%s\n' "$line" >> "requests-$sid.txt"; done
`
}

func TestManagerForksClaudeSession(t *testing.T) {
	t.Setenv("CLAUDE_CONFIG_DIR", t.TempDir())
	directory := t.TempDir()
	writeFakeAgent(t, directory, "claude", claudeForkScript())
	manager := NewManager(func(Event) {})

	source, err := manager.Start("task-1", directory, AgentClaude, settings.AgentChatPermissionModeApproval, "model-a", "", "")
	if err != nil {
		t.Fatalf("Start() error = %v", err)
	}
	defer manager.Close("task-1", source.ID)
	writeClaudeForkFixture(t, directory, source.SessionRef)

	forked, err := manager.Fork("task-1", source.ID)
	if err != nil {
		t.Fatalf("Fork() error = %v", err)
	}
	defer manager.Close("task-1", forked.ID)
	if forked.ID == source.ID || forked.Agent != AgentClaude || forked.SessionRef == "" || forked.SessionRef == source.SessionRef {
		t.Fatalf("fork 会话信息 = %#v, source = %#v", forked, source)
	}
	if forked.Mode != settings.AgentChatPermissionModeApproval || forked.Model != "model-a" {
		t.Fatalf("fork 继承的权限/模型 = %q / %q", forked.Mode, forked.Model)
	}
	sourceArgs := readArgFile(t, directory, source.SessionRef)
	if strings.Contains(sourceArgs, "--fork-session") {
		t.Fatalf("源会话不应带 fork 参数: %s", sourceArgs)
	}
	forkArgs := readArgFile(t, directory, forked.SessionRef)
	for _, want := range []string{"--resume\n" + source.SessionRef, "--fork-session", "--session-id\n" + forked.SessionRef, "--model\nmodel-a"} {
		if !strings.Contains(forkArgs, want) {
			t.Fatalf("fork 启动参数缺少 %q: %s", want, forkArgs)
		}
	}
}

func TestManagerForkRejectsEmptyClaudeSession(t *testing.T) {
	t.Setenv("CLAUDE_CONFIG_DIR", t.TempDir())
	directory := t.TempDir()
	writeFakeAgent(t, directory, "claude", claudeForkScript())
	manager := NewManager(func(Event) {})
	source, err := manager.Start("task-1", directory, AgentClaude, settings.AgentChatPermissionModeBypass, "", "", "")
	if err != nil {
		t.Fatalf("Start() error = %v", err)
	}
	defer manager.Close("task-1", source.ID)
	if _, err := manager.Fork("task-1", source.ID); err == nil || !strings.Contains(err.Error(), "还没有可复制的内容") {
		t.Fatalf("空会话 Fork() error = %v", err)
	}
	manager.mu.Lock()
	sessionCount := len(manager.sessions)
	manager.mu.Unlock()
	if sessionCount != 1 {
		t.Fatalf("空会话 fork 后会话数 = %d，期望 1", sessionCount)
	}
}

func TestManagerForkFailureCleansUpClaudeSession(t *testing.T) {
	t.Setenv("CLAUDE_CONFIG_DIR", t.TempDir())
	directory := t.TempDir()
	writeFakeAgent(t, directory, "claude", claudeForkScript())
	manager := NewManager(func(Event) {})
	source, err := manager.Start("task-1", directory, AgentClaude, settings.AgentChatPermissionModeBypass, "", "", "")
	if err != nil {
		t.Fatalf("Start() error = %v", err)
	}
	defer manager.Close("task-1", source.ID)
	writeClaudeForkFixture(t, directory, source.SessionRef)
	sourceSession := manager.session("task-1", source.ID)
	sourceSession.mu.Lock()
	sourceSession.Command = filepath.Join(directory, "missing-claude")
	sourceSession.mu.Unlock()
	if _, err := manager.Fork("task-1", source.ID); err == nil {
		t.Fatal("fork 启动失败时应返回错误")
	}
	manager.mu.Lock()
	sessionCount := len(manager.sessions)
	manager.mu.Unlock()
	if sessionCount != 1 {
		t.Fatalf("fork 启动失败后会话数 = %d，期望 1", sessionCount)
	}
	if _, found := manager.Get("task-1", source.ID); !found {
		t.Fatal("fork 失败不应移除源会话")
	}
}

func codexForkScript(forkResponse string) string {
	return `#!/bin/sh
while IFS= read -r line; do
  printf '%s\n' "$line" >> requests.txt
  id=$(printf '%s' "$line" | sed -n 's/.*"id":\([0-9]*\).*/\1/p')
  case "$line" in
    *'"method":"initialize"'*) printf '{"jsonrpc":"2.0","id":%s,"result":{}}\n' "$id" ;;
    *'"method":"thread/start"'*) printf '{"jsonrpc":"2.0","id":%s,"result":{"thread":{"id":"thread-source","model":"model-a"}}}\n' "$id" ;;
    *'"method":"thread/fork"'*) printf '{"jsonrpc":"2.0","id":%s,` + forkResponse + `}\n' "$id" ;;
    *'"method":"thread/resume"'*) printf '{"jsonrpc":"2.0","id":%s,"result":{"thread":{"id":"thread-resumed","model":"model-a"}}}\n' "$id" ;;
    *'"method":"thread/delete"'*) printf '{"jsonrpc":"2.0","id":%s,"result":{}}\n' "$id" ;;
    *'"method":"skills/list"'*) printf '{"jsonrpc":"2.0","id":%s,"result":{"data":[]}}\n' "$id" ;;
    *'"method":"model/list"'*) printf '{"jsonrpc":"2.0","id":%s,"result":{"data":[{"id":"model-a","model":"model-a","displayName":"A","description":"A","supportedReasoningEfforts":[{"reasoningEffort":"low","description":"低"},{"reasoningEffort":"high","description":"高"}]}]}}\n' "$id" ;;
  esac
done
`
}

func TestManagerForksCodexThread(t *testing.T) {
	t.Setenv("CODEX_HOME", t.TempDir())
	directory := t.TempDir()
	writeFakeAgent(t, directory, "codex", codexForkScript(`"result":{"thread":{"id":"thread-forked","model":"model-a"}}`))
	manager := NewManager(func(Event) {})
	source, err := manager.Start("task-1", directory, AgentCodex, settings.AgentChatPermissionModeBypass, "model-a", "", "")
	if err != nil {
		t.Fatalf("Start() error = %v", err)
	}
	defer manager.Close("task-1", source.ID)
	if source.SessionRef != "thread-source" {
		t.Fatalf("源线程 = %q", source.SessionRef)
	}
	writeCodexForkFixture(t, directory, source.SessionRef)

	forked, err := manager.Fork("task-1", source.ID)
	if err != nil {
		t.Fatalf("Fork() error = %v", err)
	}
	defer manager.Close("task-1", forked.ID)
	if forked.ID == source.ID || forked.Agent != AgentCodex || forked.SessionRef != "thread-forked" {
		t.Fatalf("fork 会话信息 = %#v", forked)
	}
	requests := readFakeAgentRequests(t, directory)
	if strings.Contains(requests, `"method":"thread/resume"`) {
		t.Fatalf("fork 新会话不应恢复源进程占用的线程: %s", requests)
	}
	forkLine := requestLineContaining(t, requests, `"method":"thread/fork"`)
	for _, want := range []string{
		`"threadId":"thread-source"`,
		`"cwd":"` + directory + `"`,
		`"model":"model-a"`,
		`"approvalPolicy":"never"`,
		`"sandbox":"danger-full-access"`,
	} {
		if !strings.Contains(forkLine, want) {
			t.Fatalf("thread/fork 参数缺少 %q: %s", want, forkLine)
		}
	}
}

func TestManagerForkRejectsEmptyCodexThread(t *testing.T) {
	t.Setenv("CODEX_HOME", t.TempDir())
	directory := t.TempDir()
	writeFakeAgent(t, directory, "codex", codexForkScript(`"result":{"thread":{"id":"thread-forked","model":"model-a"}}`))
	manager := NewManager(func(Event) {})
	source, err := manager.Start("task-1", directory, AgentCodex, settings.AgentChatPermissionModeBypass, "", "", "")
	if err != nil {
		t.Fatalf("Start() error = %v", err)
	}
	defer manager.Close("task-1", source.ID)
	if _, err := manager.Fork("task-1", source.ID); err == nil || !strings.Contains(err.Error(), "还没有可复制的内容") {
		t.Fatalf("空 Codex 会话 Fork() error = %v", err)
	}
}

func TestManagerForkCodexFailureReturnsError(t *testing.T) {
	t.Setenv("CODEX_HOME", t.TempDir())
	directory := t.TempDir()
	writeFakeAgent(t, directory, "codex", codexForkScript(`"error":{"code":-1,"message":"fork failed"}`))
	manager := NewManager(func(Event) {})
	source, err := manager.Start("task-1", directory, AgentCodex, settings.AgentChatPermissionModeBypass, "", "", "")
	if err != nil {
		t.Fatalf("Start() error = %v", err)
	}
	defer manager.Close("task-1", source.ID)
	writeCodexForkFixture(t, directory, source.SessionRef)
	if _, err := manager.Fork("task-1", source.ID); err == nil || !strings.Contains(err.Error(), "复制 codex 线程") {
		t.Fatalf("fork 失败 error = %v", err)
	}
	manager.mu.Lock()
	sessionCount := len(manager.sessions)
	manager.mu.Unlock()
	if sessionCount != 1 {
		t.Fatalf("fork 失败后会话数 = %d，期望 1", sessionCount)
	}
	if _, found := manager.Get("task-1", source.ID); !found {
		t.Fatal("fork 失败不应移除源会话")
	}
}
