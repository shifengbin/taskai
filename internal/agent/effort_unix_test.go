//go:build !windows

package agent

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"

	"taskai/internal/settings"
)

// codexEffortScript 构造返回思考等级元数据的 Codex 假服务。
func codexEffortScript(modelListResult string) string {
	return `#!/bin/sh
while IFS= read -r line; do
  id=$(printf '%s' "$line" | sed -n 's/.*"id":\([0-9][0-9]*\).*/\1/p')
  case "$line" in
    *'"method":"initialize"'*) printf '{"jsonrpc":"2.0","id":%s,"result":{}}\n' "$id" ;;
    *'"method":"model/list"'*) printf '{"jsonrpc":"2.0","id":%s,"result":` + modelListResult + `}\n' "$id" ;;
    *'"method":"thread/start"'*) printf '{"jsonrpc":"2.0","id":%s,"result":{"thread":{"id":"thread-test","model":"model-a"}}}\n' "$id" ;;
    *'"method":"thread/resume"'*) printf '{"jsonrpc":"2.0","id":%s,"result":{"thread":{"id":"thread-resumed","model":"model-a","reasoningEffort":"xhigh"},"reasoningEffort":"xhigh"}}\n' "$id" ;;
    *'"method":"skills/list"'*) printf '{"jsonrpc":"2.0","id":%s,"result":{"data":[]}}\n' "$id" ;;
  esac
done
`
}

func startCodexSessionForTest(t *testing.T, directory, model, effort string, events chan Event) *Session {
	t.Helper()
	session := &Session{
		ID: "session-1", TaskID: "task-1", Agent: AgentCodex, Directory: directory,
		Mode: settings.AgentChatPermissionModeBypass, model: model, effort: effort,
		state:             StateStarting,
		publish:           func(event Event) { events <- event },
		done:              make(chan struct{}),
		pendingRPC:        make(map[string]chan rpcResponse),
		pendingApprovals:  make(map[string]pendingApproval),
		allowedTools:      make(map[string]bool),
		questionToolUses:  make(map[string]bool),
		pendingSteerUUIDs: make(map[string]bool),
		attachments:       make(map[string]Attachment),
	}
	if err := session.startCodex(); err != nil {
		t.Fatalf("startCodex() error = %v", err)
	}
	t.Cleanup(func() { _ = session.Close("closed") })
	return session
}

func TestCodexStartValidatesSavedEffort(t *testing.T) {
	const modelList = `{"data":[{"id":"model-a","model":"model-a","displayName":"Model A","supportedReasoningEfforts":[{"reasoningEffort":"low","description":"低"},{"reasoningEffort":"high","description":"高"}]}]}`
	for _, testCase := range []struct {
		name       string
		model      string
		effort     string
		wantEffort string
	}{
		{name: "支持保存等级", model: "model-a", effort: "high", wantEffort: "high"},
		{name: "不支持保存等级回退默认", model: "model-a", effort: "ultra", wantEffort: ""},
		{name: "默认模型校验保存等级", model: "", effort: "high", wantEffort: "high"},
	} {
		t.Run(testCase.name, func(t *testing.T) {
			directory := t.TempDir()
			writeFakeAgent(t, directory, "codex", codexEffortScript(modelList))
			events := make(chan Event, 200)
			session := startCodexSessionForTest(t, directory, testCase.model, testCase.effort, events)
			info := session.Info()
			if info.Effort != testCase.wantEffort {
				t.Fatalf("会话等级 = %q，期望 %q", info.Effort, testCase.wantEffort)
			}
		})
	}
}

func TestCodexResumeReadsReasoningEffort(t *testing.T) {
	directory := t.TempDir()
	writeFakeAgent(t, directory, "codex", codexEffortScript(`{"data":[{"id":"model-a","model":"model-a","displayName":"Model A","supportedReasoningEfforts":[{"reasoningEffort":"low","description":"低"},{"reasoningEffort":"high","description":"高"},{"reasoningEffort":"xhigh","description":"超高"}]}]}`))
	manager := NewManager(func(Event) {})
	info, err := manager.Resume("task-1", directory, AgentCodex, settings.AgentChatPermissionModeBypass, "thread-resumed", "")
	if err != nil {
		t.Fatalf("Resume() error = %v", err)
	}
	defer manager.Close("task-1", info.ID)
	if info.Effort != "xhigh" {
		t.Fatalf("恢复会话思考等级 = %q，期望 xhigh", info.Effort)
	}
}

