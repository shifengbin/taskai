//go:build !windows

package agent

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"taskai/internal/settings"
)

const claudeRestartFakeScript = `#!/bin/sh
printf '%s\n' "$@" >> args.log
if [ -n "$CONTEXT_MODE_DATA_DIR" ]; then
  printf '%s\n' "$CONTEXT_MODE_DATA_DIR" >> env.log
fi
sid=""
prev=""
for a in "$@"; do
  if [ "$prev" = "--session-id" ] || [ "$prev" = "--resume" ]; then
    sid="$a"
  fi
  prev="$a"
done
printf '%s\n' "{\"type\":\"system\",\"subtype\":\"init\",\"session_id\":\"$sid\",\"slash_commands\":[],\"skills\":[]}"
while IFS= read -r line; do :; done
`

func TestManagerTruncateClaudeRestartsWithSameSessionRef(t *testing.T) {
	home := t.TempDir()
	t.Setenv("CLAUDE_CONFIG_DIR", home)
	workspace := filepath.Join(home, "workspace")
	if err := os.MkdirAll(workspace, 0o700); err != nil {
		t.Fatal(err)
	}
	writeFakeAgent(t, workspace, "claude", claudeRestartFakeScript)
	events := make(chan Event, 200)
	manager := NewManager(func(event Event) { events <- event })
	info, err := manager.Start("task-1", workspace, AgentClaude, settings.AgentChatPermissionModeBypass, "", "", "")
	if err != nil {
		t.Fatalf("Start() error = %v", err)
	}
	waitForEvent(t, events, func(event Event) bool {
		return event.Type == EventSessionReady && event.SessionID == info.ID
	})
	sessionRef := info.SessionRef
	if sessionRef == "" {
		t.Fatal("会话 ID 为空")
	}
	path := filepath.Join(home, "projects", claudeProjectSlug(workspace), sessionRef+".jsonl")
	writeHistoryFixture(t, path,
		claudeUserLine("u1", "p1", 1, "第一句"),
		claudeAssistantLine("a1", "m1", "回复一"),
		claudeUserLine("u2", "p2", 2, "第二句"),
		claudeAssistantLine("a2", "m2", "回复二"),
	)
	session := manager.session("task-1", info.ID)
	if session == nil {
		t.Fatal("会话未注册")
	}
	outside := filepath.Join(t.TempDir(), "note.txt")
	if err := os.WriteFile(outside, []byte("附件内容"), 0o600); err != nil {
		t.Fatal(err)
	}
	attachments, err := session.addAttachments([]string{outside})
	if err != nil || len(attachments) != 1 {
		t.Fatalf("addAttachments() = %#v, err = %v", attachments, err)
	}
	attachmentPath := attachments[0].Path
	session.emit(EventUserMessage, UserMessageData{MessageID: "old-message", Text: "将被删掉"})
	if session.contextModeDir == "" {
		t.Fatal("未设置插件独立临时目录")
	}
	sentinel := filepath.Join(session.contextModeDir, "old-sentinel")
	if err := os.WriteFile(sentinel, []byte("old"), 0o600); err != nil {
		t.Fatal(err)
	}

	plan, err := manager.PlanTruncate("task-1", info.ID, "u2")
	if err != nil {
		t.Fatalf("PlanTruncate() error = %v", err)
	}
	if plan.DeleteCount != 2 || plan.DeleteFromMessageID != "u2" {
		t.Fatalf("截断计划 = %#v", plan)
	}
	page, err := manager.Truncate("task-1", info.ID, "u2")
	if err != nil {
		t.Fatalf("Truncate() error = %v", err)
	}
	if len(page.Items) != 2 || page.Items[0].Text != "第一句" || page.Items[1].Text != "回复一" {
		t.Fatalf("截断后历史 = %#v", page.Items)
	}
	contents, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(contents), "第二句") || strings.Contains(string(contents), "回复二") {
		t.Fatalf("原生记录未截断: %s", string(contents))
	}
	args := waitForFileContains(t, filepath.Join(workspace, "args.log"), "--resume\n"+sessionRef+"\n")
	if !strings.Contains(args, "--resume\n"+sessionRef+"\n") {
		t.Fatalf("原地恢复未使用同一会话 ID: %q", args)
	}
	updated, found := manager.Get("task-1", info.ID)
	if !found || updated.SessionRef != sessionRef || updated.State != StateIdle {
		t.Fatalf("截断后会话信息 = %#v, found = %t", updated, found)
	}
	if _, ok := session.attachments[attachments[0].ID]; !ok {
		t.Fatal("截断后附件映射丢失")
	}
	if _, err := os.Stat(attachmentPath); err != nil {
		t.Fatalf("截断后附件文件不可用: %v", err)
	}
	snapshot, ok := manager.Snapshot("task-1", info.ID)
	if !ok {
		t.Fatal("截断后无法获取快照")
	}
	for _, event := range snapshot.Events {
		if event.Type == EventUserMessage && strings.Contains(string(event.Data), "old-message") {
			t.Fatalf("截断后回放缓冲仍包含已删除消息: %s", string(event.Data))
		}
	}
	if snapshot.Seq == 0 {
		t.Fatal("截断后事件序号不应重置")
	}
	if _, err := os.Stat(sentinel); !os.IsNotExist(err) {
		t.Fatalf("截断重启后应清空插件旧数据目录: %v", err)
	}
	envContents, err := os.ReadFile(filepath.Join(workspace, "env.log"))
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(envContents), session.contextModeDir) {
		t.Fatalf("未向代理进程传入 CONTEXT_MODE_DATA_DIR: %q", string(envContents))
	}
	manager.Close("task-1", info.ID)
}

