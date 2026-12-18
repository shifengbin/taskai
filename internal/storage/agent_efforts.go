package storage

import (
	"fmt"
	"strings"

	"taskai/internal/settings"
)

// SaveAgentEffortPreference 只更新一个代理的思考等级偏好，避免整份设置快照覆盖其他设置。
func (repository *Repository) SaveAgentEffortPreference(agentKind, effort string) error {
	agentKind = strings.TrimSpace(agentKind)
	if agentKind != settings.AgentKindClaude && agentKind != settings.AgentKindCodex {
		return fmt.Errorf("不支持的代理类型: %q", agentKind)
	}
	repository.mutationMu.Lock()
	defer repository.mutationMu.Unlock()
	data, err := repository.Load()
	if err != nil {
		return err
	}
	efforts := make(map[string]string, len(data.Settings.AgentEfforts)+1)
	for key, value := range data.Settings.AgentEfforts {
		efforts[key] = value
	}
	if effort = strings.TrimSpace(effort); effort == "" {
		delete(efforts, agentKind)
	} else {
		efforts[agentKind] = effort
	}
	data.Settings.AgentEfforts = settings.NormalizeAgentEfforts(efforts)
	return repository.persistData(data)
}
