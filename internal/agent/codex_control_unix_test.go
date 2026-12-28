//go:build !windows

package agent

import (
	"testing"

	"taskai/internal/settings"
)

func codexControlIntegrationScript() string {
	return `#!/bin/sh
while IFS= read -r line; do
  printf '%s\n' "$line" >> requests.txt
  id=$(printf '%s' "$line" | sed -n 's/.*"id":\([0-9][0-9]*\).*/\1/p')
  case "$line" in
    *'"method":"initialize"'*) printf '{"jsonrpc":"2.0","id":%s,"result":{}}\n' "$id" ;;
    *'"method":"thread/start"'*) printf '{"jsonrpc":"2.0","id":%s,"result":{"thread":{"id":"thread-1"}}}\n' "$id" ;;
    *'"method":"skills/list"'*) printf '{"jsonrpc":"2.0","id":%s,"result":{"data":[]}}\n' "$id" ;;
    *'"method":"model/list"'*) printf '{"jsonrpc":"2.0","id":%s,"result":{"data":[]}}\n' "$id" ;;
    *'"method":"thread/goal/get"'*) printf '{"jsonrpc":"2.0","id":%s,"result":{"goal":null}}\n' "$id" ;;
    *'"method":"mcpServerStatus/list"'*) printf '{"jsonrpc":"2.0","id":%s,"result":{"data":[]}}\n' "$id" ;;
    *'"method":"thread/archive"'*) printf '{"jsonrpc":"2.0","id":%s,"result":{}}\n' "$id" ;;
    *'"method":"thread/delete"'*) printf '{"jsonrpc":"2.0","id":%s,"result":{}}\n' "$id" ;;
  esac
done
`
}

func TestCodexArchiveAndDeleteThreadIntegration(t *testing.T) {
	for _, action := range []string{"archive", "delete"} {
		t.Run(action, func(t *testing.T) {
			t.Setenv("CODEX_HOME", t.TempDir())
			directory := t.TempDir()
			writeFakeAgent(t, directory, "codex", codexControlIntegrationScript())
			manager := NewManager(func(Event) {})
			info, err := manager.Start("task-1", directory, AgentCodex, settings.AgentChatPermissionModeBypass, "", "", "")
			if err != nil {
				t.Fatalf("Start() error = %v", err)
			}
			if action == "archive" {
				err = manager.ArchiveThread("task-1", info.ID)
			} else {
				err = manager.DeleteThread("task-1", info.ID)
			}
			if err != nil {
				t.Fatalf("%s error = %v", action, err)
			}
			if _, found := manager.Get("task-1", info.ID); found {
				t.Fatalf("%s 成功后会话仍存在", action)
			}
			requests := readFakeAgentRequests(t, directory)
			marker := `"method":"thread/archive"`
			if action == "delete" {
				marker = `"method":"thread/delete"`
			}
			if line := requestLineContaining(t, requests, marker); line == "" {
				t.Fatalf("未发送 %s 请求: %s", marker, requests)
			}
		})
	}
}
