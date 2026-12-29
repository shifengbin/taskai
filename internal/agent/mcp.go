package agent

import (
	"encoding/json"
	"errors"
	"fmt"
	"sort"
	"strings"
	"time"
)

const claudeMCPStatusTimeout = 15 * time.Second

type claudeMCPStatusOutcome struct {
	servers []MCPServerStatus
	err     error
}

// parseClaudeControlResponseRaw 提取控制响应的 subtype、错误和 data.response 原始内容。
func parseClaudeControlResponseRaw(line []byte) (subtype, errorMessage string, response json.RawMessage, ok bool) {
	var envelope struct {
		Response struct {
			Subtype  string          `json:"subtype"`
			Error    string          `json:"error"`
			Response json.RawMessage `json:"response"`
		} `json:"response"`
	}
	if err := json.Unmarshal(line, &envelope); err != nil {
		return "", "", nil, false
	}
	return envelope.Response.Subtype, strings.TrimSpace(envelope.Response.Error), envelope.Response.Response, true
}

// countJSONMembers 统计 JSON 数组元素或对象键数量，解析失败返回 nil。
func countJSONMembers(raw json.RawMessage) *int {
	if len(raw) == 0 || string(raw) == "null" {
		return nil
	}
	var array []json.RawMessage
	if json.Unmarshal(raw, &array) == nil {
		count := len(array)
		return &count
	}
	var object map[string]json.RawMessage
	if json.Unmarshal(raw, &object) == nil {
		count := len(object)
		return &count
	}
	return nil
}

// normalizeMCPStatus 把两种代理的连接状态归一为统一取值。
func normalizeMCPStatus(status string) string {
	switch strings.ToLower(strings.TrimSpace(status)) {
	case "connected", "ready":
		return "connected"
	case "failed":
		return "failed"
	case "needs-auth", "authenticationrequired":
		return "needs-auth"
	case "pending", "starting", "notstarted", "not_started":
		return "pending"
	case "disabled", "cancelled", "canceled":
		return "disabled"
	case "":
		return "unknown"
	default:
		return status
	}
}

// parseClaudeMCPServers 解析 Claude 初始化或 mcp_status 返回的 mcpServers 列表。
func parseClaudeMCPServers(rawServers []json.RawMessage) []MCPServerStatus {
	servers := make([]MCPServerStatus, 0, len(rawServers))
	for _, raw := range rawServers {
		var entry struct {
			Name   string          `json:"name"`
			Status string          `json:"status"`
			Error  string          `json:"error"`
			Tools  json.RawMessage `json:"tools"`
			URL    string          `json:"url"`
		}
		if err := json.Unmarshal(raw, &entry); err != nil {
			continue
		}
		name := strings.TrimSpace(entry.Name)
		if name == "" {
			continue
		}
		servers = append(servers, MCPServerStatus{
			Name:      name,
			Status:    normalizeMCPStatus(entry.Status),
			ToolCount: countJSONMembers(entry.Tools),
			Error:     strings.TrimSpace(entry.Error),
			URL:       strings.TrimSpace(entry.URL),
		})
	}
	return servers
}

// emitMCP 保存最新 MCP 服务列表并推送 mcp.updated 事件。
func (session *Session) emitMCP(servers []MCPServerStatus) {
	if servers == nil {
		servers = []MCPServerStatus{}
	}
	copied := append([]MCPServerStatus(nil), servers...)
	session.mu.Lock()
	session.mcpServers = copied
	session.mu.Unlock()
	session.emit(EventMCP, MCPEventData{Servers: copied})
}

// RefreshMCP 刷新指定会话的 MCP 服务状态。
func (manager *Manager) RefreshMCP(taskID, sessionID string) ([]MCPServerStatus, error) {
	session := manager.session(taskID, sessionID)
	if session == nil {
		return nil, errors.New("代理会话不存在")
	}
	if !agentSupports(session.Agent, func(capabilities AgentCapabilityFlags) bool { return capabilities.MCP }) {
		return nil, agentUnsupportedError(session.Agent, "刷新 MCP 状态", "")
	}
	return session.RefreshMCPStatus()
}

