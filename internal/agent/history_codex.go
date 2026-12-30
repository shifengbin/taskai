package agent

import (
	"bufio"
	"encoding/json"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"time"
)

type codexHistoryContent struct {
	Type string `json:"type"`
	Text string `json:"text"`
	Name string `json:"name"`
	Path string `json:"path"`
}

type codexHistoryPayload struct {
	TurnID    string                       `json:"turn_id"`
	Type      string                       `json:"type"`
	ID        string                       `json:"id"`
	SessionID string                       `json:"session_id"`
	ThreadID  string                       `json:"thread_id"`
	Cwd       string                       `json:"cwd"`
	Timestamp string                       `json:"timestamp"`
	Role      string                       `json:"role"`
	Message   string                       `json:"message"`
	Content   []codexHistoryContent        `json:"content"`
	Summary   []codexHistoryContent        `json:"summary"`
	Name      string                       `json:"name"`
	Arguments string                       `json:"arguments"`
	Input     string                       `json:"input"`
	CallID    string                       `json:"call_id"`
	Output    string                       `json:"output"`
	Query     string                       `json:"query"`
	Text      string                       `json:"text"`
	Action    json.RawMessage              `json:"action"`
	Item      *codexHistoryCompletedItem   `json:"item,omitempty"`
	Metadata  *codexHistoryMessageMetadata `json:"internal_chat_message_metadata_passthrough"`
}

type codexHistoryCompletedItem struct {
	Type    string                `json:"type"`
	ID      string                `json:"id"`
	Path    string                `json:"path"`
	Text    string                `json:"text"`
	Content []codexHistoryContent `json:"content"`
}

type codexHistoryMessageMetadata struct {
	ContentItemKinds []string `json:"content_item_kinds"`
}

type codexHistoryLine struct {
	Type      string              `json:"type"`
	Ordinal   int                 `json:"ordinal"`
	Timestamp string              `json:"timestamp"`
	Payload   codexHistoryPayload `json:"payload"`
}

type codexHistoryFile struct {
	path          string
	sessionRef    string
	cwd           string
	at            time.Time
	mod           time.Time
	cutoffOrdinal int
}

func codexHistoryHome() string {
	if value := strings.TrimSpace(os.Getenv("CODEX_HOME")); value != "" {
		return value
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return ""
	}
	return filepath.Join(home, ".codex")
}

// readCodexSessionMeta 读取 rollout 第一行的 session_meta。
func readCodexSessionMeta(path string) (codexHistoryFile, bool) {
	file, err := os.Open(path)
	if err != nil {
		return codexHistoryFile{}, false
	}
	defer file.Close()
	reader := bufio.NewReaderSize(file, historyFileReadBuf)
	line, err := reader.ReadBytes('\n')
	if err != nil && len(line) == 0 {
		return codexHistoryFile{}, false
	}
	var entry codexHistoryLine
	if json.Unmarshal(line, &entry) != nil || entry.Type != "session_meta" {
		return codexHistoryFile{}, false
	}
	sessionRef := firstNonEmpty(entry.Payload.SessionID, entry.Payload.ID, entry.Payload.ThreadID)
	if !safeHistorySessionRef(sessionRef) || strings.TrimSpace(entry.Payload.Cwd) == "" {
		return codexHistoryFile{}, false
	}
	at := parseHistoryTime(firstNonEmpty(entry.Payload.Timestamp, entry.Timestamp))
	info, statErr := os.Stat(path)
	mod := time.Time{}
	if statErr == nil {
		mod = info.ModTime()
	}
	if at.IsZero() {
		at = mod
	}
	return codexHistoryFile{
		path: path, sessionRef: sessionRef, cwd: entry.Payload.Cwd,
		at: at, mod: mod, cutoffOrdinal: entry.Ordinal,
	}, true
}

