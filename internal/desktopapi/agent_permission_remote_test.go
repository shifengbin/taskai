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
	"taskai/internal/settings"
	"taskai/internal/task"
)

func writeFakeClaudePermissionScript(t *testing.T, directory, logFile string) {
	t.Helper()
	script := `#!/bin/sh
printf '%s\n' '{"type":"system","subtype":"init","session_id":"fake-session","slash_commands":[],"skills":[]}'
while IFS= read -r line; do
  printf '%s\n' "$line" >> "` + logFile + `"
  case "$line" in
  *'"subtype":"set_permission_mode"'*)
    id=$(printf '%s' "$line" | sed -E 's/.*"request_id":"([^"]+)".*/\1/')
    printf '{"type":"control_response","response":{"subtype":"success","request_id":"%s","response":{}}}\n' "$id"
    ;;
  *'"request_id":"approval-1"'*)
    printf '%s\n' '{"type":"result","subtype":"success","is_error":false,"result":"ok"}'
    ;;
  *'"request_id":"plan-1"'*)
    printf '%s\n' '{"type":"result","subtype":"success","is_error":false,"result":"ok"}'
    ;;
  *计划审批*)
    printf '%s\n' '{"type":"control_request","request_id":"plan-1","request":{"subtype":"can_use_tool","tool_name":"ExitPlanMode","display_name":"计划审批","input":{"plan":"# 新计划"}}}'
    ;;
  *'"type":"user"'*)
    printf '%s\n' '{"type":"control_request","request_id":"approval-1","request":{"subtype":"can_use_tool","tool_name":"Bash","display_name":"执行命令","input":{"command":"ls"},"permission_suggestions":[{"type":"addRules","rules":[{"toolName":"Bash","ruleContent":"ls"}],"behavior":"allow","destination":"localSettings"}]}}'
    ;;
  esac
done
`
	path := filepath.Join(directory, "claude")
	if err := os.WriteFile(path, []byte(script), 0o755); err != nil {
		t.Fatalf("WriteFile(claude) error = %v", err)
	}
	t.Setenv("PATH", directory+string(os.PathListSeparator)+os.Getenv("PATH"))
}

func waitForCondition(t *testing.T, description string, condition func() bool) {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for {
		if condition() {
			return
		}
		if time.Now().After(deadline) {
			t.Fatalf("等待 %s 超时", description)
		}
		time.Sleep(10 * time.Millisecond)
	}
}

func waitAgentMode(t *testing.T, app *App, taskID, sessionID string, want settings.AgentChatPermissionMode) {
	t.Helper()
	waitForCondition(t, "模式切换为 "+string(want), func() bool {
		info, found := app.agents.Get(taskID, sessionID)
		return found && info.Mode == want
	})
}

func waitAgentApproval(t *testing.T, app *App, taskID, sessionID, requestID string) {
	t.Helper()
	waitForCondition(t, "审批请求 "+requestID, func() bool {
		snapshot, found := app.agents.Snapshot(taskID, sessionID)
		if !found {
			return false
		}
		for _, event := range snapshot.Events {
			if event.Type != agent.EventApprovalRequested {
				continue
			}
			var data agent.ApprovalEventData
			if json.Unmarshal(event.Data, &data) == nil && data.RequestID == requestID {
				return true
			}
		}
		return false
	})
}

func readFileWhenContains(t *testing.T, path, marker string) string {
	t.Helper()
	var content string
	waitForCondition(t, "文件包含 "+marker, func() bool {
		data, err := os.ReadFile(path)
		if err != nil {
			return false
		}
		content = string(data)
		return strings.Contains(content, marker)
	})
	return content
}

