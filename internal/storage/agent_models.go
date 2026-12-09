package storage

import (
	"fmt"
	"strings"

	"taskai/internal/settings"
)

// SaveAgentModelPreference 只更新一个代理的模型偏好，避免整份设置快照覆盖其他设置。
func (repository *Repository) SaveAgentModelPreference(agentKind, model string) error {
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
	models := make(map[string]string, len(data.Settings.AgentModels)+1)
	for key, value := range data.Settings.AgentModels {
		models[key] = value
	}
	if model = strings.TrimSpace(model); model == "" {
		delete(models, agentKind)
	} else {
		models[agentKind] = model
	}
	data.Settings.AgentModels = settings.NormalizeAgentModels(models)
	return repository.persistData(data)
}