func codexTruncateFakeScript() string {
	return `#!/bin/sh
while IFS= read -r line; do
  id=$(printf '%s' "$line" | sed -n 's/.*"id":\([0-9][0-9]*\).*/\1/p')
  case "$line" in
    *'"method":"initialize"'*)
      printf '{"jsonrpc":"2.0","id":%s,"result":{}}\n' "$id" ;;
    *'"method":"thread/start"'*)
      printf '{"jsonrpc":"2.0","id":%s,"result":{"thread":{"id":"thread-test","model":"test-model","name":"线程标题"}}}\n' "$id" ;;
    *'"method":"skills/list"'*)
      printf '{"jsonrpc":"2.0","id":%s,"result":{"data":[]}}\n' "$id" ;;
    *'"method":"model/list"'*)
      printf '{"jsonrpc":"2.0","id":%s,"result":{"data":[{"id":"test-model","model":"test-model","displayName":"Test Model"}]}}\n' "$id" ;;
    *'"method":"thread/turns/list"'*)
      printf '{"jsonrpc":"2.0","id":%s,"result":{"data":[{"id":"turn-1","items":[{"type":"userMessage","id":"msg-u1"},{"type":"agentMessage","id":"msg-a1"}]},{"id":"turn-2","items":[{"type":"userMessage","id":"msg-u2"},{"type":"agentMessage","id":"msg-a2"}]}]}}\n' "$id" ;;
    *'"method":"thread/revert"'*)
      printf '%s\n' "$line" >> revert.log
      if [ "$CODEX_TEST_REVERT_ERROR" = "1" ]; then
        printf '{"jsonrpc":"2.0","id":%s,"error":{"code":-1,"message":"method not found"}}\n' "$id"
      else
        if [ -n "$CODEX_TEST_BRANCH_PATH" ]; then
          mkdir -p "$(dirname "$CODEX_TEST_BRANCH_PATH")"
          cwd=$(pwd)
          printf '{"ordinal":4,"type":"session_meta","timestamp":"2026-01-02T00:00:00Z","payload":{"session_id":"thread-test","id":"thread-test","cwd":"%s","timestamp":"2026-01-02T00:00:00Z"}}\n' "$cwd" > "$CODEX_TEST_BRANCH_PATH"
        fi
        printf '{"jsonrpc":"2.0","id":%s,"result":{"thread":{"id":"thread-test"}}}\n' "$id"
      fi ;;
  esac
done
`
}