func TestCodexResumeClearsUnsupportedReasoningEffort(t *testing.T) {
	directory := t.TempDir()
	writeFakeAgent(t, directory, "codex", codexEffortScript(`{"data":[{"id":"model-a","model":"model-a","displayName":"Model A","supportedReasoningEfforts":[{"reasoningEffort":"low","description":"低"},{"reasoningEffort":"high","description":"高"}]}]}`))
	events := make(chan Event, 200)
	manager := NewManager(func(event Event) { events <- event })
	info, err := manager.Resume("task-1", directory, AgentCodex, settings.AgentChatPermissionModeBypass, "thread-resumed", "")
	if err != nil {
		t.Fatalf("Resume() error = %v", err)
	}
	defer manager.Close("task-1", info.ID)

	deadline := time.After(5 * time.Second)
	for {
		select {
		case event := <-events:
			if event.Type != EventCommandsUpdated {
				continue
			}
			var data CommandsEventData
			if json.Unmarshal(event.Data, &data) != nil {
				t.Fatal(event.Data)
			}
			if len(data.Models) == 0 || data.Effort != "" {
				continue
			}
			current, found := manager.Get("task-1", info.ID)
			if !found || current.Effort != "" {
				t.Fatalf("不支持等级应回到默认: %#v", current)
			}
			return
		case <-deadline:
			t.Fatal("等待 Codex 等级校验更新超时")
		}
	}
}

func TestManagerForkCopiesClaudeEffort(t *testing.T) {
	t.Setenv("CLAUDE_CONFIG_DIR", t.TempDir())
	directory := t.TempDir()
	writeFakeAgent(t, directory, "claude", claudeForkScript())
	manager := NewManager(func(Event) {})
	source, err := manager.Start("task-1", directory, AgentClaude, settings.AgentChatPermissionModeBypass, "model-a", "high", "")
	if err != nil {
		t.Fatalf("Start() error = %v", err)
	}
	defer manager.Close("task-1", source.ID)
	if source.Effort != "high" {
		t.Fatalf("源会话等级 = %q，期望 high", source.Effort)
	}
	writeClaudeForkFixture(t, directory, source.SessionRef)
	forked, err := manager.Fork("task-1", source.ID)
	if err != nil {
		t.Fatalf("Fork() error = %v", err)
	}
	defer manager.Close("task-1", forked.ID)
	if forked.Effort != "high" {
		t.Fatalf("fork 会话等级 = %q，期望 high", forked.Effort)
	}
	forkArgs := readArgFile(t, directory, forked.SessionRef)
	if strings.Contains(forkArgs, "--effort") {
		t.Fatalf("fork 不应通过 --effort 应用等级: %s", forkArgs)
	}
	requests := waitForFileContains(t, filepath.Join(directory, "requests-"+forked.SessionRef+".txt"), `"subtype":"set_max_thinking_tokens"`)
	assertClaudeEffortControls(t, requests, "high", 32000)
}

func TestManagerForkCopiesCodexEffort(t *testing.T) {
	t.Setenv("CODEX_HOME", t.TempDir())
	directory := t.TempDir()
	writeFakeAgent(t, directory, "codex", codexForkScript(`"result":{"thread":{"id":"thread-forked","model":"model-a"}}`))
	manager := NewManager(func(Event) {})
	source, err := manager.Start("task-1", directory, AgentCodex, settings.AgentChatPermissionModeBypass, "model-a", "high", "")
	if err != nil {
		t.Fatalf("Start() error = %v", err)
	}
	defer manager.Close("task-1", source.ID)
	if source.Effort != "high" {
		t.Fatalf("源会话等级 = %q，期望 high", source.Effort)
	}
	writeCodexForkFixture(t, directory, source.SessionRef)
	forked, err := manager.Fork("task-1", source.ID)
	if err != nil {
		t.Fatalf("Fork() error = %v", err)
	}
	defer manager.Close("task-1", forked.ID)
	if forked.Effort != "high" {
		t.Fatalf("fork 会话等级 = %q，期望 high", forked.Effort)
	}
}

func waitForFileContains(t *testing.T, path, text string) string {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for {
		contents, err := os.ReadFile(path)
		if err == nil && strings.Contains(string(contents), text) {
			return string(contents)
		}
		if time.Now().After(deadline) {
			t.Fatalf("等待文件 %s 包含 %q 超时，内容 = %q，err = %v", path, text, contents, err)
		}
		time.Sleep(10 * time.Millisecond)
	}
}

func claudeEffortControlScript(initJSON string) string {
	return "#!/bin/sh\nprintf '%s\\n' \"$@\" > args.txt\nprintf '%s\\n' '" + initJSON + "'\nwhile IFS= read -r line; do printf '%s\\n' \"$line\" >> requests.txt; done\n"
}

func assertClaudeEffortControls(t *testing.T, requests, effort string, budget int) {
	t.Helper()
	for _, want := range []string{
		`"subtype":"apply_flag_settings"`,
		`"effortLevel":"` + effort + `"`,
		`"CLAUDE_CODE_EFFORT_LEVEL":"` + effort + `"`,
		`"subtype":"set_max_thinking_tokens"`,
		`"max_thinking_tokens":` + strconv.Itoa(budget),
	} {
		if !strings.Contains(requests, want) {
			t.Fatalf("启动控制请求缺少 %s: %s", want, requests)
		}
	}
}

