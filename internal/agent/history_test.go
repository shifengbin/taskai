package agent

import (
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"testing"
)

func writeHistoryFixture(t *testing.T, path string, lines ...string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		t.Fatalf("MkdirAll() error = %v", err)
	}
	content := strings.Join(lines, "\n") + "\n"
	if err := os.WriteFile(path, []byte(content), 0o600); err != nil {
		t.Fatalf("WriteFile() error = %v", err)
	}
}

func TestClaudeProjectSlug(t *testing.T) {
	got := claudeProjectSlug("/home/shifengbin/.config/taskai")
	want := "-home-shifengbin--config-taskai"
	if got != want {
		t.Fatalf("claudeProjectSlug() = %q, want %q", got, want)
	}
	if got := claudeProjectSlug("C:\\Users\\me\\work"); got != "C--Users-me-work" {
		t.Fatalf("Windows slug = %q", got)
	}
}

func TestListAndParseClaudeHistory(t *testing.T) {
	home := t.TempDir()
	t.Setenv("CLAUDE_CONFIG_DIR", home)
	directory := filepath.Join(home, "workspace")
	if err := os.MkdirAll(directory, 0o700); err != nil {
		t.Fatal(err)
	}
	sessionRef := "11111111-2222-4333-8444-555555555555"
	projectFolder := filepath.Join(home, "projects", claudeProjectSlug(directory))
	path := filepath.Join(projectFolder, sessionRef+".jsonl")
	writeHistoryFixture(t, path,
		`{"type":"custom-title","customTitle":"测试会话"}`,
		`{"type":"user","uuid":"u1","sessionId":"`+sessionRef+`","cwd":"`+directory+`","message":{"role":"user","content":[{"type":"text","text":"你好"}]}}`,
		`{"type":"assistant","uuid":"a1","message":{"id":"msg-1","role":"assistant","content":[{"type":"thinking","thinking":"思考"},{"type":"text","text":"回复"},{"type":"tool_use","id":"tool-1","name":"Bash","input":{"command":"pwd"}}]}}`,
		`{"type":"user","uuid":"u2","message":{"role":"user","content":[{"type":"tool_result","tool_use_id":"tool-1","content":"/tmp"}]}}`,
	)

	summaries, err := ListExternalSessions(directory)
	if err != nil {
		t.Fatalf("ListExternalSessions() error = %v", err)
	}
	if len(summaries) != 1 {
		t.Fatalf("summaries = %#v", summaries)
	}
	summary := summaries[0]
	if summary.Agent != AgentClaude || summary.SessionRef != sessionRef || summary.Title != "测试会话" {
		t.Fatalf("summary = %#v", summary)
	}
	if summary.UpdatedAt.IsZero() {
		t.Fatal("UpdatedAt 为空")
	}

	page, err := ReadExternalHistory(directory, AgentClaude, sessionRef, "")
	if err != nil {
		t.Fatalf("ReadExternalHistory() error = %v", err)
	}
	if len(page.Items) != 4 {
		t.Fatalf("items = %#v", page.Items)
	}
	if page.Items[0].Kind != "user" || page.Items[0].Text != "你好" {
		t.Fatalf("第一条 = %#v", page.Items[0])
	}
	if page.Items[1].Kind != "reasoning" || page.Items[1].Text != "思考" {
		t.Fatalf("思考 = %#v", page.Items[1])
	}
	if page.Items[2].Kind != "assistant" || page.Items[2].Text != "回复" {
		t.Fatalf("回复 = %#v", page.Items[2])
	}
	tool := page.Items[3]
	if tool.Kind != "tool" || tool.Name != "Bash" || tool.Title != "pwd" || tool.Status != "success" || tool.Output != "/tmp" {
		t.Fatalf("工具 = %#v", tool)
	}
}

