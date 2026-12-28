package desktopapi

import (
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"taskai/internal/agent"
	"taskai/internal/task"
)

func writeFakeClaudeRewindScript(t *testing.T, directory, logFile string) {
	t.Helper()
	script := `#!/bin/sh
printf '%s\n' '{"type":"system","subtype":"init","session_id":"fake-claude","slash_commands":[],"skills":[]}'
while IFS= read -r line; do
  printf '%s\n' "$line" >> "` + logFile + `"
  case "$line" in
  *'"subtype":"rewind_files"'*)
    id=$(printf '%s' "$line" | sed -E 's/.*"request_id":"([^"]+)".*/\1/')
    printf '{"type":"control_response","response":{"subtype":"success","request_id":"%s","response":{"canRewind":true,"filesChanged":["/work/a.go"],"insertions":2,"deletions":1,"skippedLinks":1}}}\n' "$id"
    ;;
  esac
done
`
	path := filepath.Join(directory, "claude")
	if err := os.WriteFile(path, []byte(script), 0o755); err != nil {
		t.Fatalf("WriteFile(claude) error = %v", err)
	}
}

func writeFakeCodexControlScript(t *testing.T, directory, logFile string) {
	t.Helper()
	script := `#!/bin/sh
while IFS= read -r line; do
  printf '%s\n' "$line" >> "` + logFile + `"
  id=$(printf '%s' "$line" | sed -n 's/.*"id":\([0-9][0-9]*\).*/\1/p')
  case "$line" in
  *'"method":"initialize"'*) printf '{"jsonrpc":"2.0","id":%s,"result":{}}\n' "$id" ;;
  *'"method":"thread/start"'*'"ephemeral":true'*) printf '{"jsonrpc":"2.0","id":%s,"result":{"thread":{"id":"thread-title-1"}}}\n' "$id" ;;
  *'"method":"thread/start"'*) printf '{"jsonrpc":"2.0","id":%s,"result":{"thread":{"id":"thread-1"}}}\n' "$id" ;;
  *'"method":"thread/unsubscribe"'*) printf '{"jsonrpc":"2.0","id":%s,"result":null}\n' "$id" ;;
  *'"method":"skills/list"'*) printf '{"jsonrpc":"2.0","id":%s,"result":{"data":[]}}\n' "$id" ;;
  *'"method":"model/list"'*) printf '{"jsonrpc":"2.0","id":%s,"result":{"data":[]}}\n' "$id" ;;
  *'"method":"thread/goal/get"'*) printf '{"jsonrpc":"2.0","id":%s,"result":{"goal":null}}\n' "$id" ;;
  *'"method":"mcpServerStatus/list"'*) printf '{"jsonrpc":"2.0","id":%s,"result":{"data":[{"name":"fs","runtimeStatus":"connected","authStatus":"oAuth","tools":{"read":{}}}]}}\n' "$id" ;;
  *'"method":"config/mcpServer/reload"'*) printf '{"jsonrpc":"2.0","id":%s,"result":null}\n' "$id" ;;
  *'"method":"turn/start"'*'"threadId":"thread-title-1"'*)
    printf '{"jsonrpc":"2.0","id":%s,"result":{"turn":{"id":"turn-title"}}}\n' "$id"
    printf '%s\n' '{"method":"item/completed","params":{"threadId":"thread-title-1","item":{"id":"title-1","type":"agentMessage","text":"测试标题"}}}'
    printf '%s\n' '{"method":"turn/completed","params":{"threadId":"thread-title-1","turn":{"id":"turn-title","status":"completed"}}}'
    ;;
  *'"method":"turn/start"'*)
    printf '{"jsonrpc":"2.0","id":%s,"result":{"turn":{"id":"turn-1"}}}\n' "$id"
    printf '%s\n' '{"id":9001,"method":"mcpServer/elicitation/request","params":{"serverName":"fs","threadId":"thread-1","mode":"url","message":"请在浏览器授权","url":"https://example.com/auth","elicitationId":"el-1"}}'
    ;;
  *'"id":9001'*)
    printf '%s\n' '{"method":"turn/completed","params":{"threadId":"thread-1","turn":{"id":"turn-1","status":"completed"}}}'
    ;;
  *'"method":"review/start"'*)
    printf '{"jsonrpc":"2.0","id":%s,"result":{"reviewThreadId":"thread-1","turn":{"id":"turn-2"}}}\n' "$id"
    printf '%s\n' '{"method":"turn/completed","params":{"threadId":"thread-1","turn":{"id":"turn-2","status":"completed"}}}'
    ;;
  *'"method":"thread/name/set"'*) printf '{"jsonrpc":"2.0","id":%s,"result":{}}\n' "$id" ;;
  *'"method":"thread/goal/set"'*) printf '{"jsonrpc":"2.0","id":%s,"result":{"goal":{"threadId":"thread-1","objective":"测试目标","status":"active","tokensUsed":1,"timeUsedSeconds":2,"updatedAt":3}}}\n' "$id" ;;
  *'"method":"thread/goal/clear"'*) printf '{"jsonrpc":"2.0","id":%s,"result":{"cleared":true}}\n' "$id" ;;
  *'"method":"thread/compact/start"'*) printf '{"jsonrpc":"2.0","id":%s,"result":{}}\n' "$id" ;;
  *'"method":"thread/archive"'*) printf '{"jsonrpc":"2.0","id":%s,"result":{}}\n' "$id" ;;
  *'"method":"thread/delete"'*) printf '{"jsonrpc":"2.0","id":%s,"result":{}}\n' "$id" ;;
  esac
done
`
	path := filepath.Join(directory, "codex")
	if err := os.WriteFile(path, []byte(script), 0o755); err != nil {
		t.Fatalf("WriteFile(codex) error = %v", err)
	}
}