func codexHistoryFiles(directory string) []codexHistoryFile {
	home := codexHistoryHome()
	if home == "" {
		return nil
	}
	roots := []string{filepath.Join(home, "sessions"), filepath.Join(home, "archived_sessions")}
	files := make([]codexHistoryFile, 0)
	for _, root := range roots {
		_ = filepath.WalkDir(root, func(path string, entry fs.DirEntry, err error) error {
			if err != nil || entry.IsDir() {
				return nil
			}
			name := entry.Name()
			if !strings.HasPrefix(name, "rollout-") || !strings.HasSuffix(name, ".jsonl") {
				return nil
			}
			current, ok := readCodexSessionMeta(path)
			if !ok {
				return nil
			}
			if !sameHistoryDirectory(canonicalHistoryDirectory(current.cwd), directory) {
				return nil
			}
			files = append(files, current)
			return nil
		})
	}
	return files
}

func listCodexHistorySessions(directory string) ([]ExternalSessionSummary, error) {
	files := codexHistoryFiles(directory)
	groups := make(map[string][]codexHistoryFile)
	for _, file := range files {
		groups[file.sessionRef] = append(groups[file.sessionRef], file)
	}
	threadNames := readCodexThreadNames()
	summaries := make([]ExternalSessionSummary, 0, len(groups))
	for sessionRef, group := range groups {
		sortCodexHistoryFiles(group)
		updatedAt := time.Time{}
		for _, file := range group {
			if file.mod.After(updatedAt) {
				updatedAt = file.mod
			}
			if file.at.After(updatedAt) {
				updatedAt = file.at
			}
		}
		title := threadNames[sessionRef]
		if title == "" {
			title = readCodexHistoryTitle(group)
		}
		if title == "" {
			title = "Codex · " + shortSessionRef(sessionRef)
		}
		summaries = append(summaries, ExternalSessionSummary{
			Agent: AgentCodex, SessionRef: sessionRef, Cwd: directory, Title: title, UpdatedAt: updatedAt,
		})
	}
	return summaries, nil
}

// codexSessionIndexEntry 是 Codex 会话索引文件中的一行线程名称记录。
type codexSessionIndexEntry struct {
	ID         string `json:"id"`
	ThreadName string `json:"thread_name"`
}

// readCodexThreadNames 读取会话索引里的线程名称，后出现的记录覆盖旧记录。
func readCodexThreadNames() map[string]string {
	names := make(map[string]string)
	home := codexHistoryHome()
	if home == "" {
		return names
	}
	_ = scanHistoryLines(filepath.Join(home, "session_index.jsonl"), func(line []byte) error {
		var entry codexSessionIndexEntry
		if json.Unmarshal(line, &entry) != nil || strings.TrimSpace(entry.ID) == "" || strings.TrimSpace(entry.ThreadName) == "" {
			return nil
		}
		names[entry.ID] = historyTitle(entry.ThreadName)
		return nil
	})
	return names
}

var errCodexHistoryTitleFound = errors.New("codex history title found")

