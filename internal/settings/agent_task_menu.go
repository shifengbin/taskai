package settings

import (
	"os/exec"
	"sort"
	"strings"
	"sync"
)

const (
	TaskMenuItemDetectedCodexID  = "auto.agent.codex"
	TaskMenuItemDetectedClaudeID = "auto.agent.claude"
)

type CommandLookup func(string) (string, error)

// DetectedAgentExtras 保存按代理目录检测到的全部代理命令结果。
type DetectedAgentExtras struct {
	Agents map[string]bool
}

type DetectedAgentCommands struct {
	Codex  bool
	Claude bool
	Extra  *DetectedAgentExtras
}

// AgentMenuDefinition 是后端代理能力目录中与菜单检测相关的描述。
type AgentMenuDefinition struct {
	ID               string
	Agent            string
	Name             string
	CommandNames     []string
	Order            int
	DefaultArguments []string
	PermissionModes  []AgentChatPermissionMode
}

func defaultAgentMenuDefinitions() []AgentMenuDefinition {
	return []AgentMenuDefinition{
		{
			ID: TaskMenuItemDetectedCodexID, Agent: AgentKindCodex, Name: AgentKindCodex,
			CommandNames: []string{AgentKindCodex}, Order: 0, DefaultArguments: []string{"--yolo"},
			PermissionModes: []AgentChatPermissionMode{
				AgentChatPermissionModeBypass, AgentChatPermissionModeApproval, AgentChatPermissionModeReadOnly,
			},
		},
		{
			ID: TaskMenuItemDetectedClaudeID, Agent: AgentKindClaude, Name: AgentKindClaude,
			CommandNames: []string{AgentKindClaude}, Order: 1, DefaultArguments: []string{"--dangerously-skip-permissions"},
			PermissionModes: []AgentChatPermissionMode{
				AgentChatPermissionModeBypass, AgentChatPermissionModeApproval, AgentChatPermissionModeAcceptEdits, AgentChatPermissionModePlan,
				AgentChatPermissionModeDontAsk, AgentChatPermissionModeAuto,
			},
		},
	}
}

var agentMenuState = struct {
	sync.RWMutex
	definitions []AgentMenuDefinition
}{definitions: defaultAgentMenuDefinitions()}

// SetAgentMenuDefinitions 更新代理菜单和权限模式定义，供应用启动时从能力目录注入。
func SetAgentMenuDefinitions(definitions []AgentMenuDefinition) {
	normalized := make([]AgentMenuDefinition, 0, len(definitions))
	for _, definition := range definitions {
		definition.ID = strings.TrimSpace(definition.ID)
		definition.Agent = strings.TrimSpace(definition.Agent)
		definition.Name = strings.TrimSpace(definition.Name)
		if definition.ID == "" || definition.Agent == "" {
			continue
		}
		if definition.Name == "" {
			definition.Name = definition.Agent
		}
		copied := definition
		copied.CommandNames = append([]string(nil), definition.CommandNames...)
		copied.DefaultArguments = append([]string(nil), definition.DefaultArguments...)
		copied.PermissionModes = append([]AgentChatPermissionMode(nil), definition.PermissionModes...)
		normalized = append(normalized, copied)
	}
	if len(normalized) == 0 {
		normalized = defaultAgentMenuDefinitions()
	}
	sort.SliceStable(normalized, func(i, j int) bool {
		if normalized[i].Order == normalized[j].Order {
			return i < j
		}
		return normalized[i].Order < normalized[j].Order
	})
	agentMenuState.Lock()
	agentMenuState.definitions = normalized
	agentMenuState.Unlock()
}

// AgentMenuDefinitions 返回当前代理菜单定义副本。
func AgentMenuDefinitions() []AgentMenuDefinition {
	agentMenuState.RLock()
	defer agentMenuState.RUnlock()
	result := make([]AgentMenuDefinition, len(agentMenuState.definitions))
	copy(result, agentMenuState.definitions)
	return result
}

// DetectedAgentMenuItemIDs 返回全部自动代理菜单项的稳定 ID。
func DetectedAgentMenuItemIDs() []string {
	definitions := AgentMenuDefinitions()
	ids := make([]string, 0, len(definitions))
	for _, definition := range definitions {
		ids = append(ids, definition.ID)
	}
	return ids
}

// RegisteredAgentKinds 返回全部已注册代理标识。
func RegisteredAgentKinds() []string {
	definitions := AgentMenuDefinitions()
	result := make([]string, 0, len(definitions))
	seen := make(map[string]bool, len(definitions))
	for _, definition := range definitions {
		if definition.Agent == "" || seen[definition.Agent] {
			continue
		}
		seen[definition.Agent] = true
		result = append(result, definition.Agent)
	}
	return result
}

func registeredAgentKind(agentKind string) bool {
	agentKind = strings.TrimSpace(agentKind)
	for _, known := range RegisteredAgentKinds() {
		if known == agentKind {
			return true
		}
	}
	return false
}

func DetectInstalledAgentCommands() DetectedAgentCommands {
	return detectInstalledAgentCommandsWithLookup(exec.LookPath)
}

func detectInstalledAgentCommandsWithLookup(lookup CommandLookup) DetectedAgentCommands {
	agents := make(map[string]bool)
	result := DetectedAgentCommands{}
	for _, definition := range AgentMenuDefinitions() {
		detected := false
		for _, command := range definition.CommandNames {
			if strings.TrimSpace(command) == "" {
				continue
			}
			if _, err := lookup(command); err == nil {
				detected = true
				break
			}
		}
		agents[definition.Agent] = detected
		if definition.Agent == AgentKindCodex {
			result.Codex = detected
		}
		if definition.Agent == AgentKindClaude {
			result.Claude = detected
		}
	}
	result.Extra = &DetectedAgentExtras{Agents: agents}
	return result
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
	for _, definition := range AgentMenuDefinitions() {
		if definition.ID == id {
			return definition.Agent, true
		}
	}
	return "", false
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
	for _, definition := range AgentMenuDefinitions() {
		detectedForAgent := false
		if detected.Extra != nil {
			detectedForAgent = detected.Extra.Agents[definition.Agent]
		} else {
			switch definition.Agent {
			case AgentKindCodex:
				detectedForAgent = detected.Codex
			case AgentKindClaude:
				detectedForAgent = detected.Claude
			}
		}
		if !detectedForAgent {
			continue
		}
		items = append(items, TaskMenuItem{
			ID:    definition.ID,
			Kind:  TaskMenuItemKindAgentChat,
			Name:  definition.Name,
			Agent: definition.Agent,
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
	var expected []string
	for _, definition := range AgentMenuDefinitions() {
		if definition.Agent == agentKind {
			expected = definition.DefaultArguments
			break
		}
	}
	if len(expected) == 0 || len(arguments) != len(expected) {
		return false
	}
	for index := range expected {
		if arguments[index] != expected[index] {
			return false
		}
	}
	return true
}