func TestParseClaudeHistorySeparateBlockLinesHaveUniqueIDs(t *testing.T) {
	home := t.TempDir()
	t.Setenv("CLAUDE_CONFIG_DIR", home)
	directory := filepath.Join(home, "workspace")
	if err := os.MkdirAll(directory, 0o700); err != nil {
		t.Fatal(err)
	}
	sessionRef := "11111111-2222-4333-8444-666666666666"
	path := filepath.Join(home, "projects", claudeProjectSlug(directory), sessionRef+".jsonl")
	writeHistoryFixture(t, path,
		`{"type":"user","uuid":"u1","message":{"role":"user","content":[{"type":"text","text":"你好"}]}}`,
		`{"type":"assistant","uuid":"a-think","message":{"id":"msg-1","content":[{"type":"thinking","thinking":"思考"}]}}`,
		`{"type":"assistant","uuid":"a-text","message":{"id":"msg-1","content":[{"type":"text","text":"回复"}]}}`,
		`{"type":"assistant","uuid":"a-tool","message":{"id":"msg-1","content":[{"type":"tool_use","id":"tool-1","name":"Bash","input":{"command":"pwd"}}]}}`,
	)
	page, err := ReadExternalHistory(directory, AgentClaude, sessionRef, "")
	if err != nil {
		t.Fatalf("ReadExternalHistory() error = %v", err)
	}
	if len(page.Items) != 4 {
		t.Fatalf("items = %#v", page.Items)
	}
	if page.Items[1].Kind != "reasoning" || page.Items[1].Text != "思考" {
		t.Fatalf("思考 = %#v", page.Items[1])
	}
	if page.Items[2].Kind != "assistant" || page.Items[2].Text != "回复" {
		t.Fatalf("回复 = %#v", page.Items[2])
	}
	if page.Items[1].ID == page.Items[2].ID {
		t.Fatalf("思考与回复 ID 不应相同: %#v / %#v", page.Items[1], page.Items[2])
	}
}

func TestParseClaudeHistoryMarksInterruptedTool(t *testing.T) {
	home := t.TempDir()
	t.Setenv("CLAUDE_CONFIG_DIR", home)
	directory := filepath.Join(home, "workspace")
	projectFolder := filepath.Join(home, "projects", claudeProjectSlug(directory))
	path := filepath.Join(projectFolder, "session-1.jsonl")
	writeHistoryFixture(t, path,
		`{"type":"assistant","message":{"id":"msg-1","role":"assistant","content":[{"type":"tool_use","id":"tool-1","name":"Read","input":{"file_path":"/tmp/a.txt"}}]}}`,
	)
	items, _, err := parseClaudeHistory(path)
	if err != nil {
		t.Fatalf("parseClaudeHistory() error = %v", err)
	}
	if len(items) != 1 || items[0].Status != "error" || items[0].Error != "会话已中断" {
		t.Fatalf("items = %#v", items)
	}
}

func TestParseClaudeHistoryRestoresLocalCommandMessages(t *testing.T) {
	home := t.TempDir()
	t.Setenv("CLAUDE_CONFIG_DIR", home)
	directory := filepath.Join(home, "workspace")
	if err := os.MkdirAll(directory, 0o700); err != nil {
		t.Fatal(err)
	}
	sessionRef := "11111111-2222-4333-8444-777777777777"
	path := filepath.Join(home, "projects", claudeProjectSlug(directory), sessionRef+".jsonl")
	writeHistoryFixture(t, path,
		`{"type":"user","uuid":"u0","isMeta":true,"message":{"role":"user","content":"<local-command-caveat>命令输出仅作为上下文</local-command-caveat>"}}`,
		`{"type":"user","uuid":"u1","message":{"role":"user","content":"<command-name>/clear</command-name>\n            <command-message>clear</command-message>\n            <command-args></command-args>"}}`,
		`{"type":"user","uuid":"u2","message":{"role":"user","content":[{"type":"text","text":"<command-message>openspec-explore</command-message>\n<command-name>/openspec-explore</command-name>\n<command-args>看看代码</command-args>"}]}}`,
		`{"type":"user","uuid":"u3","message":{"role":"user","content":"<local-command-stdout>后台任务已启动</local-command-stdout>"}}`,
		`{"type":"user","uuid":"u5","message":{"role":"user","content":"<task-notification>\n<task-id>t1</task-id>\n<status>completed</status>\n</task-notification>"}}`,
		`{"type":"user","uuid":"u6","message":{"role":"user","content":"[SYSTEM NOTIFICATION - NOT USER INPUT]\n<status>stopped</status>"}}`,
		`{"type":"user","uuid":"u4","message":{"role":"user","content":[{"type":"text","text":"真实问题"}]}}`,
		`{"type":"assistant","uuid":"a1","message":{"id":"msg-1","role":"assistant","content":[{"type":"text","text":"回复"}]}}`,
	)

	summaries, err := ListExternalSessions(directory)
	if err != nil {
		t.Fatalf("ListExternalSessions() error = %v", err)
	}
	if len(summaries) != 1 || summaries[0].Title != "/clear" {
		t.Fatalf("summaries = %#v", summaries)
	}

	page, err := ReadExternalHistory(directory, AgentClaude, sessionRef, "")
	if err != nil {
		t.Fatalf("ReadExternalHistory() error = %v", err)
	}
	if len(page.Items) != 4 {
		t.Fatalf("items = %#v", page.Items)
	}
	want := []string{"/clear", "/openspec-explore 看看代码", "真实问题", "回复"}
	for index, item := range page.Items {
		if item.Text != want[index] {
			t.Fatalf("items[%d] = %#v, want %q", index, item, want[index])
		}
	}
}