func readCodexHistoryTitle(files []codexHistoryFile) string {
	caps := codexActiveFileCaps(files)
	for index, file := range files {
		path := file.path
		capOrdinal := 0
		if index < len(caps) {
			capOrdinal = caps[index]
		}
		title := ""
		err := scanHistoryLines(path, func(line []byte) error {
			var entry codexHistoryLine
			if json.Unmarshal(line, &entry) != nil {
				return nil
			}
			if capOrdinal > 0 && entry.Ordinal >= capOrdinal {
				return nil
			}
			if entry.Type == "response_item" && entry.Payload.Type == "message" && entry.Payload.Role == "assistant" {
				if title != "" {
					return errCodexHistoryTitleFound
				}
			} else if entry.Type == "response_item" && entry.Payload.Type == "message" && entry.Payload.Role == "user" {
				text := codexHistoryContentText(entry.Payload.Content)
				if title == "" && !isCodexSkillExpansionMessage(text) && !isCodexInjectedContextMessage(entry.Payload, text) {
					title = historyTitle(text)
				}
			} else if entry.Type == "event_msg" && entry.Payload.Type == "item_completed" {
				if entry.Payload.Item != nil && strings.EqualFold(entry.Payload.Item.Type, "UserMessage") {
					if display, ok := codexSkillUserMessage(entry.Payload.Item.Content); ok {
						title = historyTitle(display)
						return errCodexHistoryTitleFound
					}
					text := codexHistoryContentText(entry.Payload.Item.Content)
					if title == "" && !isCodexSkillExpansionMessage(text) && !isCodexInjectedContextMessage(entry.Payload, text) {
						title = historyTitle(text)
					}
				}
			} else if entry.Type == "event_msg" && entry.Payload.Type == "user_message" {
				if title == "" && !isCodexSkillExpansionMessage(entry.Payload.Message) && !isCodexInjectedContextMessage(entry.Payload, entry.Payload.Message) {
					title = historyTitle(entry.Payload.Message)
				}
			}
			return nil
		})
		if err != nil && !errors.Is(err, errCodexHistoryTitleFound) {
			continue
		}
		if title != "" {
			return title
		}
	}
	return ""
}

func findCodexHistorySource(directory, sessionRef string) (historySource, error) {
	files := codexHistoryFiles(directory)
	matching := make([]codexHistoryFile, 0)
	for _, file := range files {
		if file.sessionRef == sessionRef {
			matching = append(matching, file)
		}
	}
	if len(matching) == 0 {
		return historySource{}, errors.New("会话记录不存在")
	}
	sortCodexHistoryFiles(matching)
	paths := make([]string, 0, len(matching))
	for _, file := range matching {
		paths = append(paths, file.path)
	}
	return historySource{
		agent: AgentCodex, sessionRef: sessionRef, files: paths,
		caps: codexActiveFileCaps(matching), signature: historySignature(paths),
	}, nil
}

func sortCodexHistoryFiles(files []codexHistoryFile) {
	sort.SliceStable(files, func(i, j int) bool {
		if files[i].at.Equal(files[j].at) {
			return files[i].path < files[j].path
		}
		return files[i].at.Before(files[j].at)
	})
}

// codexActiveFileCaps 根据 Codex thread/revert 生成的分支 rollout 计算每个文件的有效 ordinal 上限。
// 分支 rollout 的首行 session_meta 带有截断点 ordinal，前一个 rollout 中 ordinal 不小于该值的记录属于旧分支。
func codexActiveFileCaps(files []codexHistoryFile) []int {
	caps := make([]int, len(files))
	for index := 1; index < len(files); index++ {
		if files[index].cutoffOrdinal > 0 {
			caps[index-1] = files[index].cutoffOrdinal
		}
	}
	return caps
}

type codexPendingUserItem struct {
	index  int
	text   string
	mapped bool
}

// mapCodexCompletedUserItem 把 rollout 里用户消息的展示 ID 对齐到 Codex ThreadItem ID，
// 并把技能调用还原为 `/技能名 参数` 形式的用户输入。
func mapCodexCompletedUserItem(items *[]HistoryItem, pending *[]codexPendingUserItem, payload codexHistoryPayload) {
	if payload.Type != "item_completed" || payload.Item == nil || payload.Item.ID == "" {
		return
	}
	if !strings.EqualFold(payload.Item.Type, "UserMessage") {
		return
	}
	text := strings.TrimSpace(codexHistoryContentText(payload.Item.Content))
	skillText, isSkill := codexSkillUserMessage(payload.Item.Content)
	matchIndex := -1
	if text != "" {
		for index := range *pending {
			entry := &(*pending)[index]
			if entry.mapped {
				continue
			}
			if entry.text == text {
				matchIndex = index
				break
			}
		}
	}
	if matchIndex < 0 && !isSkill {
		for index := range *pending {
			if !(*pending)[index].mapped {
				matchIndex = index
				break
			}
		}
	}
	if matchIndex < 0 {
		textToAppend := ""
		switch {
		case isSkill:
			textToAppend = skillText
		case text != "" && !isCodexInjectedContextMessage(payload, text) && !isCodexSkillExpansionMessage(text):
			textToAppend = text
		}
		if textToAppend != "" && !historyHasItemID(*items, payload.Item.ID) {
			*items = append(*items, HistoryItem{ID: payload.Item.ID, Kind: "user", Text: textToAppend, codexSkill: isSkill})
		}
		return
	}
	(*pending)[matchIndex].mapped = true
	itemIndex := (*pending)[matchIndex].index
	if itemIndex >= 0 && itemIndex < len(*items) {
		(*items)[itemIndex].ID = payload.Item.ID
		if isSkill {
			(*items)[itemIndex].Text = skillText
			(*items)[itemIndex].codexSkill = true
		}
	}
}