// RefreshMCPStatus 按代理类型重新读取 MCP 服务状态；失败时保留旧列表。
func (session *Session) RefreshMCPStatus() ([]MCPServerStatus, error) {
	switch session.Agent {
	case AgentClaude:
		return session.refreshClaudeMCPStatus()
	case AgentCodex:
		servers, err := session.refreshCodexMCPStatus(true)
		if err != nil {
			return nil, err
		}
		session.emitMCP(servers)
		return servers, nil
	default:
		return nil, errors.New("当前代理不支持刷新 MCP 状态")
	}
}

// refreshClaudeMCPStatus 发送 mcp_status 控制请求并等待响应。
func (session *Session) refreshClaudeMCPStatus() ([]MCPServerStatus, error) {
	session.mu.Lock()
	if session.closed || session.state == StateExited {
		session.mu.Unlock()
		return nil, errors.New("会话已结束，无法刷新 MCP 状态")
	}
	if session.state == StateStarting {
		session.mu.Unlock()
		return nil, errors.New("会话正在启动，暂时不能刷新 MCP 状态")
	}
	if session.pendingMCPStatus == nil {
		session.pendingMCPStatus = make(map[string]chan claudeMCPStatusOutcome)
	}
	requestID := newSessionRef()
	resultCh := make(chan claudeMCPStatusOutcome, 1)
	session.pendingMCPStatus[requestID] = resultCh
	timeout := session.mcpStatusTimeout
	if timeout <= 0 {
		timeout = claudeMCPStatusTimeout
	}
	session.mu.Unlock()

	if err := session.sendClaudeControlWithID("mcp_status", requestID, nil); err != nil {
		session.mu.Lock()
		delete(session.pendingMCPStatus, requestID)
		session.mu.Unlock()
		return nil, err
	}
	timer := time.NewTimer(timeout)
	defer timer.Stop()
	select {
	case outcome := <-resultCh:
		if outcome.err != nil {
			return nil, outcome.err
		}
		session.emitMCP(outcome.servers)
		return outcome.servers, nil
	case <-timer.C:
		session.mu.Lock()
		delete(session.pendingMCPStatus, requestID)
		session.mu.Unlock()
		return nil, errors.New("刷新 MCP 状态超时")
	case <-session.done:
		session.mu.Lock()
		delete(session.pendingMCPStatus, requestID)
		session.mu.Unlock()
		return nil, errors.New("会话已关闭，无法刷新 MCP 状态")
	}
}

// parseClaudeMCPStatusResponse 解析 mcp_status 控制响应。
func parseClaudeMCPStatusResponse(subtype, errorMessage string, response json.RawMessage) ([]MCPServerStatus, error) {
	if subtype == "error" {
		if errorMessage == "" {
			errorMessage = "刷新 MCP 状态失败"
		}
		return nil, errors.New(errorMessage)
	}
	var payload struct {
		McpServers []json.RawMessage `json:"mcpServers"`
	}
	if len(response) == 0 || json.Unmarshal(response, &payload) != nil || payload.McpServers == nil {
		return nil, errors.New("解析 MCP 状态响应失败")
	}
	return parseClaudeMCPServers(payload.McpServers), nil
}

// codexMCPStatusRaw 是 Codex mcpServerStatus/list 的单个服务条目。
type codexMCPStatusRaw struct {
	Name          string          `json:"name"`
	RuntimeStatus *string         `json:"runtimeStatus"`
	AuthStatus    string          `json:"authStatus"`
	Tools         json.RawMessage `json:"tools"`
	ToolsError    string          `json:"toolsError"`
	HTTPURL       string          `json:"httpUrl"`
}

// parseCodexMCPServers 解析 Codex mcpServerStatus/list 响应。
func parseCodexMCPServers(result json.RawMessage) ([]MCPServerStatus, error) {
	var response struct {
		Data []codexMCPStatusRaw `json:"data"`
	}
	if err := json.Unmarshal(result, &response); err != nil {
		return nil, fmt.Errorf("解析 MCP 服务列表失败: %w", err)
	}
	servers := make([]MCPServerStatus, 0, len(response.Data))
	for _, entry := range response.Data {
		name := strings.TrimSpace(entry.Name)
		if name == "" {
			continue
		}
		status := ""
		if entry.RuntimeStatus != nil {
			status = *entry.RuntimeStatus
		}
		servers = append(servers, MCPServerStatus{
			Name:       name,
			Status:     normalizeMCPStatus(status),
			AuthStatus: strings.TrimSpace(entry.AuthStatus),
			ToolCount:  countJSONMembers(entry.Tools),
			Error:      strings.TrimSpace(entry.ToolsError),
			URL:        strings.TrimSpace(entry.HTTPURL),
		})
	}
	sort.SliceStable(servers, func(i, j int) bool { return servers[i].Name < servers[j].Name })
	return servers, nil
}