func TestParseCodexHistoryRestoresSkillCommands(t *testing.T) {
	home := t.TempDir()
	t.Setenv("CODEX_HOME", home)
	directory := filepath.Join(home, "workspace")
	if err := os.MkdirAll(directory, 0o700); err != nil {
		t.Fatal(err)
	}
	sessionRef := "01a2ac02-bf02-7bc3-83db-06418fad6a4f"
	path := filepath.Join(home, "sessions", "2026", "12", "25", "rollout-2026-12-25T15-00-16-"+sessionRef+".jsonl")
	args := "生成10-11周的前端学习文档"
	writeHistoryFixture(t, path,
		`{"type":"session_meta","timestamp":"2026-12-25T07:00:16Z","payload":{"session_id":"`+sessionRef+`","id":"`+sessionRef+`","cwd":"`+directory+`","timestamp":"2026-12-25T07:00:16Z"}}`,
		`{"type":"response_item","payload":{"type":"message","id":"msg-u1","role":"user","content":[{"type":"input_text","text":"`+args+`"}]}}`,
		`{"type":"event_msg","payload":{"type":"item_completed","item":{"type":"UserMessage","id":"user-uuid-1","content":[{"type":"skill","name":"openspec-explore","path":"/tmp/openspec-explore/SKILL.md"},{"type":"text","text":"`+args+`"}]}}}`,
		`{"type":"response_item","payload":{"type":"message","id":"msg-skill","role":"user","content":[{"type":"input_text","text":"<skill>\n<name>openspec-explore</name>\n<path>/tmp/openspec-explore/SKILL.md</path>\n---\n详细技能正文\n</skill>"}]}}`,
		`{"type":"response_item","payload":{"type":"message","id":"msg-a1","role":"assistant","content":[{"type":"output_text","text":"回复"}]}}`,
		`{"type":"response_item","payload":{"type":"message","id":"msg-empty","role":"user","content":[]}}`,
		`{"type":"event_msg","payload":{"type":"item_completed","item":{"type":"UserMessage","id":"user-uuid-2","content":[{"type":"skill","name":"automate","path":"/tmp/automate/SKILL.md"}]}}}`,
		`{"type":"response_item","payload":{"type":"message","id":"msg-skill-2","role":"user","content":[{"type":"input_text","text":"<skill>\n<name>automate</name>\n<path>/tmp/automate/SKILL.md</path>\n---\n技能正文\n</skill>"}]}}`,
	)

	summaries, err := ListExternalSessions(directory)
	if err != nil {
		t.Fatalf("ListExternalSessions() error = %v", err)
	}
	if len(summaries) != 1 || summaries[0].Title != "/openspec-explore "+args {
		t.Fatalf("summaries = %#v", summaries)
	}

	page, err := ReadExternalHistory(directory, AgentCodex, sessionRef, "")
	if err != nil {
		t.Fatalf("ReadExternalHistory() error = %v", err)
	}
	if len(page.Items) != 3 {
		t.Fatalf("items = %#v", page.Items)
	}
	if page.Items[0].ID != "user-uuid-1" || page.Items[0].Kind != "user" || page.Items[0].Text != "/openspec-explore "+args {
		t.Fatalf("skill 消息 = %#v", page.Items[0])
	}
	if page.Items[1].Kind != "assistant" || page.Items[1].Text != "回复" {
		t.Fatalf("助手消息 = %#v", page.Items[1])
	}
	if page.Items[2].ID != "user-uuid-2" || page.Items[2].Kind != "user" || page.Items[2].Text != "/automate" {
		t.Fatalf("纯 skill 消息 = %#v", page.Items[2])
	}
}