// historyHasItemID 判断历史条目里是否已经存在指定 ID。
func historyHasItemID(items []HistoryItem, id string) bool {
	for _, item := range items {
		if item.ID == id {
			return true
		}
	}
	return false
}

// codexSkillUserMessage 把 Codex UserMessage 内容里的技能部分还原为 `/技能名 参数` 文本。
func codexSkillUserMessage(parts []codexHistoryContent) (string, bool) {
	name := ""
	args := make([]string, 0, len(parts))
	for _, part := range parts {
		switch part.Type {
		case "skill":
			if name == "" {
				name = strings.TrimSpace(part.Name)
			}
		case "text":
			if strings.TrimSpace(part.Text) != "" {
				args = append(args, part.Text)
			}
		}
	}
	if name == "" {
		return "", false
	}
	display := "/" + name
	if text := strings.TrimSpace(strings.Join(args, "\n")); text != "" {
		display += " " + text
	}
	return display, true
}

// parseCodexHistory 把 rollout 解析成聊天条目，并合并同一 thread 的多个文件。
// 同时尽力解析记录中的计划项得到最终计划状态。
func parseCodexHistory(source historySource) ([]HistoryItem, *PlanState, error) {
	items := make([]HistoryItem, 0)
	toolIndex := make(map[string]int)
	seenMessages := make(map[string]bool)
	messageCount := 0
	var plan *PlanState
	for fileIndex, path := range source.files {
		capOrdinal := 0
		if fileIndex < len(source.caps) {
			capOrdinal = source.caps[fileIndex]
		}
		pendingUsers := make([]codexPendingUserItem, 0)
		var turnID string
		err := scanHistoryLines(path, func(line []byte) error {
			var entry codexHistoryLine
			if json.Unmarshal(line, &entry) != nil {
				return nil
			}
			if capOrdinal > 0 && entry.Ordinal >= capOrdinal {
				return nil
			}
			if entry.Type == "event_msg" {
				switch entry.Payload.Type {
				case "task_started":
					turnID = entry.Payload.TurnID
					pendingUsers = nil
				case "task_complete", "turn_aborted":
					turnID = ""
					pendingUsers = nil
				}
			}
			itemStart := len(items)
			defer func() {
				for index := itemStart; index < len(items); index++ {
					items[index].codexTurnID = turnID
				}
				if timestamp := parseHistoryTime(firstNonEmpty(entry.Timestamp, entry.Payload.Timestamp)); !timestamp.IsZero() {
					millis := timestamp.UnixMilli()
					for index := itemStart; index < len(items); index++ {
						if items[index].Timestamp == 0 {
							items[index].Timestamp = millis
						}
					}
				}
			}()
			if entry.Type == "event_msg" {
				mapCodexCompletedUserItem(&items, &pendingUsers, entry.Payload)
				appendCodexCompletedEventItem(&items, seenMessages, entry.Payload, &messageCount)
				if entry.Payload.Type == "item_completed" && entry.Payload.Item != nil && strings.EqualFold(entry.Payload.Item.Type, "Plan") {
					if text := strings.TrimSpace(entry.Payload.Item.Text); text != "" {
						plan = &PlanState{Text: text}
					}
				}
				return nil
			}
			if entry.Type != "response_item" {
				return nil
			}
			payload := entry.Payload
			switch payload.Type {
			case "plan":
				if text := strings.TrimSpace(payload.Text); text != "" {
					plan = &PlanState{Text: text}
				}
				return nil
			case "message":
				if payload.Role != "user" && payload.Role != "assistant" {
					return nil
				}
				text := codexHistoryContentText(payload.Content)
				if strings.TrimSpace(text) == "" || isCodexInjectedContextMessage(payload, text) || isCodexSkillExpansionMessage(text) {
					return nil
				}
				itemID := payload.ID
				if itemID == "" {
					itemID = payload.Role + "-" + strconv.Itoa(messageCount)
				}
				messageCount++
				if seenMessages[itemID] {
					return nil
				}
				seenMessages[itemID] = true
				items = append(items, HistoryItem{ID: itemID, Kind: payload.Role, Text: text})
				if payload.Role == "user" {
					pendingUsers = append(pendingUsers, codexPendingUserItem{
						index: len(items) - 1, text: strings.TrimSpace(text), mapped: false,
					})
				}
			case "reasoning":
				text := codexHistoryContentText(payload.Summary)
				if strings.TrimSpace(text) == "" {
					text = codexHistoryContentText(payload.Content)
				}
				if strings.TrimSpace(text) == "" {
					return nil
				}
				itemID := payload.ID
				if itemID == "" {
					itemID = "reasoning-" + strconv.Itoa(messageCount)
				}
				messageCount++
				if seenMessages[itemID] {
					return nil
				}
				seenMessages[itemID] = true
				items = append(items, HistoryItem{ID: itemID, Kind: "reasoning", Text: text})
			case "function_call", "custom_tool_call":
				appendCodexHistoryTool(&items, toolIndex, payload)
			default:
				if strings.HasSuffix(payload.Type, "_call") {
					appendCodexHistoryTool(&items, toolIndex, payload)
				} else if payload.Type == "function_call_output" || payload.Type == "custom_tool_call_output" {
					completeCodexHistoryTool(items, toolIndex, payload)
				}
			}
			return nil
		})
		if err != nil {
			return nil, nil, err
		}
	}
	finishInterruptedHistoryTools(items)
	return items, plan, nil
}