func rpcResult(t *testing.T, body []byte, target any) {
	t.Helper()
	var envelope struct {
		Result json.RawMessage `json:"result"`
	}
	if err := json.Unmarshal(body, &envelope); err != nil {
		t.Fatalf("解析远程响应失败: %v body=%s", err, body)
	}
	if err := json.Unmarshal(envelope.Result, target); err != nil {
		t.Fatalf("解析远程结果失败: %v result=%s", err, envelope.Result)
	}
}

func waitAgentEventData(t *testing.T, app *App, taskID, sessionID, eventType string, check func(json.RawMessage) bool) {
	t.Helper()
	waitForCondition(t, "事件 "+eventType, func() bool {
		snapshot, found := app.agents.Snapshot(taskID, sessionID)
		if !found {
			return false
		}
		for _, event := range snapshot.Events {
			if event.Type == eventType && (check == nil || check(event.Data)) {
				return true
			}
		}
		return false
	})
}

func TestRemoteClaudeRewindFiles(t *testing.T) {
	app := newAppWithoutActiveTaskTemplate(t, t.TempDir())
	scriptDir := t.TempDir()
	logFile := filepath.Join(t.TempDir(), "claude.log")
	writeFakeClaudeRewindScript(t, scriptDir, logFile)
	t.Setenv("PATH", scriptDir+string(os.PathListSeparator)+os.Getenv("PATH"))
	created, err := app.CreateTask("远程还原文件", "", task.DefaultColor)
	if err != nil {
		t.Fatalf("CreateTask() error = %v", err)
	}
	started := startTaskAndWait(t, app, created.ID)
	server, origin, token, _ := newRemoteTestServer(t, app)
	status, body, _ := postRemoteRPC(t, server.URL, origin, token, "StartAgentChat", []any{started.ID, "claude", ""})
	if status != http.StatusOK {
		t.Fatalf("远程启动失败: %d %s", status, body)
	}
	var session agent.SessionInfo
	rpcResult(t, body, &session)

	checkpointID := "123e4567-e89b-12d3-a456-426614174000"
	status, body, _ = postRemoteRPC(t, server.URL, origin, token, "RewindAgentChatFiles", []any{started.ID, session.ID, checkpointID})
	if status != http.StatusOK {
		t.Fatalf("远程还原文件失败: %d %s", status, body)
	}
	var result agent.RewindFilesResult
	rpcResult(t, body, &result)
	if !result.CanRewind || len(result.FilesChanged) != 1 || result.Insertions != 2 || result.Deletions != 1 || result.SkippedLinks != 1 {
		t.Fatalf("还原结果 = %#v", result)
	}
	content := readFileWhenContains(t, logFile, `"subtype":"rewind_files"`)
	if !strings.Contains(content, checkpointID) {
		t.Fatalf("还原请求缺少检查点 ID: %s", content)
	}
	waitAgentEventData(t, app, started.ID, session.ID, agent.EventNotice, func(raw json.RawMessage) bool {
		var notice agent.NoticeEventData
		return json.Unmarshal(raw, &notice) == nil && notice.Kind == "file-rewind"
	})

	// 归属校验：本机非所有者不能还原。
	if _, err := app.RewindAgentChatFiles(started.ID, session.ID, checkpointID); err == nil || !strings.Contains(err.Error(), "所有权") {
		t.Fatalf("本机非所有者还原应被拒绝: %v", err)
	}
	// 无法定位检查点返回 400。
	status, body, _ = postRemoteRPC(t, server.URL, origin, token, "RewindAgentChatFiles", []any{started.ID, session.ID, "not-a-uuid"})
	if status != http.StatusBadRequest || !strings.Contains(string(body), "无法定位消息检查点") {
		t.Fatalf("非法消息 ID 响应 = %d %s", status, body)
	}
}