func TestParseCodexHistoryRestoresCommandWithoutResponseItem(t *testing.T) {
	home := t.TempDir()
	t.Setenv("CODEX_HOME", home)
	directory := filepath.Join(home, "workspace")
	if err := os.MkdirAll(directory, 0o700); err != nil {
		t.Fatal(err)
	}
	sessionRef := "01a2ac02-bf02-7bc3-83db-06418fad6a50"
	path := filepath.Join(home, "sessions", "2026", "12", "25", "rollout-2026-12-25T15-00-16-"+sessionRef+".jsonl")
	writeHistoryFixture(t, path,
		`{"type":"session_meta","timestamp":"2026-12-25T07:00:16Z","payload":{"session_id":"`+sessionRef+`","id":"`+sessionRef+`","cwd":"`+directory+`","timestamp":"2026-12-25T07:00:16Z"}}`,
		`{"type":"event_msg","payload":{"type":"item_completed","item":{"type":"UserMessage","id":"user-uuid-1","content":[{"type":"text","text":"/init 使用中文初始化"}]}}}`,
		`{"type":"response_item","payload":{"type":"message","id":"msg-a1","role":"assistant","content":[{"type":"output_text","text":"已初始化"}]}}`,
	)

	summaries, err := ListExternalSessions(directory)
	if err != nil {
		t.Fatalf("ListExternalSessions() error = %v", err)
	}
	if len(summaries) != 1 || summaries[0].Title != "/init 使用中文初始化" {
		t.Fatalf("summaries = %#v", summaries)
	}

	page, err := ReadExternalHistory(directory, AgentCodex, sessionRef, "")
	if err != nil {
		t.Fatalf("ReadExternalHistory() error = %v", err)
	}
	if len(page.Items) != 2 || page.Items[0].ID != "user-uuid-1" || page.Items[0].Text != "/init 使用中文初始化" ||
		page.Items[1].Text != "已初始化" {
		t.Fatalf("items = %#v", page.Items)
	}
}

func TestParseCodexHistoryKeepsDollarSkillCommandAndSkipsExpansion(t *testing.T) {
	home := t.TempDir()
	t.Setenv("CODEX_HOME", home)
	directory := filepath.Join(home, "workspace")
	if err := os.MkdirAll(directory, 0o700); err != nil {
		t.Fatal(err)
	}
	sessionRef := "01a03be5-7dbd-71d3-8ea7-7a4bb8148b5c"
	path := filepath.Join(home, "sessions", "2026", "8", "26", "rollout-2026-08-26T10-28-10-"+sessionRef+".jsonl")
	writeHistoryFixture(t, path,
		`{"type":"session_meta","timestamp":"2026-08-26T02:28:10Z","payload":{"session_id":"`+sessionRef+`","id":"`+sessionRef+`","cwd":"`+directory+`","timestamp":"2026-08-26T02:28:10Z"}}`,
		`{"type":"response_item","payload":{"type":"message","id":"msg-u1","role":"user","content":[{"type":"input_text","text":"$openspec-explore 分析一下"}]}}`,
		`{"type":"event_msg","payload":{"type":"item_completed","item":{"type":"UserMessage","id":"user-uuid-1","content":[{"type":"text","text":"$openspec-explore 分析一下"}]}}}`,
		`{"type":"response_item","payload":{"type":"message","id":"msg-skill","role":"user","content":[{"type":"input_text","text":"<skill>\n<name>openspec-explore</name>\n---\n详细正文\n</skill>"}]}}`,
	)

	page, err := ReadExternalHistory(directory, AgentCodex, sessionRef, "")
	if err != nil {
		t.Fatalf("ReadExternalHistory() error = %v", err)
	}
	if len(page.Items) != 1 || page.Items[0].ID != "user-uuid-1" || page.Items[0].Text != "$openspec-explore 分析一下" {
		t.Fatalf("items = %#v", page.Items)
	}
}