// refreshCodexMCPStatus 查询 Codex MCP 状态；reload 为 true 时先重载 MCP 配置。
func (session *Session) refreshCodexMCPStatus(reload bool) ([]MCPServerStatus, error) {
	session.mu.Lock()
	threadID := session.sessionRef
	session.mu.Unlock()
	if strings.TrimSpace(threadID) == "" {
		return nil, errors.New("codex 线程尚未就绪")
	}
	if reload {
		if _, err := session.rpcRequest("config/mcpServer/reload", nil, handshakeTimeout); err != nil {
			return nil, fmt.Errorf("重载 MCP 配置失败: %w", err)
		}
	}
	result, err := session.rpcRequest("mcpServerStatus/list", map[string]any{
		"threadId": threadID,
		"detail":   "toolsAndAuthOnly",
	}, handshakeTimeout)
	if err != nil {
		return nil, fmt.Errorf("读取 MCP 状态失败: %w", err)
	}
	return parseCodexMCPServers(result)
}

// refreshCodexMCPInitial 在会话就绪后异步读取初始 MCP 状态，失败时保持静默。
func (session *Session) refreshCodexMCPInitial() {
	servers, err := session.refreshCodexMCPStatus(false)
	if err != nil {
		return
	}
	session.emitMCP(servers)
}

// handleCodexMCPStartupStatus 处理 startupStatus/updated 通知并局部更新服务列表。
func (session *Session) handleCodexMCPStartupStatus(params json.RawMessage) {
	var payload struct {
		Name          string  `json:"name"`
		Status        string  `json:"status"`
		Error         string  `json:"error"`
		FailureReason *string `json:"failureReason"`
	}
	if json.Unmarshal(params, &payload) != nil {
		return
	}
	name := strings.TrimSpace(payload.Name)
	if name == "" {
		return
	}
	status := normalizeMCPStatus(payload.Status)
	errorMessage := strings.TrimSpace(payload.Error)
	if errorMessage == "" && payload.FailureReason != nil && strings.TrimSpace(*payload.FailureReason) != "" {
		reason := strings.TrimSpace(*payload.FailureReason)
		if reason == "reauthenticationRequired" {
			errorMessage = "需要重新认证"
		} else {
			errorMessage = reason
		}
	}
	session.mu.Lock()
	servers := append([]MCPServerStatus(nil), session.mcpServers...)
	found := false
	for index := range servers {
		if servers[index].Name != name {
			continue
		}
		servers[index].Status = status
		if errorMessage != "" {
			servers[index].Error = errorMessage
		} else if status == "connected" {
			servers[index].Error = ""
		}
		found = true
		break
	}
	if !found {
		servers = append(servers, MCPServerStatus{Name: name, Status: status, Error: errorMessage})
	}
	session.mu.Unlock()
	session.emitMCP(servers)
}

