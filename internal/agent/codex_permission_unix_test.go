//go:build !windows

package agent

import (
	"strings"
	"testing"
	"time"

	"taskai/internal/settings"
)

// codexPermissionIntegrationScript 构造按权限参数模拟审批行为的 Codex 假服务。
func codexPermissionIntegrationScript() string {
	return `#!/bin/sh
while IFS= read -r line; do
  printf '%s\n' "$line" >> requests.txt
  id=$(printf '%s' "$line" | sed -n 's/.*"id":\([0-9][0-9]*\).*/\1/p')
  case "$line" in
    *'"method":"initialize"'*) printf '{"jsonrpc":"2.0","id":%s,"result":{}}\n' "$id" ;;
    *'"method":"thread/resume"'*) printf '{"jsonrpc":"2.0","id":%s,"result":{"thread":{"id":"thread-resumed","model":"model-a"}}}\n' "$id" ;;
    *'"method":"skills/list"'*) printf '{"jsonrpc":"2.0","id":%s,"result":{"data":[]}}\n' "$id" ;;
    *'"method":"model/list"'*) printf '{"jsonrpc":"2.0","id":%s,"result":{"data":[{"id":"model-a","model":"model-a","displayName":"Model A"},{"id":"model-b","model":"model-b","displayName":"Model B"}]}}\n' "$id" ;;
    *'"method":"turn/start"'*)
      printf '{"jsonrpc":"2.0","id":%s,"result":{"turn":{"id":"turn-1"}}}\n' "$id"
      case "$line" in
        *'"approvalPolicy":"on-request"'*)
          printf '%s\n' '{"id":9001,"method":"item/commandExecution/requestApproval","params":{"threadId":"thread-resumed","command":"echo hi","reason":"需要执行命令"}}'
          ;;
      esac
      printf '%s\n' '{"method":"turn/completed","params":{"threadId":"thread-resumed","turn":{"id":"turn-1","status":"completed"}}}'
      ;;
  esac
done
`
}

// collectEventsThrough 收集事件直到匹配指定条件，返回途中收到的全部事件。
func collectEventsThrough(t *testing.T, events chan Event, match func(Event) bool) []Event {
	t.Helper()
	collected := make([]Event, 0)
	timeout := time.After(5 * time.Second)
	for {
		select {
		case event := <-events:
			collected = append(collected, event)
			if match(event) {
				return collected
			}
		case <-timeout:
			t.Fatal("等待代理事件超时")
			return collected
		}
	}
}

// drainFakeCodexChannel 丢弃通道里已有的事件。
func drainFakeCodexChannel(events chan Event) {
	for {
		select {
		case <-events:
		default:
			return
		}
	}
}

func hasEventType(events []Event, eventType string) bool {
	for _, event := range events {
		if event.Type == eventType {
			return true
		}
	}
	return false
}

func requestLinesContaining(requests, marker string) []string {
	matched := make([]string, 0)
	for _, line := range strings.Split(requests, "\n") {
		if strings.Contains(line, marker) {
			matched = append(matched, line)
		}
	}
	return matched
}

func TestCodexResumePermissionBehaviorIntegration(t *testing.T) {
	for _, testCase := range []struct {
		name           string
		mode           settings.AgentChatPermissionMode
		approvalPolicy string
		sandbox        string
		wantApproval   bool
	}{
		{
			name: "跳过权限恢复后不弹审批", mode: settings.AgentChatPermissionModeBypass,
			approvalPolicy: "never", sandbox: "danger-full-access", wantApproval: false,
		},
		{
			name: "需要审批恢复后显示审批", mode: settings.AgentChatPermissionModeApproval,
			approvalPolicy: "on-request", sandbox: "workspace-write", wantApproval: true,
		},
		{
			name: "只读分析恢复后使用只读沙箱", mode: settings.AgentChatPermissionModeReadOnly,
			approvalPolicy: "on-request", sandbox: "read-only", wantApproval: true,
		},
	} {
		t.Run(testCase.name, func(t *testing.T) {
			t.Setenv("CODEX_HOME", t.TempDir())
			directory := t.TempDir()
			writeFakeAgent(t, directory, "codex", codexPermissionIntegrationScript())
			events := make(chan Event, 200)
			manager := NewManager(func(event Event) { events <- event })
			info, err := manager.Resume("task-1", directory, AgentCodex, testCase.mode, "thread-resumed", "")
			if err != nil {
				t.Fatalf("Resume() error = %v", err)
			}
			defer manager.Close("task-1", info.ID)

			requests := readFakeAgentRequests(t, directory)
			resumeLine := requestLineContaining(t, requests, `"method":"thread/resume"`)
			for _, want := range []string{
				`"approvalPolicy":"` + testCase.approvalPolicy + `"`,
				`"sandbox":"` + testCase.sandbox + `"`,
			} {
				if !strings.Contains(resumeLine, want) {
					t.Fatalf("thread/resume 缺少 %q: %s", want, resumeLine)
				}
			}

			drainFakeCodexChannel(events)
			if err := manager.Send("task-1", info.ID, []InputPart{{Type: "text", Text: "执行工具"}}); err != nil {
				t.Fatalf("Send() error = %v", err)
			}
			collected := collectEventsThrough(t, events, func(event Event) bool {
				return event.Type == EventTurnCompleted
			})
			approvalRequested := hasEventType(collected, EventApprovalRequested)
			if approvalRequested != testCase.wantApproval {
				t.Fatalf("审批事件 = %v，期望 %v，事件 = %#v", approvalRequested, testCase.wantApproval, eventTypesOf(collected))
			}
		})
	}
}