func TestListAndParseCodexHistory(t *testing.T) {
	home := t.TempDir()
	t.Setenv("CODEX_HOME", home)
	directory := filepath.Join(home, "workspace")
	if err := os.MkdirAll(directory, 0o700); err != nil {
		t.Fatal(err)
	}
	sessionRef := "01a24f65-6eb1-7450-9997-1a9a79742740"
	path := filepath.Join(home, "sessions", "2026", "12", "07", "rollout-2026-12-07T15-26-17-"+sessionRef+".jsonl")
	writeHistoryFixture(t, path,
		`{"type":"session_meta","timestamp":"2026-12-07T07:26:17.271Z","payload":{"session_id":"`+sessionRef+`","id":"`+sessionRef+`","cwd":"`+directory+`","timestamp":"2026-12-07T07:26:17.271Z"}}`,
		`{"type":"response_item","payload":{"type":"message","id":"m1","role":"user","content":[{"type":"input_text","text":"看一下"}]}}`,
		`{"type":"response_item","payload":{"type":"reasoning","id":"r1","summary":[{"type":"summary_text","text":"需要查看"}]}}`,
		`{"type":"response_item","payload":{"type":"function_call","id":"fc1","call_id":"call-1","name":"exec_command","arguments":"{\"cmd\":\"pwd\"}"}}`,
		`{"type":"response_item","payload":{"type":"function_call_output","id":"fco1","call_id":"call-1","output":"Exit code: 0\n/tmp"}}`,
	)

	summaries, err := ListExternalSessions(directory)
	if err != nil {
		t.Fatalf("ListExternalSessions() error = %v", err)
	}
	if len(summaries) != 1 || summaries[0].Agent != AgentCodex || summaries[0].SessionRef != sessionRef || summaries[0].Title != "看一下" {
		t.Fatalf("summaries = %#v", summaries)
	}

	page, err := ReadExternalHistory(directory, AgentCodex, sessionRef, "")
	if err != nil {
		t.Fatalf("ReadExternalHistory() error = %v", err)
	}
	if len(page.Items) != 3 {
		t.Fatalf("items = %#v", page.Items)
	}
	if page.Items[0].Kind != "user" || page.Items[0].Text != "看一下" {
		t.Fatalf("用户消息 = %#v", page.Items[0])
	}
	if page.Items[1].Kind != "reasoning" || page.Items[1].Text != "需要查看" {
		t.Fatalf("思考 = %#v", page.Items[1])
	}
	tool := page.Items[2]
	if tool.Kind != "tool" || tool.Title != "pwd" || tool.Status != "success" || tool.Output != "Exit code: 0\n/tmp" {
		t.Fatalf("工具 = %#v", tool)
	}
	if tool.ExitCode == nil || *tool.ExitCode != 0 {
		t.Fatalf("退出码 = %#v", tool.ExitCode)
	}
}

func TestParseCodexHistoryRevertedBranch(t *testing.T) {
	home := t.TempDir()
	t.Setenv("CODEX_HOME", home)
	directory := filepath.Join(home, "workspace")
	if err := os.MkdirAll(directory, 0o700); err != nil {
		t.Fatal(err)
	}
	sessionRef := "01a2a0a7-6ed4-79e3-a173-7cef92470178"
	baseDir := filepath.Join(home, "sessions", "2026", "12", "23")
	original := filepath.Join(baseDir, "rollout-2026-12-23T10-07-37-"+sessionRef+".jsonl")
	writeHistoryFixture(t, original,
		`{"ordinal":0,"type":"session_meta","timestamp":"2026-12-23T02:07:37Z","payload":{"session_id":"`+sessionRef+`","id":"`+sessionRef+`","cwd":"`+directory+`","timestamp":"2026-12-23T02:07:37Z"}}`,
		`{"ordinal":1,"type":"response_item","payload":{"type":"message","id":"msg-u1","role":"user","content":[{"type":"input_text","text":"第一句"}]}}`,
		`{"ordinal":2,"type":"response_item","payload":{"type":"message","id":"msg-a1","role":"assistant","content":[{"type":"output_text","text":"回复一"}]}}`,
		`{"ordinal":3,"type":"response_item","payload":{"type":"message","id":"msg-u2","role":"user","content":[{"type":"input_text","text":"第二句"}]}}`,
		`{"ordinal":4,"type":"response_item","payload":{"type":"message","id":"msg-a2","role":"assistant","content":[{"type":"output_text","text":"回复二"}]}}`,
	)
	branch := filepath.Join(baseDir, "rollout-2026-12-23T10-08-10-"+sessionRef+"_01a2a0a7-f05a-72c0-b47e-9086008ba0db.jsonl")
	writeHistoryFixture(t, branch,
		`{"ordinal":3,"type":"session_meta","timestamp":"2026-12-23T02:08:10Z","payload":{"session_id":"`+sessionRef+`","id":"`+sessionRef+`","cwd":"`+directory+`","timestamp":"2026-12-23T02:08:10Z"}}`,
		`{"ordinal":4,"type":"event_msg","payload":{"type":"thread_settings_applied"}}`,
		`{"ordinal":5,"type":"response_item","payload":{"type":"message","id":"msg-u3","role":"user","content":[{"type":"input_text","text":"第三句"}]}}`,
		`{"ordinal":6,"type":"response_item","payload":{"type":"message","id":"msg-a3","role":"assistant","content":[{"type":"output_text","text":"回复三"}]}}`,
	)

	summaries, err := ListExternalSessions(directory)
	if err != nil {
		t.Fatalf("ListExternalSessions() error = %v", err)
	}
	if len(summaries) != 1 || summaries[0].Title != "第一句" {
		t.Fatalf("分支会话摘要 = %#v", summaries)
	}
	page, err := ReadExternalHistory(directory, AgentCodex, sessionRef, "")
	if err != nil {
		t.Fatalf("ReadExternalHistory() error = %v", err)
	}
	if len(page.Items) != 4 {
		t.Fatalf("分支历史条目 = %#v", page.Items)
	}
	if page.Items[0].Text != "第一句" || page.Items[1].Text != "回复一" || page.Items[2].Text != "第三句" || page.Items[3].Text != "回复三" {
		t.Fatalf("分支历史内容 = %#v", page.Items)
	}
	for _, item := range page.Items {
		if item.Text == "第二句" || item.Text == "回复二" {
			t.Fatalf("分支历史不应包含被回退内容: %#v", page.Items)
		}
	}
}