func TestRemoteCodexMCPElicitationReviewGoalAndSessionCommands(t *testing.T) {
	t.Setenv("CODEX_HOME", t.TempDir())
	app := newAppWithoutActiveTaskTemplate(t, t.TempDir())
	scriptDir := t.TempDir()
	logFile := filepath.Join(t.TempDir(), "codex.log")
	writeFakeCodexControlScript(t, scriptDir, logFile)
	t.Setenv("PATH", scriptDir+string(os.PathListSeparator)+os.Getenv("PATH"))
	created, err := app.CreateTask("远程 Codex 控制", "", task.DefaultColor)
	if err != nil {
		t.Fatalf("CreateTask() error = %v", err)
	}
	started := startTaskAndWait(t, app, created.ID)
	server, origin, token, _ := newRemoteTestServer(t, app)
	status, body, _ := postRemoteRPC(t, server.URL, origin, token, "StartAgentChat", []any{started.ID, "codex", ""})
	if status != http.StatusOK {
		t.Fatalf("远程启动 Codex 失败: %d %s", status, body)
	}
	var session agent.SessionInfo
	rpcResult(t, body, &session)

	// 刷新 MCP 状态。
	status, body, _ = postRemoteRPC(t, server.URL, origin, token, "RefreshAgentChatMCP", []any{started.ID, session.ID})
	if status != http.StatusOK {
		t.Fatalf("刷新 MCP 失败: %d %s", status, body)
	}
	var servers []agent.MCPServerStatus
	rpcResult(t, body, &servers)
	if len(servers) != 1 || servers[0].Name != "fs" || servers[0].ToolCount == nil || *servers[0].ToolCount != 1 {
		t.Fatalf("MCP 状态 = %#v", servers)
	}
	logContent := readFileWhenContains(t, logFile, `"method":"config/mcpServer/reload"`)
	if !strings.Contains(logContent, `"detail":"toolsAndAuthOnly"`) {
		t.Fatalf("刷新未读取 MCP 列表: %s", logContent)
	}
	// 不支持还原的 Codex 会话返回 400。
	status, body, _ = postRemoteRPC(t, server.URL, origin, token, "RewindAgentChatFiles", []any{started.ID, session.ID, "123e4567-e89b-12d3-a456-426614174000"})
	if status != http.StatusBadRequest || !strings.Contains(string(body), "只有 Claude") {
		t.Fatalf("Codex 还原文件响应 = %d %s", status, body)
	}

	// 触发 MCP 授权请求并通过远程接口提交非法和合法动作。
	status, body, _ = postRemoteRPC(t, server.URL, origin, token, "SendAgentMessage", []any{started.ID, session.ID, []map[string]any{{"type": "text", "text": "触发授权"}}})
	if status != http.StatusOK {
		t.Fatalf("发送消息失败: %d %s", status, body)
	}
	waitAgentEventData(t, app, started.ID, session.ID, agent.EventElicitation, nil)
	status, body, _ = postRemoteRPC(t, server.URL, origin, token, "RespondAgentChatElicitation", []any{started.ID, session.ID, "9001", "bogus", nil})
	if status != http.StatusBadRequest {
		t.Fatalf("非法授权动作响应 = %d %s", status, body)
	}
	status, body, _ = postRemoteRPC(t, server.URL, origin, token, "RespondAgentChatElicitation", []any{started.ID, session.ID, "missing", "accept", nil})
	if status != http.StatusNotFound {
		t.Fatalf("不存在授权响应 = %d %s", status, body)
	}
	status, body, _ = postRemoteRPC(t, server.URL, origin, token, "RespondAgentChatElicitation", []any{started.ID, session.ID, "9001", "accept", nil})
	if status != http.StatusOK {
		t.Fatalf("提交 MCP 授权失败: %d %s", status, body)
	}
	responseLog := readFileWhenContains(t, logFile, `"action":"accept"`)
	if !strings.Contains(responseLog, `"id":9001`) {
		t.Fatalf("授权响应缺少请求 ID: %s", responseLog)
	}
	waitAgentEventData(t, app, started.ID, session.ID, agent.EventElicitationDone, nil)
	deadline := time.Now().Add(5 * time.Second)
	for {
		info, found := app.agents.Get(started.ID, session.ID)
		if found && info.State == agent.StateIdle {
			break
		}
		if time.Now().After(deadline) {
			content, _ := os.ReadFile(logFile)
			snapshot, _ := app.agents.Snapshot(started.ID, session.ID)
			rawEvents, _ := json.Marshal(snapshot.Events)
			t.Fatalf("授权回合未结束 found=%t state=%q log=%s events=%s", found, info.State, content, rawEvents)
		}
		time.Sleep(10 * time.Millisecond)
	}

	// 代码审查：合法目标成功，非法目标 400。
	status, body, _ = postRemoteRPC(t, server.URL, origin, token, "StartAgentChatReview", []any{started.ID, session.ID, map[string]any{"type": "uncommittedChanges"}})
	if status != http.StatusOK {
		t.Fatalf("启动审查失败: %d %s", status, body)
	}
	readFileWhenContains(t, logFile, `"method":"review/start"`)
	waitForCondition(t, "审查回合结束", func() bool {
		info, found := app.agents.Get(started.ID, session.ID)
		return found && info.State == agent.StateIdle
	})
	status, body, _ = postRemoteRPC(t, server.URL, origin, token, "StartAgentChatReview", []any{started.ID, session.ID, map[string]any{"type": "baseBranch", "branch": ""}})
	if status != http.StatusBadRequest || !strings.Contains(string(body), "基准分支") {
		t.Fatalf("非法审查目标响应 = %d %s", status, body)
	}

	// 重命名与目标设置/清除。
	status, body, _ = postRemoteRPC(t, server.URL, origin, token, "RenameAgentChat", []any{started.ID, session.ID, "远程重命名"})
	if status != http.StatusOK {
		t.Fatalf("远程重命名失败: %d %s", status, body)
	}
	if info, _ := app.agents.Get(started.ID, session.ID); info.Title != "远程重命名" {
		t.Fatalf("重命名后标题 = %q", info.Title)
	}
	status, body, _ = postRemoteRPC(t, server.URL, origin, token, "RenameAgentChat", []any{started.ID, session.ID, "  "})
	if status != http.StatusBadRequest {
		t.Fatalf("空名称重命名响应 = %d %s", status, body)
	}
	status, body, _ = postRemoteRPC(t, server.URL, origin, token, "SetAgentChatGoal", []any{started.ID, session.ID, "完成远程目标"})
	if status != http.StatusOK {
		t.Fatalf("设置目标失败: %d %s", status, body)
	}
	waitAgentEventData(t, app, started.ID, session.ID, agent.EventGoal, func(raw json.RawMessage) bool {
		var data agent.GoalEventData
		return json.Unmarshal(raw, &data) == nil && data.Goal != nil && data.Goal.Objective == "测试目标"
	})
	status, body, _ = postRemoteRPC(t, server.URL, origin, token, "ClearAgentChatGoal", []any{started.ID, session.ID})
	if status != http.StatusOK {
		t.Fatalf("清除目标失败: %d %s", status, body)
	}
	readFileWhenContains(t, logFile, `"method":"thread/goal/clear"`)

	// 压缩说明与刷新技能。
	status, body, _ = postRemoteRPC(t, server.URL, origin, token, "CompactAgentChat", []any{started.ID, session.ID, "保留接口设计"})
	if status != http.StatusOK {
		t.Fatalf("远程压缩失败: %d %s", status, body)
	}
	waitAgentEventData(t, app, started.ID, session.ID, agent.EventNotice, func(raw json.RawMessage) bool {
		var notice agent.NoticeEventData
		return json.Unmarshal(raw, &notice) == nil && notice.Kind == "compact"
	})
	status, body, _ = postRemoteRPC(t, server.URL, origin, token, "RefreshAgentChatSkills", []any{started.ID, session.ID})
	if status != http.StatusOK {
		t.Fatalf("刷新技能失败: %d %s", status, body)
	}
	readFileWhenContains(t, logFile, `"forceReload":true`)

	// 归属校验：本机非所有者不能操作远程会话。
	if err := app.RenameAgentChat(started.ID, session.ID, "本机修改"); err == nil || !strings.Contains(err.Error(), "所有权") {
		t.Fatalf("本机非所有者重命名应被拒绝: %v", err)
	}

	// 远程归档后会话移除。
	status, body, _ = postRemoteRPC(t, server.URL, origin, token, "ArchiveAgentChat", []any{started.ID, session.ID})
	if status != http.StatusOK {
		t.Fatalf("远程归档失败: %d %s", status, body)
	}
	if _, found := app.agents.Get(started.ID, session.ID); found {
		t.Fatal("归档后会话仍存在")
	}
	readFileWhenContains(t, logFile, `"method":"thread/archive"`)

	// 再启动一个会话验证远程删除。
	status, body, _ = postRemoteRPC(t, server.URL, origin, token, "StartAgentChat", []any{started.ID, "codex", ""})
	if status != http.StatusOK {
		t.Fatalf("再次启动 Codex 失败: %d %s", status, body)
	}
	var second agent.SessionInfo
	rpcResult(t, body, &second)
	status, body, _ = postRemoteRPC(t, server.URL, origin, token, "DeleteAgentChat", []any{started.ID, second.ID})
	if status != http.StatusOK {
		t.Fatalf("远程删除失败: %d %s", status, body)
	}
	if _, found := app.agents.Get(started.ID, second.ID); found {
		t.Fatal("删除后会话仍存在")
	}
	readFileWhenContains(t, logFile, `"method":"thread/delete"`)
}
