package settings

import (
	"errors"
	"testing"
)

func TestAgentMenuDefinitionsDriveDetectionAndMerge(t *testing.T) {
	t.Cleanup(func() { SetAgentMenuDefinitions(defaultAgentMenuDefinitions()) })
	definitions := append(defaultAgentMenuDefinitions(), AgentMenuDefinition{
		ID: "auto.agent.gemini", Agent: "gemini", Name: "gemini",
		CommandNames: []string{"gemini"}, Order: 2,
		PermissionModes: []AgentChatPermissionMode{AgentChatPermissionModeBypass},
	})
	SetAgentMenuDefinitions(definitions)
	if !registeredAgentKind("gemini") || !IsDetectedAgentTaskMenuItemID("auto.agent.gemini") {
		t.Fatal("custom agent definition was not registered")
	}
	if modes := AgentChatPermissionModes("gemini"); len(modes) != 1 || modes[0] != AgentChatPermissionModeBypass {
		t.Fatalf("gemini permission modes = %v", modes)
	}
	detected := detectInstalledAgentCommandsWithLookup(func(command string) (string, error) {
		if command == "gemini" {
			return "/usr/bin/gemini", nil
		}
		return "", errors.New("not found")
	})
	if detected.Extra == nil || !detected.Extra.Agents["gemini"] || detected.Extra.Agents["codex"] || detected.Extra.Agents["claude"] {
		t.Fatalf("detected = %+v", detected)
	}
	items, changed := MergeDetectedAgentTaskMenuItems(nil, detected)
	if !changed || len(items) != 1 {
		t.Fatalf("merged items = %+v, changed=%v", items, changed)
	}
	if items[0].ID != "auto.agent.gemini" || items[0].Agent != "gemini" || items[0].Name != "gemini" || items[0].Kind != TaskMenuItemKindAgentChat {
		t.Fatalf("merged item = %+v", items[0])
	}
	if ids := DetectedAgentMenuItemIDs(); len(ids) != 3 || ids[2] != "auto.agent.gemini" {
		t.Fatalf("detected menu ids = %v", ids)
	}
}