func TestParseCodexHistoryMapsCompletedUserMessageID(t *testing.T) {
	home := t.TempDir()
	t.Setenv("CODEX_HOME", home)
	directory := filepath.Join(home, "workspace")
	if err := os.MkdirAll(directory, 0o700); err != nil {
		t.Fatal(err)
	}
	sessionRef := "01a2a0c1-34b3-75d3-9f79-81c903028f87"
	path := filepath.Join(home, "sessions", "2026", "12", "23", "rollout-2026-12-23T10-35-46-"+sessionRef+".jsonl")
	writeHistoryFixture(t, path,
		`{"ordinal":0,"type":"session_meta","timestamp":"2026-12-23T02:35:46Z","payload":{"session_id":"`+sessionRef+`","id":"`+sessionRef+`","cwd":"`+directory+`"}}`,
		`{"ordinal":1,"type":"response_item","payload":{"type":"message","id":"msg_rollout_u1","role":"user","content":[{"type":"input_text","text":"hello"}]}}`,
		`{"ordinal":2,"type":"event_msg","payload":{"type":"item_completed","turn_id":"turn-1","item":{"type":"UserMessage","id":"user-uuid-1","content":[{"type":"text","text":"hello"}]}}}`,
		`{"ordinal":3,"type":"response_item","payload":{"type":"message","id":"msg-a1","role":"assistant","content":[{"type":"output_text","text":"你好"}]}}`,
		`{"ordinal":4,"type":"event_msg","payload":{"type":"item_completed","turn_id":"turn-1","item":{"type":"AgentMessage","id":"msg-a1","content":[{"type":"Text","text":"你好"}]}}}`,
	)
	page, err := ReadExternalHistory(directory, AgentCodex, sessionRef, "")
	if err != nil {
		t.Fatalf("ReadExternalHistory() error = %v", err)
	}
	if len(page.Items) != 2 {
		t.Fatalf("items = %#v", page.Items)
	}
	if page.Items[0].ID != "user-uuid-1" || page.Items[1].ID != "msg-a1" {
		t.Fatalf("用户消息应映射到 ThreadItem ID: %#v", page.Items)
	}
}

