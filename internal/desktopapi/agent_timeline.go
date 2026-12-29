package desktopapi

import (
	"errors"
	"strings"

	"taskai/internal/agent"
	"taskai/internal/remote"
	"taskai/internal/settings"
)

// syncAgentMenuDefinitions 把代理能力目录同步给设置层，用于命令检测、菜单和权限模式校验。
func syncAgentMenuDefinitions() {
	catalog := agent.AgentCatalogSnapshot()
	definitions := make([]settings.AgentMenuDefinition, 0, len(catalog.Agents))
	for _, descriptor := range catalog.Agents {
		modes := make([]settings.AgentChatPermissionMode, 0, len(descriptor.PermissionModes))
		for _, mode := range descriptor.PermissionModes {
			modes = append(modes, settings.AgentChatPermissionMode(mode.Value))
		}
		definitions = append(definitions, settings.AgentMenuDefinition{
			ID: descriptor.AutoMenuID, Agent: descriptor.ID, Name: descriptor.MenuName,
			CommandNames: append([]string(nil), descriptor.CommandNames...), Order: descriptor.AutoMenuOrder,
			DefaultArguments: append([]string(nil), descriptor.DefaultArguments...), PermissionModes: modes,
		})
	}
	settings.SetAgentMenuDefinitions(definitions)
}

// GetAgentCatalog 返回后端注册的全部代理能力描述。
func (app *App) GetAgentCatalog() (agent.AgentCatalog, error) {
	if app.agents == nil {
		return agent.AgentCatalog{}, nil
	}
	return app.agents.GetAgentCatalog(), nil
}

// GetAgentTimeline 返回 PC 视角的统一时间线页。
func (app *App) GetAgentTimeline(target agent.TimelineTarget, view, cursor string, limit int) (agent.TimelinePage, error) {
	return app.getAgentTimelineAs(localClientID, target, view, cursor, limit)
}

func (app *App) getAgentTimelineAs(clientID string, target agent.TimelineTarget, view, cursor string, limit int) (agent.TimelinePage, error) {
	if err := app.authorizeAgentTimeline(clientID, target); err != nil {
		return agent.TimelinePage{}, err
	}
	page, err := app.agents.GetTimeline(target, view, cursor, limit)
	if err != nil {
		return agent.TimelinePage{}, mapAgentTimelineError(err)
	}
	return page, nil
}

// GetAgentTurnSteps 返回指定轮次的步骤列表。
func (app *App) GetAgentTurnSteps(target agent.TimelineTarget, turnID, cursor string, limit int) (agent.TimelineStepListPage, error) {
	return app.getAgentTurnStepsAs(localClientID, target, turnID, cursor, limit)
}

func (app *App) getAgentTurnStepsAs(clientID string, target agent.TimelineTarget, turnID, cursor string, limit int) (agent.TimelineStepListPage, error) {
	if err := app.authorizeAgentTimeline(clientID, target); err != nil {
		return agent.TimelineStepListPage{}, err
	}
	page, err := app.agents.GetTurnSteps(target, turnID, cursor, limit)
	if err != nil {
		return agent.TimelineStepListPage{}, mapAgentTimelineError(err)
	}
	return page, nil
}

// GetAgentStepDetail 返回单个步骤的完整详情。
func (app *App) GetAgentStepDetail(target agent.TimelineTarget, stepID, cursor string, limit int) (agent.TimelineDetailPage, error) {
	return app.getAgentStepDetailAs(localClientID, target, stepID, cursor, limit)
}

func (app *App) getAgentStepDetailAs(clientID string, target agent.TimelineTarget, stepID, cursor string, limit int) (agent.TimelineDetailPage, error) {
	if err := app.authorizeAgentTimeline(clientID, target); err != nil {
		return agent.TimelineDetailPage{}, err
	}
	page, err := app.agents.GetStepDetail(target, stepID, cursor, limit)
	if err != nil {
		return agent.TimelineDetailPage{}, mapAgentTimelineError(err)
	}
	return page, nil
}

// GetAgentTurnFileChanges 返回指定轮次按路径合并后的文件更改。
func (app *App) GetAgentTurnFileChanges(target agent.TimelineTarget, turnID string) (agent.TimelineFileChangesPage, error) {
	return app.getAgentTurnFileChangesAs(localClientID, target, turnID)
}

func (app *App) getAgentTurnFileChangesAs(clientID string, target agent.TimelineTarget, turnID string) (agent.TimelineFileChangesPage, error) {
	if err := app.authorizeAgentTimeline(clientID, target); err != nil {
		return agent.TimelineFileChangesPage{}, err
	}
	page, err := app.agents.GetTurnFileChanges(target, turnID)
	if err != nil {
		return agent.TimelineFileChangesPage{}, mapAgentTimelineError(err)
	}
	return page, nil
}

// SetAgentDetailWatch 登记当前客户端展开查看的轮次、步骤和文件更改。
func (app *App) SetAgentDetailWatch(taskID, sessionID string, watch agent.TimelineWatch) error {
	return app.setAgentDetailWatchAs(localClientID, taskID, sessionID, watch)
}

func (app *App) setAgentDetailWatchAs(clientID, taskID, sessionID string, watch agent.TimelineWatch) error {
	if err := app.ensureSessionOwner("agent", taskID, sessionID, clientID); err != nil {
		return err
	}
	return mapAgentTimelineError(app.agents.SetDetailWatch(taskID, sessionID, watch))
}

func (app *App) authorizeAgentTimeline(clientID string, target agent.TimelineTarget) error {
	clientID = ownedClientID(clientID)
	if strings.TrimSpace(target.TaskID) == "" {
		return remote.NewError(400, "invalid_target", "任务 ID 不能为空")
	}
	if strings.TrimSpace(target.SessionID) != "" {
		if err := app.ensureSessionOwner("agent", target.TaskID, target.SessionID, clientID); err != nil {
			return err
		}
		return nil
	}
	if strings.TrimSpace(target.Agent) == "" || strings.TrimSpace(target.SessionRef) == "" {
		return remote.NewError(400, "invalid_target", "历史会话目标需要代理类型和会话 ID")
	}
	if live, found := app.agents.FindBySessionRef(target.TaskID, target.SessionRef); found {
		owner, _ := app.sessionOwner("agent", target.TaskID, live.ID)
		if owner != clientID {
			return remote.NewError(403, "session_not_owned", "该会话属于其它设备，需要先转移所有权")
		}
	}
	return nil
}

func mapAgentTimelineError(err error) error {
	if err == nil {
		return nil
	}
	var timelineErr *agent.TimelineError
	if !errors.As(err, &timelineErr) {
		return err
	}
	status := 400
	switch timelineErr.Code {
	case "agent_session_not_found", "session_history_not_found", "detail_expired", "turn_not_found", "step_not_found":
		status = 404
	case "session_history_unavailable":
		status = 500
	}
	return remote.NewError(status, timelineErr.Code, timelineErr.Message)
}