func writeCodexTruncateFixture(t *testing.T, home, directory, sessionRef string) string {
	t.Helper()
	path := filepath.Join(home, "sessions", "2026", "01", "01", "rollout-2026-01-01T00-00-00-"+sessionRef+".jsonl")
	lines := []string{
		codexTestLine(map[string]any{
			"ordinal": 0, "type": "session_meta", "timestamp": "2026-01-01T00:00:00Z",
			"payload": map[string]any{"session_id": sessionRef, "cwd": directory, "timestamp": "2026-01-01T00:00:00Z"},
		}),
		codexTestLine(map[string]any{
			"ordinal": 1, "type": "response_item",
			"payload": map[string]any{
				"type": "message", "id": "msg_rollout_u1", "role": "user",
				"content": []map[string]any{{"type": "input_text", "text": "第一句"}},
			},
		}),
		codexTestLine(map[string]any{
			"ordinal": 2, "type": "event_msg",
			"payload": map[string]any{
				"type": "item_completed", "turn_id": "turn-1",
				"item": map[string]any{
					"type": "UserMessage", "id": "msg-u1",
					"content": []map[string]any{{"type": "text", "text": "第一句"}},
				},
			},
		}),
		codexTestLine(map[string]any{
			"ordinal": 3, "type": "response_item",
			"payload": map[string]any{
				"type": "message", "id": "msg-a1", "role": "assistant",
				"content": []map[string]any{{"type": "output_text", "text": "回复一"}},
			},
		}),
		codexTestLine(map[string]any{
			"ordinal": 4, "type": "response_item",
			"payload": map[string]any{
				"type": "message", "id": "msg_rollout_u2", "role": "user",
				"content": []map[string]any{{"type": "input_text", "text": "第二句"}},
			},
		}),
		codexTestLine(map[string]any{
			"ordinal": 5, "type": "event_msg",
			"payload": map[string]any{
				"type": "item_completed", "turn_id": "turn-2",
				"item": map[string]any{
					"type": "UserMessage", "id": "msg-u2",
					"content": []map[string]any{{"type": "text", "text": "第二句"}},
				},
			},
		}),
		codexTestLine(map[string]any{
			"ordinal": 6, "type": "response_item",
			"payload": map[string]any{
				"type": "message", "id": "msg-a2", "role": "assistant",
				"content": []map[string]any{{"type": "output_text", "text": "回复二"}},
			},
		}),
	}
	writeHistoryFixture(t, path, lines...)
	return path
}

func codexTestLine(value any) string {
	data, err := json.Marshal(value)
	if err != nil {
		panic(err)
	}
	return string(data)
}

