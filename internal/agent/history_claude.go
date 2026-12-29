package agent

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"unicode/utf16"
)

// claudeHistoryLine 是 Claude Code 会话 JSONL 中一行需要读取的字段。
type claudeHistoryLine struct {
	Type        string `json:"type"`
	IsMeta      bool   `json:"isMeta"`
	IsSidechain bool   `json:"isSidechain"`
	Cwd         string `json:"cwd"`
	SessionID   string `json:"sessionId"`
	UUID        string `json:"uuid"`
	Timestamp   string `json:"timestamp"`
	Effort      string `json:"effort"`
	AITitle     string `json:"aiTitle"`
	CustomTitle string `json:"customTitle"`
	Summary     string `json:"summary"`
	Message     struct {
		ID      string          `json:"id"`
		Role    string          `json:"role"`
		Content json.RawMessage `json:"content"`
	} `json:"message"`
}

type claudeHistoryBlock struct {
	Type      string          `json:"type"`
	Text      string          `json:"text"`
	Thinking  string          `json:"thinking"`
	ID        string          `json:"id"`
	Name      string          `json:"name"`
	Input     json.RawMessage `json:"input"`
	ToolUseID string          `json:"tool_use_id"`
	Content   json.RawMessage `json:"content"`
	IsError   bool            `json:"is_error"`
}

func claudeHistoryHome() string {
	if value := strings.TrimSpace(os.Getenv("CLAUDE_CONFIG_DIR")); value != "" {
		return value
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return ""
	}
	return filepath.Join(home, ".claude")
}

// claudeProjectSlug 把工作目录转换成 Claude Code 的项目文件夹名：
// 逐 UTF-16 单元处理，字母和数字保留，其它字符替换为 "-"。
func claudeProjectSlug(cwd string) string {
	units := utf16.Encode([]rune(cwd))
	var builder strings.Builder
	builder.Grow(len(units))
	for _, unit := range units {
		if unit >= 'a' && unit <= 'z' || unit >= 'A' && unit <= 'Z' || unit >= '0' && unit <= '9' {
			builder.WriteByte(byte(unit))
		} else {
			builder.WriteByte('-')
		}
	}
	return builder.String()
}

func sameHistoryText(left, right string) bool {
	if runtime.GOOS == "windows" {
		return strings.EqualFold(left, right)
	}
	return left == right
}

func claudeProjectFolders(projects, slug string) []string {
	if slug == "" {
		return nil
	}
	if len(slug) <= 200 {
		return []string{filepath.Join(projects, slug)}
	}
	entries, err := os.ReadDir(projects)
	if err != nil {
		return nil
	}
	prefix := slug[:200]
	folders := make([]string, 0, len(entries))
	for _, entry := range entries {
		if !entry.IsDir() {
			continue
		}
		name := entry.Name()
		if len(name) >= len(prefix) && sameHistoryText(name[:len(prefix)], prefix) {
			folders = append(folders, filepath.Join(projects, name))
		}
	}
	return folders
}

func listClaudeHistorySessions(directory string) ([]ExternalSessionSummary, error) {
	home := claudeHistoryHome()
	if home == "" {
		return nil, nil
	}
	projects := filepath.Join(home, "projects")
	folders := claudeProjectFolders(projects, claudeProjectSlug(directory))
	if len(folders) == 0 {
		return nil, nil
	}
	summaries := make([]ExternalSessionSummary, 0)
	for _, folder := range folders {
		entries, err := os.ReadDir(folder)
		if err != nil {
			continue
		}
		for _, entry := range entries {
			if entry.IsDir() || !strings.HasSuffix(entry.Name(), ".jsonl") {
				continue
			}
			sessionRef := strings.TrimSuffix(entry.Name(), ".jsonl")
			if !safeHistorySessionRef(sessionRef) {
				continue
			}
			path := filepath.Join(folder, entry.Name())
			summary, err := readClaudeHistorySummary(path)
			if err != nil {
				continue
			}
			summary.Agent = AgentClaude
			summary.SessionRef = sessionRef
			summary.Cwd = directory
			if summary.Title == "" {
				summary.Title = "Claude · " + shortSessionRef(sessionRef)
			}
			summaries = append(summaries, summary)
		}
	}
	return summaries, nil
}

