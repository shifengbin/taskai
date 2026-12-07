package settings

import "os/exec"

const (
	TaskMenuItemDetectedCodexID  = "auto.agent.codex"
	TaskMenuItemDetectedClaudeID = "auto.agent.claude"
)

type CommandLookup func(string) (string, error)

type DetectedAgentCommands struct {
	Codex  bool
	Claude bool
}

func DetectInstalledAgentCommands() DetectedAgentCommands {
	return DetectAgentCommands(exec.LookPath)
}

func DetectAgentCommands(lookup CommandLookup) DetectedAgentCommands {
	_, codexError := lookup("codex")
	_, claudeError := lookup("claude")
	return DetectedAgentCommands{
		Codex:  codexError == nil,
		Claude: claudeError == nil,
	}
}

func detectedAgentKindForMenuItemID(id string) (string, bool) {
	switch id {
	case TaskMenuItemDetectedCodexID:
		return AgentKindCodex, true
	case TaskMenuItemDetectedClaudeID:
		return AgentKindClaude, true
	default:
		return "", false
	}
}

// IsDetectedAgentTaskMenuItemID reports whether id belongs to an automatically
// managed agent menu entry.
func IsDetectedAgentTaskMenuItemID(id string) bool {
	_, supported := detectedAgentKindForMenuItemID(id)
	return supported
}

func MergeDetectedAgentTaskMenuItems(items []TaskMenuItem, detected DetectedAgentCommands, dismissedLists ...[]string) ([]TaskMenuItem, bool) {
	merged := append([]TaskMenuItem(nil), items...)
	seen := make(map[string]bool, len(items))
	customChatAgents := make(map[string]bool, 2)
	for _, item := range items {
		seen[item.ID] = true
		if item.Kind == TaskMenuItemKindAgentChat && !IsDetectedAgentTaskMenuItemID(item.ID) {
			customChatAgents[item.Agent] = true
		}
	}
	dismissed := make(map[string]bool, 2)
	for _, dismissedList := range dismissedLists {
		for _, id := range dismissedList {
			dismissed[id] = true
		}
	}

	changed := false
	for _, item := range detectedAgentTaskMenuItems(detected) {
		if seen[item.ID] || dismissed[item.ID] || customChatAgents[item.Agent] {
			continue
		}
		merged = append(merged, item)
		changed = true
	}
	return merged, changed
}

func detectedAgentTaskMenuItems(detected DetectedAgentCommands) []TaskMenuItem {
	items := make([]TaskMenuItem, 0, 2)
	if detected.Codex {
		items = append(items, TaskMenuItem{
			ID:    TaskMenuItemDetectedCodexID,
			Kind:  TaskMenuItemKindAgentChat,
			Name:  AgentKindCodex,
			Agent: AgentKindCodex,
		})
	}
	if detected.Claude {
		items = append(items, TaskMenuItem{
			ID:    TaskMenuItemDetectedClaudeID,
			Kind:  TaskMenuItemKindAgentChat,
			Name:  AgentKindClaude,
			Agent: AgentKindClaude,
		})
	}
	return items
}

// MigrateDetectedAgentCommandMenuItems converts automatic menu entries that
// still use the old terminal command defaults into agent chat entries. Entries
// users have changed stay as ordinary command items.
func MigrateDetectedAgentCommandMenuItems(items []TaskMenuItem) ([]TaskMenuItem, bool) {
	migrated := append([]TaskMenuItem(nil), items...)
	changed := false
	for index, item := range migrated {
		agentKind, supported := detectedAgentKindForMenuItemID(item.ID)
		if !supported || item.Kind != TaskMenuItemKindCommand || item.Command != agentKind {
			continue
		}
		if !item.ShowTerminal || item.BeforeScript != nil || item.AfterScript != nil {
			continue
		}
		if !matchesDetectedAgentDefaultArguments(agentKind, item.Arguments) {
			continue
		}
		migrated[index].Kind = TaskMenuItemKindAgentChat
		migrated[index].Agent = agentKind
		migrated[index].Command = ""
		migrated[index].Arguments = nil
		migrated[index].ShowTerminal = false
		changed = true
	}
	return migrated, changed
}

// NeedsDetectedAgentCommandMenuMigration reports whether any automatic menu
// entry still needs the old command-to-chat conversion.
func NeedsDetectedAgentCommandMenuMigration(items []TaskMenuItem) bool {
	_, changed := MigrateDetectedAgentCommandMenuItems(items)
	return changed
}

func matchesDetectedAgentDefaultArguments(agentKind string, arguments []string) bool {
	var expected string
	switch agentKind {
	case AgentKindCodex:
		expected = "--yolo"
	case AgentKindClaude:
		expected = "--dangerously-skip-permissions"
	default:
		return false
	}
	return len(arguments) == 1 && arguments[0] == expected
}
