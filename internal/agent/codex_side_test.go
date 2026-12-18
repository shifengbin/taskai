//go:build !windows

package agent

import (
	"strings"
	"testing"

	"taskai/internal/settings"
)

func codexSideScript() string {
	return `#!/bin/sh
while IFS= read -r line; do
  printf '%s\n' "$line" >> requests.txt
  id=$(printf '%s' "$line" | sed -n 's/.*"id":\([0-9]*\).*/\1/p')
  case "$line" in
    *'"method":"initialize"'*) printf '{"jsonrpc":"2.0","id":%s,"result":{}}\n' "$id" ;;
    *'"method":"thread/start"'*) printf '{"jsonrpc":"2.0","id":%s,"result":{"thread":{"id":"thread-main","model":"model-a"}}}\n' "$id" ;;
    *'"method":"thread/fork"'*) printf '{"jsonrpc":"2.0","id":%s,"result":{"thread":{"id":"thread-side","model":"model-a"}}}\n' "$id" ;;
    *'"method":"thread/resume"'*) printf '{"jsonrpc":"2.0","id":%s,"result":{"thread":{"id":"thread-main","model":"model-a"}}}\n' "$id" ;;
    *'"method":"skills/list"'*) printf '{"jsonrpc":"2.0","id":%s,"result":{"data":[]}}\n' "$id" ;;
    *'"method":"model/list"'*) printf '{"jsonrpc":"2.0","id":%s,"result":{"data":[{"id":"model-a","model":"model-a","displayName":"A","description":"A"}]}}\n' "$id" ;;
    *'"method":"turn/start"'*)
      printf '{"jsonrpc":"2.0","id":%s,"result":{"turn":{"id":"turn-side"}}}\n' "$id"
      case "$line" in
        *'"threadId":"thread-side"'*)
          printf '%s\n' '{"method":"item/completed","params":{"threadId":"thread-side","item":{"id":"side-msg","type":"agentMessage","text":"旁问答案"}}}'
          printf '%s\n' '{"method":"turn/completed","params":{"threadId":"thread-side","turn":{"id":"turn-side","status":"completed"}}}'
          ;;
      esac
      ;;
  esac
done
`
}

func drainEvents(events chan Event) []Event {
	drained := make([]Event, 0)
	for {
		select {
		case event := <-events:
			drained = append(drained, event)
		default:
			return drained
		}
	}
}

func TestManagerCodexSideQuestionUsesEphemeralForkAndReusesThread(t *testing.T) {
	t.Setenv("CODEX_HOME", t.TempDir())
	directory := t.TempDir()
	writeFakeAgent(t, directory, "codex", codexSideScript())
	events := make(chan Event, 200)
	manager := NewManager(func(event Event) { events <- event })
	source, err := manager.Start("task-1", directory, AgentCodex, settings.AgentChatPermissionModeBypass, "model-a", "", "")
	if err != nil {
		t.Fatalf("Start() error = %v", err)
	}
	defer manager.Close("task-1", source.ID)
	writeCodexForkFixture(t, directory, source.SessionRef)
	drainEvents(events)

	answer, err := manager.AskSideQuestion("task-1", source.ID, "这个项目是干什么的？", nil)
	if err != nil {
		t.Fatalf("AskSideQuestion() error = %v", err)
	}
	if answer != "旁问答案" {
		t.Fatalf("旁问答案 = %q", answer)
	}
	requests := readFakeAgentRequests(t, directory)
	forkLine := requestLineContaining(t, requests, `"method":"thread/fork"`)
	for _, want := range []string{
		`"threadId":"thread-main"`,
		`"ephemeral":true`,
		`"excludeTurns":true`,
		`"approvalPolicy":"never"`,
		`"sandbox":"read-only"`,
		"Side conversation boundary",
	} {
		if !strings.Contains(forkLine, want) {
			t.Fatalf("旁聊线程参数缺少 %q: %s", want, forkLine)
		}
	}
	turnLine := requestLineContaining(t, requests, `"method":"turn/start"`)
	if !strings.Contains(turnLine, `"threadId":"thread-side"`) || !strings.Contains(turnLine, "这个项目是干什么的？") {
		t.Fatalf("旁聊 turn/start 参数 = %s", turnLine)
	}
	for _, event := range drainEvents(events) {
		if event.Type == EventMessageDelta || event.Type == EventMessageCompleted || event.Type == EventTurnStarted || event.Type == EventTurnCompleted {
			t.Fatalf("旁聊事件不应进入主会话: %#v", event.Type)
		}
	}

	secondAnswer, err := manager.AskSideQuestion("task-1", source.ID, "再看下 README", nil)
	if err != nil || secondAnswer != "旁问答案" {
		t.Fatalf("第二次旁问结果 = %q / %v", secondAnswer, err)
	}
	requests = readFakeAgentRequests(t, directory)
	if count := strings.Count(requests, `"method":"thread/fork"`); count != 1 {
		t.Fatalf("多轮旁问应复用同一旁聊线程，thread/fork 次数 = %d", count)
	}
	if count := strings.Count(requests, `"method":"turn/start"`); count != 2 {
		t.Fatalf("旁聊 turn/start 次数 = %d，期望 2", count)
	}
}

func TestManagerCodexSideQuestionRequiresMainMessage(t *testing.T) {
	t.Setenv("CODEX_HOME", t.TempDir())
	directory := t.TempDir()
	writeFakeAgent(t, directory, "codex", codexSideScript())
	manager := NewManager(func(Event) {})
	source, err := manager.Start("task-1", directory, AgentCodex, settings.AgentChatPermissionModeBypass, "", "", "")
	if err != nil {
		t.Fatalf("Start() error = %v", err)
	}
	defer manager.Close("task-1", source.ID)
	if _, err := manager.AskSideQuestion("task-1", source.ID, "问题", nil); err == nil || !strings.Contains(err.Error(), "请先发送一条消息") {
		t.Fatalf("空会话旁问 error = %v", err)
	}
	requests := readFakeAgentRequests(t, directory)
	if strings.Contains(requests, `"method":"thread/fork"`) {
		t.Fatalf("空会话不应创建旁聊线程: %s", requests)
	}
}
