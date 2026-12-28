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

func writeFakeClaudeTaskScript(t *testing.T, directory string) {
	t.Helper()
	script := `#!/bin/sh
printf '%s\n' '{"type":"system","subtype":"init","session_id":"fake-session","slash_commands":[],"skills":[]}'
printf '%s\n' '{"type":"system","subtype":"task_started","task_id":"task-1","tool_use_id":"call-1","description":"后台构建"}'
while IFS= read -r line; do
  case "$line" in
  *'"subtype":"stop_task"'*)
    id=$(printf '%s' "$line" | sed -E 's/.*"request_id":"([^"]+)".*/\1/')
    printf '{"type":"control_response","response":{"subtype":"success","request_id":"%s"}}\n' "$id"
    printf '%s\n' '{"type":"system","subtype":"task_updated","task_id":"task-1","patch":{"status":"killed"}}'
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

func waitAgentTaskStatus(t *testing.T, app *App, taskID, sessionID, want string) {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for {
		snapshot, ok := app.agents.Snapshot(taskID, sessionID)
		if ok {
			for _, event := range snapshot.Events {
				if event.Type != agent.EventTask {
					continue
				}
				var data agent.TaskEventData
				if json.Unmarshal(event.Data, &data) == nil {
					for _, entry := range data.Tasks {
						if entry.ID == "task-1" && entry.Status == want {
							return
						}
					}
				}
			}
		}
		if time.Now().After(deadline) {
			t.Fatalf("等待任务 %s 状态变为 %s 超时", "task-1", want)
		}
		time.Sleep(10 * time.Millisecond)
	}
}

func TestAgentBackgroundTaskStopLocalAndRemote(t *testing.T) {
	app := newAppWithoutActiveTaskTemplate(t, t.TempDir())
	writeFakeClaudeTaskScript(t, t.TempDir())
	created, err := app.CreateTask("后台任务停止", "", task.DefaultColor)
	if err != nil {
		t.Fatalf("CreateTask() error = %v", err)
	}
	started := startTaskAndWait(t, app, created.ID)

	// 本机调用停止任务。
	info, err := app.StartAgentChat(started.ID, "claude", "")
	if err != nil {
		t.Fatalf("StartAgentChat() error = %v", err)
	}
	waitAgentTaskStatus(t, app, started.ID, info.ID, "running")
	if err := app.StopAgentChatBackgroundTask(started.ID, info.ID, "task-1"); err != nil {
		t.Fatalf("StopAgentChatBackgroundTask() error = %v", err)
	}
	waitAgentTaskStatus(t, app, started.ID, info.ID, "stopped")
	if err := app.CloseAgentChat(started.ID, info.ID); err != nil {
		t.Fatalf("CloseAgentChat() error = %v", err)
	}

	// 远程启动会话后，本机非所有者被拒绝，远程所有者可以停止。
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
	remoteSessionID := startedResult.Result.ID
	waitAgentTaskStatus(t, app, started.ID, remoteSessionID, "running")
	if err := app.StopAgentChatBackgroundTask(started.ID, remoteSessionID, "task-1"); err == nil || !strings.Contains(err.Error(), "转移所有权") {
		t.Fatalf("非所有者应被拒绝，实际错误: %v", err)
	}
	status, body, _ = postRemoteRPC(t, server.URL, origin, token, "StopAgentChatBackgroundTask", []any{started.ID, remoteSessionID, "task-1"})
	if status != http.StatusOK {
		t.Fatalf("远程停止后台任务失败: %d %s", status, body)
	}
	waitAgentTaskStatus(t, app, started.ID, remoteSessionID, "stopped")
}