func TestParseCodexHistorySkipsInjectedContextMessages(t *testing.T) {
	home := t.TempDir()
	t.Setenv("CODEX_HOME", home)
	directory := filepath.Join(home, "workspace")
	if err := os.MkdirAll(directory, 0o700); err != nil {
		t.Fatal(err)
	}
	sessionRef := "01a24f65-6eb1-7450-9997-1a9a79742741"
	path := filepath.Join(home, "sessions", "2026", "12", "18", "rollout-2026-12-18T10-20-19-"+sessionRef+".jsonl")
	writeHistoryFixture(t, path,
		`{"type":"session_meta","timestamp":"2026-12-18T02:20:19.271Z","payload":{"session_id":"`+sessionRef+`","id":"`+sessionRef+`","cwd":"`+directory+`","timestamp":"2026-12-18T02:20:19.271Z"}}`,
		`{"type":"response_item","payload":{"type":"message","id":"ctx-legacy","role":"user","content":[{"type":"input_text","text":"# AGENTS.md instructions\n\n<INSTRUCTIONS>旧版指令</INSTRUCTIONS>"}]}}`,
		`{"type":"response_item","payload":{"type":"message","id":"ctx-env","role":"user","content":[{"type":"input_text","text":"<environment_context>\n  <current_date>2026-12-18</current_date>\n</environment_context>"}]}}`,
		`{"type":"response_item","payload":{"type":"message","id":"ctx-meta","role":"user","content":[{"type":"input_text","text":"# AGENTS.md instructions\n\n<INSTRUCTIONS>新版指令</INSTRUCTIONS>"}],"internal_chat_message_metadata_passthrough":{"content_item_kinds":["agents_md.instructions","environments.environment_context"]}}}`,
		`{"type":"response_item","payload":{"type":"message","id":"u1","role":"user","content":[{"type":"input_text","text":"真实问题"}]}}`,
	)

	summaries, err := ListExternalSessions(directory)
	if err != nil {
		t.Fatalf("ListExternalSessions() error = %v", err)
	}
	if len(summaries) != 1 || summaries[0].Title != "真实问题" {
		t.Fatalf("summaries = %#v", summaries)
	}

	page, err := ReadExternalHistory(directory, AgentCodex, sessionRef, "")
	if err != nil {
		t.Fatalf("ReadExternalHistory() error = %v", err)
	}
	if len(page.Items) != 1 || page.Items[0].Kind != "user" || page.Items[0].Text != "真实问题" {
		t.Fatalf("items = %#v", page.Items)
	}
}

func TestReadExternalHistoryPagination(t *testing.T) {
	home := t.TempDir()
	t.Setenv("CLAUDE_CONFIG_DIR", home)
	directory := filepath.Join(home, "workspace")
	sessionRef := "pagination-session"
	path := filepath.Join(home, "projects", claudeProjectSlug(directory), sessionRef+".jsonl")
	lines := make([]string, 0, 250)
	for index := 0; index < 250; index++ {
		lines = append(lines, `{"type":"user","uuid":"u`+strconv.Itoa(index)+`","message":{"role":"user","content":[{"type":"text","text":"m`+strconv.Itoa(index)+`"}]}}`)
	}
	writeHistoryFixture(t, path, lines...)

	page, err := ReadExternalHistory(directory, AgentClaude, sessionRef, "")
	if err != nil {
		t.Fatalf("first page error = %v", err)
	}
	if len(page.Items) != 100 || !page.HasMore || page.NextCursor == "" {
		t.Fatalf("第一页 = %#v", page)
	}
	if page.Items[0].Text != "m150" || page.Items[99].Text != "m249" {
		t.Fatalf("第一页内容 = %q .. %q", page.Items[0].Text, page.Items[99].Text)
	}

	page, err = ReadExternalHistory(directory, AgentClaude, sessionRef, page.NextCursor)
	if err != nil || len(page.Items) != 100 || !page.HasMore {
		t.Fatalf("第二页 = %#v, err = %v", page, err)
	}
	if page.Items[0].Text != "m50" || page.Items[99].Text != "m149" {
		t.Fatalf("第二页内容 = %q .. %q", page.Items[0].Text, page.Items[99].Text)
	}

	page, err = ReadExternalHistory(directory, AgentClaude, sessionRef, page.NextCursor)
	if err != nil || len(page.Items) != 50 || page.HasMore {
		t.Fatalf("第三页 = %#v, err = %v", page, err)
	}
	if page.Items[0].Text != "m0" || page.Items[49].Text != "m49" {
		t.Fatalf("第三页内容 = %q .. %q", page.Items[0].Text, page.Items[49].Text)
	}
}

func TestHistoryCacheInvalidatesWhenFileChanges(t *testing.T) {
	home := t.TempDir()
	t.Setenv("CLAUDE_CONFIG_DIR", home)
	directory := filepath.Join(home, "workspace")
	sessionRef := "cache-session"
	path := filepath.Join(home, "projects", claudeProjectSlug(directory), sessionRef+".jsonl")
	writeHistoryFixture(t, path, `{"type":"user","message":{"role":"user","content":[{"type":"text","text":"one"}]}}`)

	page, err := ReadExternalHistory(directory, AgentClaude, sessionRef, "")
	if err != nil || len(page.Items) != 1 {
		t.Fatalf("首次读取 = %#v, err = %v", page, err)
	}
	file, err := os.OpenFile(path, os.O_APPEND|os.O_WRONLY, 0o600)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := file.WriteString(`{"type":"user","message":{"role":"user","content":[{"type":"text","text":"two"}]}}` + "\n"); err != nil {
		t.Fatal(err)
	}
	_ = file.Close()

	page, err = ReadExternalHistory(directory, AgentClaude, sessionRef, "")
	if err != nil || len(page.Items) != 2 {
		t.Fatalf("修改后读取 = %#v, err = %v", page, err)
	}
}