// readClaudeHistorySummary 只扫描标题、第一条用户消息和更新时间，不构造完整条目。
func readClaudeHistorySummary(path string) (ExternalSessionSummary, error) {
	info, err := os.Stat(path)
	if err != nil {
		return ExternalSessionSummary{}, err
	}
	summary := ExternalSessionSummary{UpdatedAt: info.ModTime()}
	var aiTitle, customTitle, summaryText, firstUser, cwd string
	err = scanHistoryLines(path, func(line []byte) error {
		var entry claudeHistoryLine
		if json.Unmarshal(line, &entry) != nil || entry.IsMeta || entry.IsSidechain {
			return nil
		}
		if entry.Cwd != "" {
			cwd = entry.Cwd
		}
		switch entry.Type {
		case "ai-title":
			if entry.AITitle != "" {
				aiTitle = entry.AITitle
			}
		case "custom-title":
			if entry.CustomTitle != "" {
				customTitle = entry.CustomTitle
			}
		case "summary":
			if entry.Summary != "" {
				summaryText = entry.Summary
			}
		case "user":
			if firstUser == "" {
				firstUser = claudeHistoryUserText(entry.Message.Content)
			}
		}
		return nil
	})
	if err != nil {
		return ExternalSessionSummary{}, err
	}
	for _, candidate := range []string{customTitle, aiTitle, summaryText, firstUser} {
		if title := historyTitle(candidate); title != "" {
			summary.Title = title
			break
		}
	}
	if cwd != "" {
		summary.Cwd = cwd
	}
	return summary, nil
}

func claudeHistoryUserText(raw json.RawMessage) string {
	blocks, text := claudeHistoryBlocks(raw)
	if text == "" {
		parts := make([]string, 0, len(blocks))
		for _, block := range blocks {
			if block.Type == "text" && block.Text != "" {
				parts = append(parts, block.Text)
			}
		}
		text = strings.Join(parts, "\n")
	}
	display, keep := claudeUserDisplayText(text)
	if !keep {
		return ""
	}
	return historyTitle(display)
}

// claudeUserDisplayText 把 Claude 本地命令记录还原为 `/命令 参数` 形式的用户输入，
// 并过滤命令输出等非对话内容。
func claudeUserDisplayText(text string) (string, bool) {
	trimmed := strings.TrimSpace(text)
	if trimmed == "" {
		return "", false
	}
	if name := claudeCommandField(trimmed, "command-name"); name != "" {
		if args := claudeCommandField(trimmed, "command-args"); args != "" {
			return name + " " + args, true
		}
		return name, true
	}
	if strings.HasPrefix(trimmed, "<local-command-") || strings.HasPrefix(trimmed, "<command-message>") ||
		strings.HasPrefix(trimmed, "<task-notification>") || strings.HasPrefix(trimmed, "[SYSTEM NOTIFICATION - NOT USER INPUT]") {
		return "", false
	}
	return text, true
}

// claudeCommandField 提取 Claude 本地命令 XML 标签中的字段文本。
func claudeCommandField(text, tag string) string {
	start := "<" + tag + ">"
	end := "</" + tag + ">"
	begin := strings.Index(text, start)
	if begin < 0 {
		return ""
	}
	begin += len(start)
	finish := strings.Index(text[begin:], end)
	if finish < 0 {
		return ""
	}
	return strings.TrimSpace(text[begin : begin+finish])
}

func claudeHistoryBlocks(raw json.RawMessage) ([]claudeHistoryBlock, string) {
	if len(raw) == 0 {
		return nil, ""
	}
	var text string
	if err := json.Unmarshal(raw, &text); err == nil {
		return nil, strings.TrimSpace(text)
	}
	var blocks []claudeHistoryBlock
	if err := json.Unmarshal(raw, &blocks); err == nil {
		return blocks, ""
	}
	return nil, ""
}

func findClaudeHistorySource(directory, sessionRef string) (historySource, error) {
	home := claudeHistoryHome()
	if home == "" {
		return historySource{}, errors.New("找不到 Claude 配置目录")
	}
	projects := filepath.Join(home, "projects")
	for _, folder := range claudeProjectFolders(projects, claudeProjectSlug(directory)) {
		path := filepath.Join(folder, sessionRef+".jsonl")
		info, err := os.Stat(path)
		if err != nil || !info.Mode().IsRegular() {
			continue
		}
		files := []string{path}
		return historySource{agent: AgentClaude, sessionRef: sessionRef, files: files, signature: historySignature(files)}, nil
	}
	return historySource{}, errors.New("会话记录不存在")
}