func appendCodexHistoryTool(items *[]HistoryItem, toolIndex map[string]int, payload codexHistoryPayload) {
	callID := firstNonEmpty(payload.CallID, payload.ID)
	if callID == "" {
		return
	}
	if _, found := toolIndex[callID]; found {
		return
	}
	if payload.Type == "web_search_call" {
		title := strings.TrimSpace(payload.Query)
		if title == "" {
			title = codexWebSearchActionSummary(payload.Action)
		}
		if title == "" {
			title = "Web 搜索"
		}
		*items = append(*items, HistoryItem{ID: callID, Kind: "tool", Name: "web-search", Title: title, Status: "success"})
		toolIndex[callID] = len(*items) - 1
		return
	}
	name := firstNonEmpty(payload.Name, payload.Type)
	rawInput := firstNonEmpty(payload.Arguments, payload.Input)
	*items = append(*items, HistoryItem{
		ID: callID, Kind: "tool", Name: name, Title: codexHistoryToolTitle(name, rawInput), Status: "running",
	})
	toolIndex[callID] = len(*items) - 1
}

// appendCodexCompletedEventItem 把只出现在 event_msg item_completed 的项补进历史记录。
func appendCodexCompletedEventItem(items *[]HistoryItem, seen map[string]bool, payload codexHistoryPayload, counter *int) {
	if payload.Type != "item_completed" || payload.Item == nil {
		return
	}
	item := payload.Item
	id := strings.TrimSpace(item.ID)
	if id == "" {
		id = item.Type + "-" + strconv.Itoa(*counter)
	}
	if seen[id] {
		return
	}
	switch item.Type {
	case "ImageView":
		if strings.TrimSpace(item.Path) == "" {
			return
		}
		seen[id] = true
		*counter++
		*items = append(*items, HistoryItem{
			ID: id, Kind: "tool", Name: "image-view", Title: item.Path, FilePath: item.Path, Status: "success",
		})
	case "ContextCompaction":
		seen[id] = true
		*counter++
		*items = append(*items, HistoryItem{ID: id, Kind: "compaction", Compaction: &CompactionEventData{State: "completed"}})
	}
}