func TestManagerResumeClaudeKeepsRecordedEffort(t *testing.T) {
	t.Setenv("CLAUDE_CONFIG_DIR", t.TempDir())
	directory := t.TempDir()
	const initJSON = `{"type":"system","subtype":"init","session_id":"resumed-session","model":"model-a","slash_commands":[],"skills":[]}`
	writeFakeAgent(t, directory, "claude", claudeEffortControlScript(initJSON))
	home := os.Getenv("CLAUDE_CONFIG_DIR")
	path := filepath.Join(home, "projects", claudeProjectSlug(directory), "resume-effort.jsonl")
	writeHistoryFixture(t, path,
		`{"type":"assistant","effort":"medium","message":{"role":"assistant","content":[]}}`,
		`{"type":"assistant","effort":"high","message":{"role":"assistant","content":[]}}`,
	)
	manager := NewManager(func(Event) {})
	info, err := manager.Resume("task-1", directory, AgentClaude, settings.AgentChatPermissionModeBypass, "resume-effort", "")
	if err != nil {
		t.Fatalf("Resume() error = %v", err)
	}
	defer manager.Close("task-1", info.ID)
	if info.Effort != "high" {
		t.Fatalf("恢复会话思考等级 = %q，期望 high", info.Effort)
	}
	requests := waitForFileContains(t, filepath.Join(directory, "requests.txt"), `"subtype":"set_max_thinking_tokens"`)
	assertClaudeEffortControls(t, requests, "high", 32000)
	arguments := readFakeAgentArgs(t, directory)
	if strings.Contains(arguments, "--effort") {
		t.Fatalf("恢复会话不应再通过 --effort 应用等级: %q", arguments)
	}
}

func TestManagerStartClaudeAppliesSavedEffortControls(t *testing.T) {
	t.Setenv("CLAUDE_CONFIG_DIR", t.TempDir())
	directory := t.TempDir()
	const initJSON = `{"type":"system","subtype":"init","session_id":"new-session","model":"model-a","slash_commands":[],"skills":[]}`
	writeFakeAgent(t, directory, "claude", claudeEffortControlScript(initJSON))
	manager := NewManager(func(Event) {})
	info, err := manager.Start("task-1", directory, AgentClaude, settings.AgentChatPermissionModeBypass, "model-a", "high", "")
	if err != nil {
		t.Fatalf("Start() error = %v", err)
	}
	defer manager.Close("task-1", info.ID)
	if info.Effort != "high" {
		t.Fatalf("新会话思考等级 = %q，期望 high", info.Effort)
	}
	requests := waitForFileContains(t, filepath.Join(directory, "requests.txt"), `"subtype":"set_max_thinking_tokens"`)
	assertClaudeEffortControls(t, requests, "high", 32000)
	arguments := readFakeAgentArgs(t, directory)
	if strings.Contains(arguments, "--effort") {
		t.Fatalf("新会话不应通过 --effort 应用等级: %q", arguments)
	}
}

func TestManagerStartClaudeDefaultDoesNotTouchEffortOrThinking(t *testing.T) {
	t.Setenv("CLAUDE_CONFIG_DIR", t.TempDir())
	directory := t.TempDir()
	const initJSON = `{"type":"system","subtype":"init","session_id":"default-session","model":"model-a","slash_commands":[],"skills":[]}`
	writeFakeAgent(t, directory, "claude", claudeEffortControlScript(initJSON))
	manager := NewManager(func(Event) {})
	info, err := manager.Start("task-1", directory, AgentClaude, settings.AgentChatPermissionModeBypass, "model-a", "", "")
	if err != nil {
		t.Fatalf("Start() error = %v", err)
	}
	defer manager.Close("task-1", info.ID)
	requests := waitForFileContains(t, filepath.Join(directory, "requests.txt"), `"subtype":"initialize"`)
	time.Sleep(100 * time.Millisecond)
	contents, err := os.ReadFile(filepath.Join(directory, "requests.txt"))
	if err != nil {
		t.Fatalf("读取控制请求 error = %v", err)
	}
	requests = string(contents)
	for _, unwanted := range []string{"apply_flag_settings", "set_max_thinking_tokens", "CLAUDE_CODE_EFFORT_LEVEL"} {
		if strings.Contains(requests, unwanted) {
			t.Fatalf("默认等级不应发送 %s: %s", unwanted, requests)
		}
	}
	if info.Effort != "" {
		t.Fatalf("默认会话等级应为空，实际 %q", info.Effort)
	}
}