// handleCodexElicitationRequest 处理 MCP 授权请求并生成交互事件。
func (session *Session) handleCodexElicitationRequest(requestID string, rpcID json.RawMessage, params json.RawMessage) {
	var raw struct {
		ServerName      string          `json:"serverName"`
		ThreadID        string          `json:"threadId"`
		Message         string          `json:"message"`
		Mode            string          `json:"mode"`
		RequestedSchema json.RawMessage `json:"requestedSchema"`
		URL             string          `json:"url"`
		ElicitationID   string          `json:"elicitationId"`
	}
	if err := json.Unmarshal(params, &raw); err != nil {
		_ = session.rpcRespond(rpcID, map[string]any{"action": "decline"})
		return
	}
	mode := strings.TrimSpace(raw.Mode)
	event := ElicitationEventData{
		RequestID: requestID, ServerName: strings.TrimSpace(raw.ServerName),
		Message: strings.TrimSpace(raw.Message), Mode: mode,
		URL: strings.TrimSpace(raw.URL), ElicitationID: strings.TrimSpace(raw.ElicitationID),
	}
	pendingMode := ""
	switch mode {
	case "form":
		schema, err := parseElicitationSchema(raw.RequestedSchema)
		if err != nil {
			_ = session.rpcRespond(rpcID, map[string]any{"action": "decline"})
			return
		}
		event.Mode = "form"
		event.Schema = schema
		pendingMode = "form"
	case "openai/form", "openaiForm":
		schema, err := parseElicitationSchema(raw.RequestedSchema)
		if err != nil {
			event.Mode = "unsupported"
			event.Message = firstNonEmptyString(event.Message, "当前授权表单格式不受支持")
			pendingMode = "unsupported"
		} else {
			event.Mode = "form"
			event.Schema = schema
			pendingMode = "form"
		}
	case "url":
		if event.URL == "" {
			_ = session.rpcRespond(rpcID, map[string]any{"action": "decline"})
			return
		}
		event.Mode = "url"
		pendingMode = "url"
	default:
		_ = session.rpcRespond(rpcID, map[string]any{"action": "decline"})
		return
	}
	pending := pendingApproval{
		RequestID: requestID, Agent: AgentCodex, Kind: "elicitation",
		Method: "mcpServer/elicitation/request", Params: params,
		RPCID: append(json.RawMessage(nil), rpcID...), Mode: pendingMode,
	}
	session.mu.Lock()
	session.pendingApprovals[requestID] = pending
	session.mu.Unlock()
	session.emit(EventElicitation, event)
}

// RespondElicitation 校验 MCP 授权动作后回复 Codex 并发出处理完成事件。
func (manager *Manager) RespondElicitation(taskID, sessionID, requestID, action string, content map[string]any) error {
	session := manager.session(taskID, sessionID)
	if session == nil {
		return errors.New("代理会话不存在")
	}
	return session.RespondElicitation(requestID, action, content)
}

// RespondElicitation 处理单个 MCP 授权请求。
func (session *Session) RespondElicitation(requestID, action string, content map[string]any) error {
	action = strings.TrimSpace(action)
	switch action {
	case "accept", "decline", "cancel":
	default:
		return fmt.Errorf("不支持的授权动作: %q", action)
	}
	session.mu.Lock()
	pending, found := session.pendingApprovals[requestID]
	if !found || pending.Method != "mcpServer/elicitation/request" {
		session.mu.Unlock()
		return errors.New("授权请求不存在或已处理")
	}
	session.mu.Unlock()

	if err := session.respondCodexElicitation(pending, action, content); err != nil {
		return err
	}
	session.mu.Lock()
	delete(session.pendingApprovals, requestID)
	session.mu.Unlock()
	session.emit(EventElicitationDone, ElicitationResolvedData{RequestID: requestID, Action: action})
	return nil
}

// respondCodexElicitation 按协议回复 MCP 授权请求，非法参数不删除待处理请求。
func (session *Session) respondCodexElicitation(pending pendingApproval, action string, content map[string]any) error {
	switch action {
	case "accept":
		if pending.Mode == "unsupported" {
			return errors.New("当前授权请求不支持接受，只能拒绝或取消")
		}
		if pending.Mode == "form" && content == nil {
			return errors.New("表单授权需要提交内容")
		}
	case "decline", "cancel":
	default:
		return fmt.Errorf("不支持的授权动作: %q", action)
	}
	response := map[string]any{"action": action}
	if action == "accept" && len(content) > 0 {
		response["content"] = content
	}
	return session.rpcRespond(pending.RPCID, response)
}

