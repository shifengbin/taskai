package desktopapi

import (
	"net/http"
	"os"
	"path/filepath"
	"taskai/internal/agent"
	"taskai/internal/task"
	"testing"
)

// 通过桌面入口与手机 RPC 往返接管同一进程，并验证待授权内容。
func TestCodexTransferRoundTrip(t *testing.T) {
	t.Setenv("CODEX_HOME", t.TempDir())
	app := newAppWithoutActiveTaskTemplate(t, t.TempDir())
	dir := t.TempDir()
	writeFakeCodexControlScript(t, dir, filepath.Join(dir, "requests.log"))
	t.Setenv("PATH", dir+string(os.PathListSeparator)+os.Getenv("PATH"))
	created, err := app.CreateTask("转移测试", "", task.DefaultColor)
	if err != nil {
		t.Fatal(err)
	}
	started := startTaskAndWait(t, app, created.ID)
	server, origin, token, device := newRemoteTestServer(t, app)
	info, err := app.StartAgentChat(started.ID, "codex", "")
	if err != nil {
		t.Fatal(err)
	}
	defer app.CloseAgentChat(started.ID, info.ID)
	target := agent.TimelineTarget{TaskID: started.ID, SessionID: info.ID}
	roundTrip := func(pending bool) {
		t.Helper()
		status, body, _ := postRemoteRPC(t, server.URL, origin, token, "TransferSessionOwnership", []any{"agent", started.ID, info.ID, localClientID})
		if status != http.StatusOK {
			t.Fatalf("转移失败 %s", body)
		}
		if _, err := app.GetAgentTimeline(target, "compact", "", 0); err == nil {
			t.Fatal("旧所有者仍能读取")
		}
		status, body, _ = postRemoteRPC(t, server.URL, origin, token, "GetAgentTimeline", []any{target, "compact", "", 0})
		if status != http.StatusOK {
			t.Fatalf("读取失败 %s", body)
		}
		var mobile agent.TimelinePage
		rpcResult(t, body, &mobile)
		if mobile.Info == nil || mobile.Info.ID != info.ID {
			t.Fatal("会话已变化")
		}
		if err := app.TransferSessionOwnership("agent", started.ID, info.ID, device.ID); err != nil {
			t.Fatal(err)
		}
		pc, err := app.GetAgentTimeline(target, "compact", "", 0)
		if err != nil || pc.Info.ID != info.ID || len(pc.Turns) != len(mobile.Turns) {
			t.Fatalf("转回失败 %v", err)
		}
		if pending {
			for _, page := range []agent.TimelinePage{mobile, pc} {
				var question, approval bool
				for _, turn := range page.Turns {
					for _, entry := range turn.Entries {
						question = question || entry.Text == "继续"
						approval = approval || entry.Kind == "elicitation"
					}
				}
				if !question || !approval {
					t.Fatalf("接管后缺少问题或授权 %v", page.Turns)
				}
			}
		}
	}
	waitCatalogEntry(t, app, func(entry SessionCatalogEntry) bool {
		return entry.SessionID == info.ID && entry.SessionRef == "thread-1"
	})
	roundTrip(false)
	if err := app.SendAgentMessage(started.ID, info.ID, []agent.InputPart{{Type: "text", Text: "继续", MessageID: "test-1"}}); err != nil {
		t.Fatal(err)
	}
	waitAgentEventData(t, app, started.ID, info.ID, agent.EventElicitation, nil)
	roundTrip(true)
}