func TestRemoteAgentPermissionModeAndApprovalMapping(t *testing.T) {
	app := newAppWithoutActiveTaskTemplate(t, t.TempDir())
	scriptDir := t.TempDir()
	logFile := filepath.Join(t.TempDir(), "requests.log")
	writeFakeClaudePermissionScript(t, scriptDir, logFile)
	created, err := app.CreateTask("远程权限模式", "", task.DefaultColor)
	if err != nil {
		t.Fatalf("CreateTask() error = %v", err)
	}
	started := startTaskAndWait(t, app, created.ID)

	server, origin, token, _ := newRemoteTestServer(t, app)
	status, body, _ := postRemoteRPC(t, server.URL, origin, token, "StartAgentChat", []any{started.ID, "claude", ""})
	if status != http.StatusOK {
		t.Fatalf("远程启动代理会话失败: %d %s", status, body)
	}
	var startedResult struct {
		Result agent.SessionInfo `json:"result"`
	}
	if err := json.Unmarshal(body, &startedResult); err != nil {
		t.Fatalf("解析远程代理会话失败: %v", err)
	}
	sessionID := startedResult.Result.ID

	// 合法切换：Claude 支持自动接受编辑。
	status, body, _ = postRemoteRPC(t, server.URL, origin, token, "SetAgentPermissionMode", []any{started.ID, sessionID, "acceptEdits"})
	if status != http.StatusOK {
		t.Fatalf("远程切换 acceptEdits 失败: %d %s", status, body)
	}
	waitAgentMode(t, app, started.ID, sessionID, settings.AgentChatPermissionModeAcceptEdits)

	// 非法模式：Claude 不支持只读分析，返回 400 且模式不变。
	status, body, _ = postRemoteRPC(t, server.URL, origin, token, "SetAgentPermissionMode", []any{started.ID, sessionID, "readOnly"})
	if status != http.StatusBadRequest || !strings.Contains(string(body), "不支持的代理权限模式") {
		t.Fatalf("远程非法模式响应 = %d %s", status, body)
	}
	if info, _ := app.agents.Get(started.ID, sessionID); info.Mode != settings.AgentChatPermissionModeAcceptEdits {
		t.Fatalf("非法模式改变了会话模式: %q", info.Mode)
	}

	// 归属校验：远程会话不允许本机客户端直接切换。
	if err := app.SetAgentPermissionMode(started.ID, sessionID, "approval"); err == nil || !strings.Contains(err.Error(), "所有权") {
		t.Fatalf("本机非所有者切换应被拒绝: %v", err)
	}

	// 普通审批：远程提交“本次会话始终允许”，CLI 收到 session 范围 updatedPermissions。
	status, body, _ = postRemoteRPC(t, server.URL, origin, token, "SendAgentMessage", []any{started.ID, sessionID, []map[string]any{{"type": "text", "text": "普通审批"}}})
	if status != http.StatusOK {
		t.Fatalf("远程发送消息失败: %d %s", status, body)
	}
	waitAgentApproval(t, app, started.ID, sessionID, "approval-1")
	status, body, _ = postRemoteRPC(t, server.URL, origin, token, "RespondAgentApproval", []any{started.ID, sessionID, "approval-1", "allow-session"})
	if status != http.StatusOK {
		t.Fatalf("远程提交始终允许失败: %d %s", status, body)
	}
	logContent := readFileWhenContains(t, logFile, `"updatedPermissions"`)
	if strings.Contains(logContent, "localSettings") {
		t.Fatalf("远程始终允许不应写入本地设置: %s", logContent)
	}
	if !strings.Contains(logContent, `"destination":"session"`) {
		t.Fatalf("远程始终允许缺少 session 目的地: %s", logContent)
	}
	waitForCondition(t, "普通审批回合结束", func() bool {
		info, found := app.agents.Get(started.ID, sessionID)
		return found && info.State == agent.StateIdle
	})

	// 计划审批：切到 plan 后远程选择“批准并逐项审批”，CLI 收到 allow 和 set_permission_mode default。
	status, body, _ = postRemoteRPC(t, server.URL, origin, token, "SetAgentPermissionMode", []any{started.ID, sessionID, "plan"})
	if status != http.StatusOK {
		t.Fatalf("远程切换 plan 失败: %d %s", status, body)
	}
	waitAgentMode(t, app, started.ID, sessionID, settings.AgentChatPermissionModePlan)
	status, body, _ = postRemoteRPC(t, server.URL, origin, token, "SendAgentMessage", []any{started.ID, sessionID, []map[string]any{{"type": "text", "text": "计划审批"}}})
	if status != http.StatusOK {
		t.Fatalf("远程发送计划消息失败: %d %s", status, body)
	}
	waitAgentApproval(t, app, started.ID, sessionID, "plan-1")
	status, body, _ = postRemoteRPC(t, server.URL, origin, token, "RespondAgentApproval", []any{started.ID, sessionID, "plan-1", "plan-approve-manual"})
	if status != http.StatusOK {
		t.Fatalf("远程提交计划审批失败: %d %s", status, body)
	}
	waitAgentMode(t, app, started.ID, sessionID, settings.AgentChatPermissionModeApproval)
	planLog := readFileWhenContains(t, logFile, `"mode":"default"`)
	if !strings.Contains(planLog, `"behavior":"allow"`) {
		t.Fatalf("计划审批未先允许工具调用: %s", planLog)
	}
}
