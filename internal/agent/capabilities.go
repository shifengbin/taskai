package agent

import "strings"

// AgentPermissionModeOption 是某个代理支持的一种权限模式及其展示文案。
type AgentPermissionModeOption struct {
	Value       string `json:"value"`
	Label       string `json:"label"`
	Description string `json:"description,omitempty"`
	Default     bool   `json:"default,omitempty"`
}

// AgentCapabilityFlags 声明代理支持的可选操作，客户端按声明显示或隐藏入口。
type AgentCapabilityFlags struct {
	RefreshUsage       bool `json:"refreshUsage,omitempty"`
	RewindFiles        bool `json:"rewindFiles,omitempty"`
	Fork               bool `json:"fork,omitempty"`
	Compact            bool `json:"compact,omitempty"`
	SideQuestion       bool `json:"sideQuestion,omitempty"`
	Goal               bool `json:"goal,omitempty"`
	Review             bool `json:"review,omitempty"`
	MCP                bool `json:"mcp,omitempty"`
	Skills             bool `json:"skills,omitempty"`
	MessageEdit        bool `json:"messageEdit,omitempty"`
	MessageDelete      bool `json:"messageDelete,omitempty"`
	BackgroundTaskStop bool `json:"backgroundTaskStop,omitempty"`
	SessionManage      bool `json:"sessionManage,omitempty"`
	ModeNextTurn       bool `json:"modeNextTurn,omitempty"`
	ClearInPlace       bool `json:"clearInPlace,omitempty"`
	CompactInstruction bool `json:"compactInstruction,omitempty"`
}

// AgentDescriptor 是后端提供给桌面端和安卓端的代理能力描述。
type AgentDescriptor struct {
	ID              string                       `json:"id"`
	DisplayName     string                       `json:"displayName"`
	Color           string                       `json:"color"`
	MenuName        string                       `json:"menuName,omitempty"`
	CommandNames    []string                     `json:"commandNames,omitempty"`
	AutoMenuID      string                       `json:"autoMenuId,omitempty"`
	AutoMenuOrder   int                          `json:"autoMenuOrder,omitempty"`
	DefaultArguments []string                    `json:"defaultArguments,omitempty"`
	PermissionModes []AgentPermissionModeOption  `json:"permissionModes"`
	Capabilities    AgentCapabilityFlags         `json:"capabilities"`
	AppCommands     []Command                    `json:"appCommands,omitempty"`
	HandledCommands []string                     `json:"handledCommands,omitempty"`
	LimitKindLabels map[string]string            `json:"limitKindLabels,omitempty"`
}

type AgentCatalog struct {
	Agents []AgentDescriptor `json:"agents"`
}

var agentDescriptors = []AgentDescriptor{
	{
		ID:               AgentCodex,
		DisplayName:      "Codex",
		Color:            "violet",
		MenuName:         AgentCodex,
		CommandNames:     []string{AgentCodex},
		AutoMenuID:       "auto.agent." + AgentCodex,
		AutoMenuOrder:    0,
		DefaultArguments: []string{"--yolo"},
		PermissionModes: []AgentPermissionModeOption{
			{Value: "bypass", Label: "跳过权限", Description: "不询问，直接使用完整权限", Default: true},
			{Value: "approval", Label: "需要审批", Description: "执行敏感操作前逐项确认"},
			{Value: "readOnly", Label: "只读分析", Description: "只读沙箱，修改文件需审批"},
		},
		Capabilities: AgentCapabilityFlags{
			Fork: true, Compact: true, SideQuestion: true, Goal: true, Review: true,
			MCP: true, Skills: true, MessageEdit: true, MessageDelete: true, SessionManage: true,
			ModeNextTurn: true,
		},
		AppCommands: []Command{
			{Name: "resume", Description: "恢复历史会话", Kind: "command"},
			{Name: "clear", Description: "清空当前对话", Kind: "command"},
			{Name: "btw", Description: "向当前会话旁问，不打断主任务", Kind: "command"},
			{Name: "fork", Description: "复制当前会话到后台新会话", Kind: "command"},
			{Name: "compact", Description: "压缩上下文", ArgumentHint: "可附说明", Kind: "command"},
			{Name: "review", Description: "选择目标并启动代码审查", Kind: "command"},
			{Name: "rename", Description: "重命名当前会话", ArgumentHint: "新名称", Kind: "command"},
			{Name: "archive", Description: "归档并关闭当前会话", Kind: "command"},
			{Name: "delete", Description: "删除并关闭当前会话", Kind: "command"},
			{Name: "goal", Description: "设置、查看或清除会话目标", ArgumentHint: "目标文本 | clear", Kind: "command"},
		},
		HandledCommands: []string{"resume", "clear", "fork", "btw", "compact", "new", "stop", "review", "rename", "archive", "delete", "goal"},
		LimitKindLabels: map[string]string{"codex": "Codex 限额"},
	},
	{
		ID:               AgentClaude,
		DisplayName:      "Claude",
		Color:            "cobalt",
		MenuName:         AgentClaude,
		CommandNames:     []string{AgentClaude},
		AutoMenuID:       "auto.agent." + AgentClaude,
		AutoMenuOrder:    1,
		DefaultArguments: []string{"--dangerously-skip-permissions"},
		PermissionModes: []AgentPermissionModeOption{
			{Value: "bypass", Label: "跳过权限", Description: "不询问，直接使用完整权限", Default: true},
			{Value: "approval", Label: "需要审批", Description: "执行敏感操作前逐项确认"},
			{Value: "acceptEdits", Label: "自动接受编辑", Description: "自动允许文件修改，命令仍需审批"},
			{Value: "plan", Label: "仅规划", Description: "只分析和制定计划，不修改文件"},
			{Value: "dontAsk", Label: "不询问直接拒绝", Description: "需要审批的操作直接拒绝"},
			{Value: "auto", Label: "自动审查", Description: "由分类器审查后自动执行"},
		},
		Capabilities: AgentCapabilityFlags{
			RefreshUsage: true, RewindFiles: true, Fork: true, Compact: true, SideQuestion: true,
			MCP: true, MessageEdit: true, MessageDelete: true, BackgroundTaskStop: true,
			ClearInPlace: true, CompactInstruction: true,
		},
		AppCommands: []Command{
			{Name: "resume", Description: "恢复历史会话", Kind: "command"},
			{Name: "clear", Description: "清空当前对话", Kind: "command"},
			{Name: "btw", Description: "向当前会话旁问，不打断主任务", Kind: "command"},
			{Name: "fork", Description: "复制当前会话到后台新会话", Kind: "command"},
			{Name: "compact", Description: "压缩上下文", ArgumentHint: "可附说明", Kind: "command"},
			{Name: "context", Description: "查看上下文用量", Kind: "command"},
		},
		HandledCommands: []string{"resume", "clear", "fork", "btw", "compact", "context"},
		LimitKindLabels: map[string]string{"claude": "Claude 用量"},
	},
}