// parseElicitationSchema 解析 MCP 表单授权 schema 为前端可渲染字段。
func parseElicitationSchema(raw json.RawMessage) (*ElicitationSchema, error) {
	if len(raw) == 0 || string(raw) == "null" {
		return nil, errors.New("缺少表单 schema")
	}
	var schema struct {
		Type       string                     `json:"type"`
		Properties map[string]json.RawMessage `json:"properties"`
		Required   []string                   `json:"required"`
	}
	if err := json.Unmarshal(raw, &schema); err != nil {
		return nil, fmt.Errorf("解析表单 schema 失败: %w", err)
	}
	if schema.Properties == nil {
		return nil, errors.New("表单 schema 缺少 properties")
	}
	required := make(map[string]bool, len(schema.Required))
	for _, name := range schema.Required {
		required[strings.TrimSpace(name)] = true
	}
	names := make([]string, 0, len(schema.Properties))
	for name := range schema.Properties {
		names = append(names, name)
	}
	sort.Strings(names)
	fields := make([]ElicitationField, 0, len(names))
	for _, name := range names {
		field, err := parseElicitationField(name, schema.Properties[name], required[name])
		if err != nil {
			return nil, err
		}
		fields = append(fields, field)
	}
	return &ElicitationSchema{Fields: fields}, nil
}

// parseElicitationField 解析单个表单字段的标题、类型和枚举选项。
func parseElicitationField(name string, raw json.RawMessage, required bool) (ElicitationField, error) {
	var properties map[string]json.RawMessage
	if err := json.Unmarshal(raw, &properties); err != nil {
		return ElicitationField{}, fmt.Errorf("解析表单字段 %s 失败: %w", name, err)
	}
	field := ElicitationField{Name: name, Required: required}
	field.Title = jsonRawString(properties["title"])
	field.Description = jsonRawString(properties["description"])
	if options := parseElicitationEnumOptions(properties["enum"], properties["enumNames"]); len(options) > 0 {
		field.Type = "enum"
		field.Options = options
		return field, nil
	}
	if options := parseElicitationOneOfOptions(properties["oneOf"]); len(options) > 0 {
		field.Type = "enum"
		field.Options = options
		return field, nil
	}
	fieldType := strings.TrimSpace(jsonRawString(properties["type"]))
	switch fieldType {
	case "string", "number", "integer", "boolean":
		field.Type = fieldType
		return field, nil
	case "array":
		var items map[string]json.RawMessage
		if json.Unmarshal(properties["items"], &items) != nil {
			return ElicitationField{}, fmt.Errorf("不支持的数组字段 %s", name)
		}
		options := parseElicitationEnumOptions(items["enum"], nil)
		if len(options) == 0 {
			options = parseElicitationOneOfOptions(items["anyOf"])
		}
		if len(options) == 0 {
			return ElicitationField{}, fmt.Errorf("不支持的数组字段 %s", name)
		}
		field.Type = "multiSelect"
		field.Options = options
		return field, nil
	default:
		if len(properties["enum"]) > 0 {
			field.Type = "enum"
			field.Options = parseElicitationEnumOptions(properties["enum"], properties["enumNames"])
			return field, nil
		}
		return ElicitationField{}, fmt.Errorf("不支持的字段类型: %s", fieldType)
	}
}

func jsonRawString(raw json.RawMessage) string {
	if len(raw) == 0 {
		return ""
	}
	var value string
	if json.Unmarshal(raw, &value) == nil {
		return strings.TrimSpace(value)
	}
	return ""
}

// parseElicitationEnumOptions 解析 enum/enumNames 选项列表。
func parseElicitationEnumOptions(enumRaw, namesRaw json.RawMessage) []ElicitationOption {
	var values []string
	if len(enumRaw) == 0 || json.Unmarshal(enumRaw, &values) != nil || len(values) == 0 {
		return nil
	}
	var names []string
	_ = json.Unmarshal(namesRaw, &names)
	options := make([]ElicitationOption, 0, len(values))
	for index, value := range values {
		label := value
		if index < len(names) && strings.TrimSpace(names[index]) != "" {
			label = names[index]
		}
		options = append(options, ElicitationOption{Value: value, Label: label})
	}
	return options
}

// parseElicitationOneOfOptions 解析 oneOf const/title 枚举选项。
func parseElicitationOneOfOptions(raw json.RawMessage) []ElicitationOption {
	var entries []struct {
		Const string `json:"const"`
		Title string `json:"title"`
	}
	if len(raw) == 0 || json.Unmarshal(raw, &entries) != nil || len(entries) == 0 {
		return nil
	}
	options := make([]ElicitationOption, 0, len(entries))
	for _, entry := range entries {
		label := strings.TrimSpace(entry.Title)
		if label == "" {
			label = entry.Const
		}
		options = append(options, ElicitationOption{Value: entry.Const, Label: label})
	}
	return options
}
