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

	info, err := manager.Start("task-1", directory, AgentClaude, settings.AgentChatPermissionModeBypass, "", "", "")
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

	second, err := manager.Start("task-1", directory, AgentClaude, settings.AgentChatPermissionModeBypass, "", "", "")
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
	info, err := manager.Start("task-1", directory, AgentClaude, settings.AgentChatPermissionModeBypass, "", "", customPath)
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
	if _, err := manager.Start("task-1", directory, AgentClaude, settings.AgentChatPermissionModeBypass, "", "", filepath.Join(directory, "missing-claude")); err == nil {
		t.Fatal("自定义命令不存在时未返回错误")
	}
}

func TestManagerStartsCodexAppServerHandshake(t *testing.T) {
	directory := t.TempDir()
	script := `#!/bin/sh
while IFS= read -r line; do
  case "$line" in
    *'"id":1,'*'"method":"initialize"'*) printf '%s\n' '{"jsonrpc":"2.0","id":1,"result":{}}' ;;
    *'"id":2,'*'"method":"thread/start"'*) printf '%s\n' '{"jsonrpc":"2.0","id":2,"result":{"thread":{"id":"thread-test","model":"test-model","name":"线程标题"}}}' ;;
    *'"id":3,'*'"method":"skills/list"'*) printf '%s\n' '{"jsonrpc":"2.0","id":3,"result":{"data":[{"skills":[{"name":"test-skill","description":"测试技能","path":"/tmp/skill","enabled":true}]}]}}' ;;
    *'"id":4,'*'"method":"model/list"'*) printf '%s\n' '{"jsonrpc":"2.0","id":4,"result":{"data":[{"id":"test-model","model":"test-model","displayName":"Test Model","description":"测试模型"}]}}' ;;
  esac
done
`
	writeFakeAgent(t, directory, "codex", script)

	events := make(chan Event, 100)
	manager := NewManager(func(event Event) { events <- event })
	info, err := manager.Start("task-1", directory, AgentCodex, settings.AgentChatPermissionModeBypass, "", "", "")
	if err != nil {
		t.Fatalf("Start() error = %v", err)
	}
	if info.SessionRef != "thread-test" || info.Model != "test-model" || info.Title != "线程标题" {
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
    *'"id":2,'*'"method":"thread/resume"'*) printf '%s\n' '{"jsonrpc":"2.0","id":2,"result":{"thread":{"id":"thread-resumed","model":"test-model","name":"恢复标题"}}}' ;;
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
	if info.SessionRef != "thread-resumed" || info.Title != "恢复标题" {
		t.Fatalf("恢复后的线程信息 = %#v", info)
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

func TestManagerStartsClaudeWithModelArguments(t *testing.T) {
	const initJSON = `{"type":"system","subtype":"init","session_id":"test-session","model":"test-model","slash_commands":[],"skills":[]}`
	script := "#!/bin/sh\nprintf '%s\\n' \"$@\" > args.txt\nprintf '%s\\n' '" + initJSON + "'\nwhile IFS= read -r line; do :; done\n"

	for _, testCase := range []struct {
		name      string
		model     string
		wantModel bool
	}{
		{name: "带模型", model: "model-a", wantModel: true},
		{name: "default 不传模型", model: "default"},
		{name: "空模型不传", model: ""},
	} {
		t.Run(testCase.name, func(t *testing.T) {
			directory := t.TempDir()
			writeFakeAgent(t, directory, "claude", script)
			events := make(chan Event, 100)
			manager := NewManager(func(event Event) { events <- event })

			info, err := manager.Start("task-1", directory, AgentClaude, settings.AgentChatPermissionModeBypass, testCase.model, "", "")
			if err != nil {
				t.Fatalf("Start() error = %v", err)
			}
			waitForEvent(t, events, func(event Event) bool {
				return event.Type == EventSessionReady && event.SessionID == info.ID
			})
			arguments := readFakeAgentArgs(t, directory)
			if got := strings.Contains(arguments, "--model\nmodel-a"); got != testCase.wantModel {
				t.Fatalf("启动参数 = %q，包含模型 = %v，期望 %v", arguments, got, testCase.wantModel)
			}
			if err := manager.Close("task-1", info.ID); err != nil {
				t.Fatalf("Close() error = %v", err)
			}
		})
	}
}

func TestManagerResumeClaudeDoesNotPassModel(t *testing.T) {
	const initJSON = `{"type":"system","subtype":"init","session_id":"resumed-session","model":"test-model","slash_commands":[],"skills":[]}`
	script := "#!/bin/sh\nprintf '%s\\n' \"$@\" > args.txt\nprintf '%s\\n' '" + initJSON + "'\nwhile IFS= read -r line; do :; done\n"
	directory := t.TempDir()
	writeFakeAgent(t, directory, "claude", script)
	events := make(chan Event, 100)
	manager := NewManager(func(event Event) { events <- event })

	info, err := manager.Resume("task-1", directory, AgentClaude, settings.AgentChatPermissionModeBypass, "resume-session", "")
	if err != nil {
		t.Fatalf("Resume() error = %v", err)
	}
	waitForEvent(t, events, func(event Event) bool {
		return event.Type == EventSessionReady && event.SessionID == info.ID
	})
	arguments := readFakeAgentArgs(t, directory)
	if strings.Contains(arguments, "--model") {
		t.Fatalf("恢复会话不应传模型，启动参数 = %q", arguments)
	}
	if !strings.Contains(arguments, "--resume\nresume-session") {
		t.Fatalf("恢复会话缺少 --resume 参数，启动参数 = %q", arguments)
	}
	if err := manager.Close("task-1", info.ID); err != nil {
		t.Fatalf("Close() error = %v", err)
	}
}

func TestManagerStartsCodexWithAvailableModel(t *testing.T) {
	directory := t.TempDir()
	script := `#!/bin/sh
while IFS= read -r line; do
  printf '%s\n' "$line" >> requests.txt
  id=$(printf '%s' "$line" | sed -n 's/.*"id":\([0-9][0-9]*\).*/\1/p')
  case "$line" in
    *'"method":"initialize"'*) printf '%s\n' "{\"jsonrpc\":\"2.0\",\"id\":$id,\"result\":{}}" ;;
    *'"method":"model/list"'*) printf '%s\n' "{\"jsonrpc\":\"2.0\",\"id\":$id,\"result\":{\"data\":[{\"id\":\"model-a\",\"model\":\"model-a\",\"displayName\":\"Model A\"}]}}" ;;
    *'"method":"thread/start"'*) printf '%s\n' "{\"jsonrpc\":\"2.0\",\"id\":$id,\"result\":{\"thread\":{\"id\":\"thread-test\",\"model\":\"model-a\"}}}" ;;
    *'"method":"skills/list"'*) printf '%s\n' "{\"jsonrpc\":\"2.0\",\"id\":$id,\"result\":{\"data\":[]}}" ;;
  esac
done
`
	writeFakeAgent(t, directory, "codex", script)
	manager := NewManager(func(Event) {})
	info, err := manager.Start("task-1", directory, AgentCodex, settings.AgentChatPermissionModeBypass, "model-a", "", "")
	if err != nil {
		t.Fatalf("Start() error = %v", err)
	}
	if info.Model != "model-a" {
		t.Fatalf("会话模型 = %q，期望 model-a", info.Model)
	}
	requests := readFakeAgentRequests(t, directory)
	assertModelListBeforeThreadStart(t, requests)
	threadRequest := requestLineContaining(t, requests, `"method":"thread/start"`)
	if !strings.Contains(threadRequest, `"model":"model-a"`) {
		t.Fatalf("thread/start 未携带模型: %s", threadRequest)
	}
	manager.Close("task-1", info.ID)
}

func TestManagerStartsCodexWithoutUnavailableModel(t *testing.T) {
	directory := t.TempDir()
	script := codexScriptWithModelList(`{"jsonrpc":"2.0","id":$id,"result":{"data":[{"id":"model-b","model":"model-b","displayName":"Model B"}]}}`)
	writeFakeAgent(t, directory, "codex", script)
	manager := NewManager(func(Event) {})
	info, err := manager.Start("task-1", directory, AgentCodex, settings.AgentChatPermissionModeBypass, "model-a", "", "")
	if err != nil {
		t.Fatalf("Start() error = %v", err)
	}
	if info.Model != "model-b" {
		t.Fatalf("会话模型 = %q，期望默认 model-b", info.Model)
	}
	requests := readFakeAgentRequests(t, directory)
	assertModelListBeforeThreadStart(t, requests)
	threadRequest := requestLineContaining(t, requests, `"method":"thread/start"`)
	if strings.Contains(threadRequest, `"model"`) {
		t.Fatalf("模型不可用时 thread/start 不应携带模型: %s", threadRequest)
	}
	manager.Close("task-1", info.ID)
}

func TestManagerStartsCodexWithoutModelWhenValidationFails(t *testing.T) {
	directory := t.TempDir()
	script := codexScriptWithModelList(`{"jsonrpc":"2.0","id":$id,"error":{"code":-32601,"message":"method not found"}}`)
	writeFakeAgent(t, directory, "codex", script)
	manager := NewManager(func(Event) {})
	info, err := manager.Start("task-1", directory, AgentCodex, settings.AgentChatPermissionModeBypass, "model-a", "", "")
	if err != nil {
		t.Fatalf("Start() error = %v", err)
	}
	requests := readFakeAgentRequests(t, directory)
	assertModelListBeforeThreadStart(t, requests)
	threadRequest := requestLineContaining(t, requests, `"method":"thread/start"`)
	if strings.Contains(threadRequest, `"model"`) {
		t.Fatalf("模型校验失败时 thread/start 不应携带模型: %s", threadRequest)
	}
	manager.Close("task-1", info.ID)
}

func TestManagerResumeCodexDoesNotPassModel(t *testing.T) {
	directory := t.TempDir()
	writeFakeAgent(t, directory, "codex", codexResumeRequestsScript())
	manager := NewManager(func(Event) {})
	info, err := manager.Resume("task-1", directory, AgentCodex, settings.AgentChatPermissionModeBypass, "thread-resumed", "")
	if err != nil {
		t.Fatalf("Resume() error = %v", err)
	}
	requests := readFakeAgentRequests(t, directory)
	threadIndex := strings.Index(requests, `"method":"thread/resume"`)
	if threadIndex < 0 {
		t.Fatalf("没有发送 thread/resume: %s", requests)
	}
	threadRequest := requestLineContaining(t, requests, `"method":"thread/resume"`)
	if strings.Contains(threadRequest, `"model"`) {
		t.Fatalf("恢复会话不应携带模型: %s", threadRequest)
	}
	if strings.Contains(requests[:threadIndex], `"method":"model/list"`) {
		t.Fatalf("恢复会话不应在 thread/resume 前校验模型: %s", requests)
	}
	manager.Close("task-1", info.ID)
}

func TestManagerResumeCodexPassesPermissionParameters(t *testing.T) {
	for _, testCase := range []struct {
		name           string
		mode           settings.AgentChatPermissionMode
		approvalPolicy string
		sandbox        string
	}{
		{name: "跳过权限", mode: settings.AgentChatPermissionModeBypass, approvalPolicy: "never", sandbox: "danger-full-access"},
		{name: "需要审批", mode: settings.AgentChatPermissionModeApproval, approvalPolicy: "on-request", sandbox: "workspace-write"},
	} {
		t.Run(testCase.name, func(t *testing.T) {
			directory := t.TempDir()
			writeFakeAgent(t, directory, "codex", codexResumeRequestsScript())
			manager := NewManager(func(Event) {})
			info, err := manager.Resume("task-1", directory, AgentCodex, testCase.mode, "thread-resumed", "")
			if err != nil {
				t.Fatalf("Resume() error = %v", err)
			}
			defer manager.Close("task-1", info.ID)
			requests := readFakeAgentRequests(t, directory)
			threadRequest := requestLineContaining(t, requests, `"method":"thread/resume"`)
			for _, want := range []string{
				`"threadId":"thread-resumed"`,
				`"approvalPolicy":"` + testCase.approvalPolicy + `"`,
				`"sandbox":"` + testCase.sandbox + `"`,
			} {
				if !strings.Contains(threadRequest, want) {
					t.Fatalf("thread/resume 参数缺少 %q: %s", want, threadRequest)
				}
			}
		})
	}
}

// codexResumeRequestsScript 构造记录请求并响应恢复线程握手的 Codex 假服务。
func codexResumeRequestsScript() string {
	return `#!/bin/sh
while IFS= read -r line; do
  printf '%s\n' "$line" >> requests.txt
  id=$(printf '%s' "$line" | sed -n 's/.*"id":\([0-9][0-9]*\).*/\1/p')
  case "$line" in
    *'"method":"initialize"'*) printf '%s\n' "{\"jsonrpc\":\"2.0\",\"id\":$id,\"result\":{}}" ;;
    *'"method":"thread/resume"'*) printf '%s\n' "{\"jsonrpc\":\"2.0\",\"id\":$id,\"result\":{\"thread\":{\"id\":\"thread-resumed\",\"model\":\"model-b\"}}}" ;;
    *'"method":"skills/list"'*) printf '%s\n' "{\"jsonrpc\":\"2.0\",\"id\":$id,\"result\":{\"data\":[]}}" ;;
    *'"method":"model/list"'*) printf '%s\n' "{\"jsonrpc\":\"2.0\",\"id\":$id,\"result\":{\"data\":[]}}" ;;
  esac
done
`
}

// codexScriptWithModelList 构造一个固定返回指定 model/list 结果的 Codex 假服务。
func codexScriptWithModelList(modelListResult string) string {
	return `#!/bin/sh
while IFS= read -r line; do
  printf '%s\n' "$line" >> requests.txt
  id=$(printf '%s' "$line" | sed -n 's/.*"id":\([0-9][0-9]*\).*/\1/p')
  case "$line" in
    *'"method":"initialize"'*) printf '%s\n' "{\"jsonrpc\":\"2.0\",\"id\":$id,\"result\":{}}" ;;
    *'"method":"model/list"'*) printf '%s\n' "` + modelListResult + `" ;;
    *'"method":"thread/start"'*) printf '%s\n' "{\"jsonrpc\":\"2.0\",\"id\":$id,\"result\":{\"thread\":{\"id\":\"thread-test\",\"model\":\"model-b\"}}}" ;;
    *'"method":"skills/list"'*) printf '%s\n' "{\"jsonrpc\":\"2.0\",\"id\":$id,\"result\":{\"data\":[]}}" ;;
  esac
done
`
}

func assertModelListBeforeThreadStart(t *testing.T, requests string) {
	t.Helper()
	modelListIndex := strings.Index(requests, `"method":"model/list"`)
	threadIndex := strings.Index(requests, `"method":"thread/start"`)
	if modelListIndex < 0 || threadIndex < 0 {
		t.Fatalf("请求顺序不完整: %s", requests)
	}
	if modelListIndex > threadIndex {
		t.Fatalf("model/list 应在 thread/start 之前: %s", requests)
	}
}

func requestLineContaining(t *testing.T, requests, marker string) string {
	t.Helper()
	for _, line := range strings.Split(requests, "\n") {
		if strings.Contains(line, marker) {
			return line
		}
	}
	t.Fatalf("请求中没有 %s: %s", marker, requests)
	return ""
}

func readFakeAgentRequests(t *testing.T, directory string) string {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for {
		contents, err := os.ReadFile(filepath.Join(directory, "requests.txt"))
		if err == nil && strings.Contains(string(contents), `"method":"thread/`) {
			return string(contents)
		}
		if time.Now().After(deadline) {
			t.Fatalf("读取启动请求 error = %v，内容 = %q", err, contents)
		}
		time.Sleep(10 * time.Millisecond)
	}
}

func readFakeAgentArgs(t *testing.T, directory string) string {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for {
		contents, err := os.ReadFile(filepath.Join(directory, "args.txt"))
		if err == nil {
			return string(contents)
		}
		if time.Now().After(deadline) {
			t.Fatalf("读取启动参数 error = %v", err)
		}
		time.Sleep(10 * time.Millisecond)
	}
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
	info, err := manager.Start("task-1", directory, AgentClaude, settings.AgentChatPermissionModeBypass, "", "", "")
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