// AgentCatalogSnapshot 返回代理能力描述的副本，按自动菜单顺序排列。
func AgentCatalogSnapshot() AgentCatalog {
	catalog := AgentCatalog{Agents: make([]AgentDescriptor, 0, len(agentDescriptors))}
	for _, descriptor := range agentDescriptors {
		catalog.Agents = append(catalog.Agents, cloneAgentDescriptor(descriptor))
	}
	return catalog
}

func cloneAgentDescriptor(descriptor AgentDescriptor) AgentDescriptor {
	copyDescriptor := descriptor
	copyDescriptor.CommandNames = append([]string(nil), descriptor.CommandNames...)
	copyDescriptor.DefaultArguments = append([]string(nil), descriptor.DefaultArguments...)
	copyDescriptor.PermissionModes = append([]AgentPermissionModeOption(nil), descriptor.PermissionModes...)
	copyDescriptor.AppCommands = append([]Command(nil), descriptor.AppCommands...)
	copyDescriptor.HandledCommands = append([]string(nil), descriptor.HandledCommands...)
	if descriptor.LimitKindLabels != nil {
		copyDescriptor.LimitKindLabels = make(map[string]string, len(descriptor.LimitKindLabels))
		for key, value := range descriptor.LimitKindLabels {
			copyDescriptor.LimitKindLabels[key] = value
		}
	}
	return copyDescriptor
}

// GetAgentCatalog 返回后端注册的全部代理能力描述。
func (manager *Manager) GetAgentCatalog() AgentCatalog {
	return AgentCatalogSnapshot()
}

// GetAgentDescriptor 按稳定标识查找代理描述。
func GetAgentDescriptor(id string) (AgentDescriptor, bool) {
	id = strings.ToLower(strings.TrimSpace(id))
	for _, descriptor := range agentDescriptors {
		if descriptor.ID == id {
			return cloneAgentDescriptor(descriptor), true
		}
	}
	return AgentDescriptor{}, false
}

// IsRegisteredAgent 判断代理标识是否已注册。
func IsRegisteredAgent(id string) bool {
	_, found := GetAgentDescriptor(id)
	return found
}

func agentSupports(agentKind string, check func(AgentCapabilityFlags) bool) bool {
	descriptor, found := GetAgentDescriptor(agentKind)
	if !found {
		return false
	}
	return check(descriptor.Capabilities)
}

func agentPermissionModeSupported(agentKind, mode string) bool {
	descriptor, found := GetAgentDescriptor(agentKind)
	if !found {
		return false
	}
	value := strings.TrimSpace(string(mode))
	if value == "" {
		value = "bypass"
	}
	for _, option := range descriptor.PermissionModes {
		if option.Value == value {
			return true
		}
	}
	return false
}

func agentUnsupportedError(agentKind, action, legacyMessage string) error {
	if legacyMessage != "" {
		if agentKind == AgentClaude || agentKind == AgentCodex {
			return &TimelineError{Code: "capability_unsupported", Message: legacyMessage}
		}
	}
	displayName := agentKind
	if descriptor, found := GetAgentDescriptor(agentKind); found {
		displayName = descriptor.DisplayName
	}
	return &TimelineError{Code: "capability_unsupported", Message: displayName + " 不支持" + action}
}