func TestReadExternalHistoryRejectsUnsafeSessionRef(t *testing.T) {
	if _, err := ReadExternalHistory(t.TempDir(), AgentClaude, "../../etc/passwd", ""); err == nil {
		t.Fatal("不安全会话 ID 应被拒绝")
	}
}

func TestCheckAttachmentPaths(t *testing.T) {
	directory := t.TempDir()
	filePath := filepath.Join(directory, "file.txt")
	if err := os.WriteFile(filePath, []byte("hello"), 0o600); err != nil {
		t.Fatal(err)
	}
	checks := CheckAttachmentPaths([]string{filePath, directory, filepath.Join(directory, "missing.txt")})
	if len(checks) != 3 {
		t.Fatalf("checks = %#v", checks)
	}
	if checks[0].Kind != "file" || checks[0].Size != 5 {
		t.Fatalf("文件检查 = %#v", checks[0])
	}
	if checks[1].Kind != "dir" {
		t.Fatalf("目录检查 = %#v", checks[1])
	}
	if checks[2].Kind != "missing" {
		t.Fatalf("缺失检查 = %#v", checks[2])
	}
}

func TestCanonicalHistoryDirectoryResolvesSymlink(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("Windows 符号链接需要额外权限")
	}
	root := t.TempDir()
	target := filepath.Join(root, "target")
	if err := os.MkdirAll(target, 0o700); err != nil {
		t.Fatal(err)
	}
	link := filepath.Join(root, "link")
	if err := os.Symlink(target, link); err != nil {
		t.Fatal(err)
	}
	if !sameHistoryDirectory(canonicalHistoryDirectory(link), canonicalHistoryDirectory(target)) {
		t.Fatalf("符号链接目录未规范化: %q vs %q", canonicalHistoryDirectory(link), canonicalHistoryDirectory(target))
	}
}

func TestParseCodexHistoryExtendedItems(t *testing.T) {
	home := t.TempDir()
	t.Setenv("CODEX_HOME", home)
	directory := filepath.Join(home, "workspace")
	if err := os.MkdirAll(directory, 0o700); err != nil {
		t.Fatal(err)
	}
	sessionRef := "01a2b000-0000-7000-8000-000000000001"
	path := filepath.Join(home, "sessions", "2026", "12", "25", "rollout-2026-12-25T10-00-00-"+sessionRef+".jsonl")
	writeHistoryFixture(t, path,
		`{"type":"session_meta","timestamp":"2026-12-25T02:00:00Z","payload":{"session_id":"`+sessionRef+`","id":"`+sessionRef+`","cwd":"`+directory+`","timestamp":"2026-12-25T02:00:00Z"}}`,
		`{"type":"response_item","payload":{"type":"message","id":"m1","role":"user","content":[{"type":"input_text","text":"看一下"}]}}`,
		`{"type":"response_item","payload":{"type":"web_search_call","id":"ws-1","status":"completed","action":{"type":"search","queries":["golang"]}}}`,
		`{"type":"event_msg","payload":{"type":"item_completed","item":{"type":"ImageView","id":"img-1","path":"/tmp/a.png"}}}`,
		`{"type":"event_msg","payload":{"type":"item_completed","item":{"type":"ContextCompaction","id":"compact-1"}}}`,
	)

	page, err := ReadExternalHistory(directory, AgentCodex, sessionRef, "")
	if err != nil {
		t.Fatalf("ReadExternalHistory() error = %v", err)
	}
	if len(page.Items) != 4 {
		t.Fatalf("items = %#v", page.Items)
	}
	search := page.Items[1]
	if search.Kind != "tool" || search.Name != "web-search" || search.Title != "搜索：golang" {
		t.Fatalf("搜索历史项 = %#v", search)
	}
	image := page.Items[2]
	if image.Kind != "tool" || image.Name != "image-view" || image.FilePath != "/tmp/a.png" {
		t.Fatalf("图片查看历史项 = %#v", image)
	}
	compaction := page.Items[3]
	if compaction.Kind != "compaction" || compaction.Compaction == nil || compaction.Compaction.State != "completed" {
		t.Fatalf("压缩历史项 = %#v", compaction)
	}
}