func TestManagerTruncateCodexRevertsTurnAndKeepsThreadID(t *testing.T) {
	home := t.TempDir()
	t.Setenv("CODEX_HOME", home)
	workspace := filepath.Join(home, "workspace")
	if err := os.MkdirAll(workspace, 0o700); err != nil {
		t.Fatal(err)
	}
	writeFakeAgent(t, workspace, "codex", codexTruncateFakeScript())
	path := writeCodexTruncateFixture(t, home, workspace, "thread-test")
	branchPath := filepath.Join(filepath.Dir(path), "rollout-2026-01-02T00-00-00-thread-test_branch.jsonl")
	t.Setenv("CODEX_TEST_BRANCH_PATH", branchPath)
	events := make(chan Event, 200)
	manager := NewManager(func(event Event) { events <- event })
	info, err := manager.Start("task-1", workspace, AgentCodex, settings.AgentChatPermissionModeBypass, "", "", "")
	if err != nil {
		t.Fatalf("Start() error = %v", err)
	}
	waitForEvent(t, events, func(event Event) bool {
		return event.Type == EventSessionReady && event.SessionID == info.ID
	})

	plan, err := manager.PlanTruncate("task-1", info.ID, "msg-u2")
	if err != nil {
		t.Fatalf("PlanTruncate() error = %v", err)
	}
	if plan.DeleteCount != 2 || plan.AdjustedForTurnBoundary || plan.DeleteFromMessageID != "msg-u2" {
		t.Fatalf("Codex 普通消息截断计划 = %#v", plan)
	}
	session := manager.session("task-1", info.ID)
	session.recordMessageLocator([]InputPart{{Type: "text", Text: "追加", MessageID: "client-steer"}}, "turn-2", true)
	steerPlan, err := manager.PlanTruncate("task-1", info.ID, "client-steer")
	if err != nil {
		t.Fatalf("追加消息 PlanTruncate() error = %v", err)
	}
	if steerPlan.DeleteCount != 2 || !steerPlan.AdjustedForTurnBoundary || steerPlan.DeleteFromMessageID != "msg-u2" {
		t.Fatalf("Codex 追加消息截断计划 = %#v", steerPlan)
	}
	page, err := manager.Truncate("task-1", info.ID, "msg-u2")
	if err != nil {
		t.Fatalf("Truncate() error = %v", err)
	}
	if len(page.Items) != 2 || page.Items[0].Text != "第一句" || page.Items[1].Text != "回复一" {
		t.Fatalf("截断后 Codex 历史 = %#v", page.Items)
	}
	revertLog, err := os.ReadFile(filepath.Join(workspace, "revert.log"))
	if err != nil {
		t.Fatal(err)
	}
	revertText := string(revertLog)
	if !strings.Contains(revertText, `"threadId":"thread-test"`) || !strings.Contains(revertText, `"beforeTurnId":"turn-2"`) {
		t.Fatalf("thread/revert 参数 = %s", revertText)
	}
	updated, found := manager.Get("task-1", info.ID)
	if !found || updated.SessionRef != "thread-test" || updated.State != StateIdle {
		t.Fatalf("截断后 Codex 会话信息 = %#v", updated)
	}
	manager.Close("task-1", info.ID)
}

func TestManagerTruncateCodexPropagatesRevertError(t *testing.T) {
	home := t.TempDir()
	t.Setenv("CODEX_HOME", home)
	workspace := filepath.Join(home, "workspace")
	if err := os.MkdirAll(workspace, 0o700); err != nil {
		t.Fatal(err)
	}
	writeFakeAgent(t, workspace, "codex", codexTruncateFakeScript())
	path := writeCodexTruncateFixture(t, home, workspace, "thread-test")
	original, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	branchPath := filepath.Join(filepath.Dir(path), "rollout-2026-01-02T00-00-00-thread-test_branch.jsonl")
	t.Setenv("CODEX_TEST_BRANCH_PATH", branchPath)
	t.Setenv("CODEX_TEST_REVERT_ERROR", "1")
	events := make(chan Event, 200)
	manager := NewManager(func(event Event) { events <- event })
	info, err := manager.Start("task-1", workspace, AgentCodex, settings.AgentChatPermissionModeBypass, "", "", "")
	if err != nil {
		t.Fatalf("Start() error = %v", err)
	}
	waitForEvent(t, events, func(event Event) bool {
		return event.Type == EventSessionReady && event.SessionID == info.ID
	})
	if _, err := manager.Truncate("task-1", info.ID, "msg-u2"); err == nil || !strings.Contains(err.Error(), "method not found") {
		t.Fatalf("不支持的 thread/revert 错误 = %v", err)
	}
	contents, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if string(contents) != string(original) {
		t.Fatal("thread/revert 失败后不应修改原生记录")
	}
	updated, found := manager.Get("task-1", info.ID)
	if !found || updated.State != StateIdle {
		t.Fatalf("失败后会话状态 = %#v", updated)
	}
	manager.Close("task-1", info.ID)
}

func TestTruncateRejectsUnavailableSessionState(t *testing.T) {
	session, _ := newTestSession(AgentClaude)
	session.state = StateStarting
	session.working = false
	if err := session.ensureTruncateAllowed(); err == nil {
		t.Fatal("启动中的会话不应允许截断")
	}
	session.state = StateExited
	session.closed = true
	if _, err := session.planTruncate("u1"); err == nil {
		t.Fatal("已退出会话不应允许截断计划")
	}
}
