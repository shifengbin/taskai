package settings

import (
	"reflect"
	"testing"
)

func TestAgentChatPermissionModesByAgent(t *testing.T) {
	cases := []struct {
		agent     string
		wantModes []AgentChatPermissionMode
		accepted  map[AgentChatPermissionMode]bool
	}{
		{
			agent: AgentKindClaude,
			wantModes: []AgentChatPermissionMode{
				AgentChatPermissionModeBypass,
				AgentChatPermissionModeApproval,
				AgentChatPermissionModeAcceptEdits,
				AgentChatPermissionModePlan,
				AgentChatPermissionModeDontAsk,
				AgentChatPermissionModeAuto,
			},
			accepted: map[AgentChatPermissionMode]bool{
				AgentChatPermissionModeBypass:      true,
				AgentChatPermissionModeApproval:    true,
				AgentChatPermissionModeAcceptEdits: true,
				AgentChatPermissionModePlan:        true,
				AgentChatPermissionModeDontAsk:     true,
				AgentChatPermissionModeAuto:        true,
				AgentChatPermissionModeReadOnly:    false,
				"unknown":                          false,
				"":                                 false,
			},
		},
		{
			agent: AgentKindCodex,
			wantModes: []AgentChatPermissionMode{
				AgentChatPermissionModeBypass,
				AgentChatPermissionModeApproval,
				AgentChatPermissionModeReadOnly,
			},
			accepted: map[AgentChatPermissionMode]bool{
				AgentChatPermissionModeBypass:      true,
				AgentChatPermissionModeApproval:    true,
				AgentChatPermissionModeReadOnly:    true,
				AgentChatPermissionModeAcceptEdits: false,
				AgentChatPermissionModePlan:        false,
				AgentChatPermissionModeDontAsk:     false,
				AgentChatPermissionModeAuto:        false,
				"unknown":                          false,
			},
		},
		{
			agent:     "unknown",
			wantModes: nil,
			accepted: map[AgentChatPermissionMode]bool{
				AgentChatPermissionModeBypass:   false,
				AgentChatPermissionModeApproval: false,
			},
		},
	}
	for _, testCase := range cases {
		if got := AgentChatPermissionModes(testCase.agent); !reflect.DeepEqual(got, testCase.wantModes) {
			t.Fatalf("AgentChatPermissionModes(%q) = %#v, want %#v", testCase.agent, got, testCase.wantModes)
		}
		for mode, want := range testCase.accepted {
			if got := AgentChatPermissionModeSupported(testCase.agent, mode); got != want {
				t.Errorf("AgentChatPermissionModeSupported(%q, %q) = %t, want %t", testCase.agent, mode, got, want)
			}
		}
	}
}

func TestNormalizeAgentChatPermissionModeKeepsGlobalDefaultsOnly(t *testing.T) {
	// 全局默认设置仍只接受 bypass/approval，会话新增模式不得进入设置项。
	for _, mode := range []AgentChatPermissionMode{
		AgentChatPermissionModeAcceptEdits,
		AgentChatPermissionModePlan,
		AgentChatPermissionModeDontAsk,
		AgentChatPermissionModeAuto,
		AgentChatPermissionModeReadOnly,
	} {
		if got := NormalizeAgentChatPermissionMode(mode); got != DefaultAgentChatPermissionMode {
			t.Errorf("NormalizeAgentChatPermissionMode(%q) = %q, want %q", mode, got, DefaultAgentChatPermissionMode)
		}
	}
}