func eventTypesOf(events []Event) []string {
	types := make([]string, 0, len(events))
	for _, event := range events {
		types = append(types, event.Type)
	}
	return types
}

func TestCodexSwitchModeIntegration(t *testing.T) {
	t.Setenv("CODEX_HOME", t.TempDir())
	directory := t.TempDir()
	writeFakeAgent(t, directory, "codex", codexPermissionIntegrationScript())
	events := make(chan Event, 200)
	manager := NewManager(func(event Event) { events <- event })
	info, err := manager.Resume("task-1", directory, AgentCodex, settings.AgentChatPermissionModeApproval, "thread-resumed", "")
	if err != nil {
		t.Fatalf("Resume() error = %v", err)
	}
	defer manager.Close("task-1", info.ID)
	drainFakeCodexChannel(events)

	sendAndCollect := func() []Event {
		t.Helper()
		if err := manager.Send("task-1", info.ID, []InputPart{{Type: "text", Text: "执行工具"}}); err != nil {
			t.Fatalf("Send() error = %v", err)
		}
		return collectEventsThrough(t, events, func(event Event) bool {
			return event.Type == EventTurnCompleted
		})
	}

	if collected := sendAndCollect(); !hasEventType(collected, EventApprovalRequested) {
		t.Fatalf("需要审批模式应显示审批: %#v", eventTypesOf(collected))
	}
	drainFakeCodexChannel(events)

	if err := manager.SetMode("task-1", info.ID, settings.AgentChatPermissionModeBypass); err != nil {
		t.Fatalf("SetMode(bypass) error = %v", err)
	}
	if collected := sendAndCollect(); hasEventType(collected, EventApprovalRequested) {
		t.Fatalf("切换到跳过权限后不应显示审批: %#v", eventTypesOf(collected))
	}
	drainFakeCodexChannel(events)

	if err := manager.SetMode("task-1", info.ID, settings.AgentChatPermissionModeApproval); err != nil {
		t.Fatalf("SetMode(approval) error = %v", err)
	}
	if collected := sendAndCollect(); !hasEventType(collected, EventApprovalRequested) {
		t.Fatalf("切换回需要审批后应显示审批: %#v", eventTypesOf(collected))
	}

	requests := readFakeAgentRequests(t, directory)
	if strings.Contains(requests, `"method":"thread/settings/update"`) {
		t.Fatalf("不应调用 thread/settings/update: %s", requests)
	}
	turnLines := requestLinesContaining(requests, `"method":"turn/start"`)
	if len(turnLines) != 3 {
		t.Fatalf("turn/start 次数 = %d，期望 3: %s", len(turnLines), requests)
	}
	for index, wantPolicy := range []string{"on-request", "never", "on-request"} {
		if !strings.Contains(turnLines[index], `"approvalPolicy":"`+wantPolicy+`"`) {
			t.Fatalf("第 %d 回合权限参数 = %s，期望 %q", index+1, turnLines[index], wantPolicy)
		}
	}
}

func TestCodexSwitchModelIntegration(t *testing.T) {
	t.Setenv("CODEX_HOME", t.TempDir())
	directory := t.TempDir()
	writeFakeAgent(t, directory, "codex", codexPermissionIntegrationScript())
	events := make(chan Event, 200)
	manager := NewManager(func(event Event) { events <- event })
	info, err := manager.Resume("task-1", directory, AgentCodex, settings.AgentChatPermissionModeBypass, "thread-resumed", "")
	if err != nil {
		t.Fatalf("Resume() error = %v", err)
	}
	defer manager.Close("task-1", info.ID)
	drainFakeCodexChannel(events)

	if err := manager.Send("task-1", info.ID, []InputPart{{Type: "text", Text: "第一回合"}}); err != nil {
		t.Fatalf("Send() error = %v", err)
	}
	collectEventsThrough(t, events, func(event Event) bool {
		return event.Type == EventTurnCompleted
	})
	drainFakeCodexChannel(events)

	if err := manager.SetModel("task-1", info.ID, "model-b"); err != nil {
		t.Fatalf("SetModel() error = %v", err)
	}
	if err := manager.Send("task-1", info.ID, []InputPart{{Type: "text", Text: "第二回合"}}); err != nil {
		t.Fatalf("Send() error = %v", err)
	}
	// SetModel 的 commands.updated 事件和下一回合事件一起校验，确保没有错误提示。
	collected := collectEventsThrough(t, events, func(event Event) bool {
		return event.Type == EventTurnCompleted
	})
	if hasEventType(collected, EventError) {
		t.Fatalf("切换模型后不应出现错误提示: %#v", eventTypesOf(collected))
	}

	requests := readFakeAgentRequests(t, directory)
	turnLines := requestLinesContaining(requests, `"method":"turn/start"`)
	if len(turnLines) != 2 {
		t.Fatalf("turn/start 次数 = %d，期望 2: %s", len(turnLines), requests)
	}
	if !strings.Contains(turnLines[0], `"model":"model-a"`) {
		t.Fatalf("第一回合模型 = %s，期望 model-a", turnLines[0])
	}
	if !strings.Contains(turnLines[1], `"model":"model-b"`) {
		t.Fatalf("第二回合模型 = %s，期望 model-b", turnLines[1])
	}
	if strings.Contains(requests, `"method":"thread/settings/update"`) {
		t.Fatalf("不应调用 thread/settings/update: %s", requests)
	}
}