// parseClaudeHistory 把 Claude JSONL 解析成聊天条目，保留消息、思考、工具调用和结果。
// 同时重放任务跟踪工具得到最终计划状态；任务工具不生成普通工具条目。
func parseClaudeHistory(path string) ([]HistoryItem, *PlanState, error) {
	items := make([]HistoryItem, 0)
	toolIndex := make(map[string]int)
	messageIndex := 0
	planTracker := newClaudePlanTracker()
	err := scanHistoryLines(path, func(line []byte) error {
		var entry claudeHistoryLine
		if json.Unmarshal(line, &entry) != nil || entry.IsMeta || entry.IsSidechain {
			return nil
		}
		itemStart := len(items)
		defer func() {
			if timestamp := parseHistoryTime(entry.Timestamp); !timestamp.IsZero() {
				millis := timestamp.UnixMilli()
				for index := itemStart; index < len(items); index++ {
					if items[index].Timestamp == 0 {
						items[index].Timestamp = millis
					}
				}
			}
		}()
		switch entry.Type {
		case "user":
			blocks, text := claudeHistoryBlocks(entry.Message.Content)
			userID := entry.UUID
			if userID == "" {
				userID = "user-" + strconv.Itoa(messageIndex)
			}
			messageIndex++
			if text != "" {
				if display, keep := claudeUserDisplayText(text); keep {
					items = append(items, HistoryItem{ID: userID, Kind: "user", Text: display})
				}
				return nil
			}
			parts := make([]string, 0, len(blocks))
			for _, block := range blocks {
				switch block.Type {
				case "text":
					if strings.TrimSpace(block.Text) != "" {
						parts = append(parts, block.Text)
					}
				case "tool_result":
					if planTracker.HandleToolResult(block.ToolUseID, block.IsError, block.Content) {
						continue
					}
					completeClaudeHistoryTool(items, toolIndex, block)
				}
			}
			if len(parts) > 0 {
				if display, keep := claudeUserDisplayText(strings.Join(parts, "\n")); keep {
					items = append(items, HistoryItem{ID: userID, Kind: "user", Text: display})
				}
			}
		case "assistant":
			blocks, text := claudeHistoryBlocks(entry.Message.Content)
			messageID := entry.Message.ID
			if messageID == "" {
				messageID = entry.UUID
			}
			if text != "" {
				items = append(items, HistoryItem{ID: messageID + ":0", Kind: "assistant", Text: text})
				return nil
			}
			blockID := entry.UUID
			if blockID == "" {
				blockID = messageID
			}
			for index, block := range blocks {
				itemID := blockID + ":" + strconv.Itoa(index)
				switch block.Type {
				case "text":
					if strings.TrimSpace(block.Text) != "" {
						items = append(items, HistoryItem{ID: itemID, Kind: "assistant", Text: block.Text})
					}
				case "thinking":
					if strings.TrimSpace(block.Thinking) != "" {
						items = append(items, HistoryItem{ID: itemID, Kind: "reasoning", Text: block.Thinking})
					}
				case "tool_use":
					toolID := block.ID
					if toolID == "" {
						toolID = itemID
					}
					if planTracker.HandleToolUse(toolID, block.Name, block.Input) {
						continue
					}
					name, title := claudeToolCall(block.Name, block.Input)
					items = append(items, HistoryItem{
						ID: toolID, Kind: "tool", Name: name, Title: title, Status: "running",
						Input: block.Input, FilePath: firstJSONString(block.Input, "file_path", "path"),
						Diff: claudeToolDiff(block.Name, block.Input),
					})
					toolIndex[toolID] = len(items) - 1
				}
			}
		}
		return nil
	})
	if err != nil {
		return nil, nil, err
	}
	finishInterruptedHistoryTools(items)
	plan := planTracker.Snapshot()
	if len(plan.Steps) == 0 {
		return items, nil, nil
	}
	return items, &plan, nil
}

func completeClaudeHistoryTool(items []HistoryItem, toolIndex map[string]int, block claudeHistoryBlock) {
	index, found := toolIndex[block.ToolUseID]
	if !found {
		return
	}
	status := "success"
	if block.IsError {
		status = "error"
	}
	items[index].Status = status
	items[index].Output = claudeContentText(block.Content)
}

func finishInterruptedHistoryTools(items []HistoryItem) {
	for index := range items {
		if items[index].Kind == "tool" && items[index].Status == "running" {
			items[index].Status = "error"
			items[index].Error = "会话已中断"
		}
	}
}

func shortSessionRef(sessionRef string) string {
	if len(sessionRef) <= 8 {
		return sessionRef
	}
	return sessionRef[:8]
}