func completeCodexHistoryTool(items []HistoryItem, toolIndex map[string]int, payload codexHistoryPayload) {
	index, found := toolIndex[payload.CallID]
	if !found {
		return
	}
	status, exitCode := codexHistoryExitStatus(payload.Output)
	items[index].Status = status
	items[index].Output = payload.Output
	items[index].ExitCode = exitCode
}

func codexHistoryContentText(parts []codexHistoryContent) string {
	texts := make([]string, 0, len(parts))
	for _, part := range parts {
		if strings.TrimSpace(part.Text) != "" {
			texts = append(texts, part.Text)
		}
	}
	return strings.Join(texts, "\n")
}

// isCodexInjectedContextMessage 判断 Codex 注入的 AGENTS.md 和环境上下文消息。
// 这些内容以 user 角色写入会话记录，但不是用户输入，恢复历史时不应显示。
func isCodexInjectedContextMessage(payload codexHistoryPayload, text string) bool {
	if payload.Metadata != nil {
		for _, kind := range payload.Metadata.ContentItemKinds {
			switch kind {
			case "agents_md.instructions", "environments.environment_context":
				return true
			}
		}
	}
	trimmed := strings.TrimSpace(text)
	return strings.HasPrefix(trimmed, "# AGENTS.md instructions") || strings.HasPrefix(trimmed, "<environment_context>")
}

// isCodexSkillExpansionMessage 判断 Codex 写入记录里的技能展开正文，它不是用户输入。
func isCodexSkillExpansionMessage(text string) bool {
	return strings.HasPrefix(strings.TrimSpace(text), "<skill>")
}

func codexHistoryToolTitle(name, raw string) string {
	if strings.TrimSpace(raw) == "" {
		return name
	}
	var payload map[string]any
	if json.Unmarshal([]byte(raw), &payload) == nil {
		for _, key := range []string{"cmd", "command", "file_path", "path", "query", "description", "prompt"} {
			if value, ok := payload[key].(string); ok && strings.TrimSpace(value) != "" {
				return historyTitle(value)
			}
		}
	}
	return name
}

func codexHistoryExitStatus(output string) (string, *int) {
	for _, marker := range []string{"Exit code: ", "Process exited with code ", "exited with code "} {
		index := strings.Index(output, marker)
		if index < 0 {
			continue
		}
		rest := strings.TrimSpace(output[index+len(marker):])
		digits := make([]byte, 0, 4)
		for _, char := range rest {
			if char < '0' || char > '9' {
				break
			}
			digits = append(digits, byte(char))
		}
		if len(digits) == 0 {
			continue
		}
		code, err := strconv.Atoi(string(digits))
		if err != nil {
			continue
		}
		status := "success"
		if code != 0 {
			status = "error"
		}
		return status, &code
	}
	return "success", nil
}

func firstNonEmpty(values ...string) string {
	for _, value := range values {
		if strings.TrimSpace(value) != "" {
			return strings.TrimSpace(value)
		}
	}
	return ""
}

func parseHistoryTime(value string) time.Time {
	value = strings.TrimSpace(value)
	if value == "" {
		return time.Time{}
	}
	for _, layout := range []string{time.RFC3339Nano, time.RFC3339} {
		if parsed, err := time.Parse(layout, value); err == nil {
			return parsed
		}
	}
	return time.Time{}
}
