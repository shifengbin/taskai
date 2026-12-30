package agent

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	historyPageSize    = 100
	historyCacheLimit  = 8
	historyTitleRunes  = 200
	historyFileReadBuf = 64 * 1024
)

// ExternalSessionSummary 是 Claude/Codex 原生会话记录在历史列表里的一条摘要。
type ExternalSessionSummary struct {
	Agent      string    `json:"agent"`
	SessionRef string    `json:"sessionRef"`
	Cwd        string    `json:"cwd"`
	Title      string    `json:"title"`
	UpdatedAt  time.Time `json:"updatedAt"`
}

// HistoryItem 是历史记录解析后交给聊天窗口的条目，字段与前端 AgentChatItem 对齐。
type HistoryItem struct {
	codexTurnID string
	codexSkill  bool

	ID         string `json:"id"`
	Kind       string `json:"kind"`
	Text       string `json:"text,omitempty"`
	Name       string `json:"name,omitempty"`
	Title      string `json:"title,omitempty"`
	Status     string `json:"status,omitempty"`
	Input      any    `json:"input,omitempty"`
	Output     string `json:"output,omitempty"`
	Error      string `json:"error,omitempty"`
	ExitCode   *int   `json:"exitCode,omitempty"`
	DurationMS *int64 `json:"durationMs,omitempty"`
	FilePath   string `json:"filePath,omitempty"`
	Additions  *int   `json:"additions,omitempty"`
	Deletions  *int   `json:"deletions,omitempty"`
	Diff       string `json:"diff,omitempty"`
	// Timestamp 是该条目在原生日志中的时间戳，单位为 Unix 毫秒；缺失时为 0。
	Timestamp int64 `json:"timestamp,omitempty"`
	// Compaction 是历史记录中的上下文压缩条目信息。
	Compaction *CompactionEventData `json:"compaction,omitempty"`
}

// HistoryPage 是历史记录的一页；NextCursor 指向更早一页的结束位置。
// Plan 只在最新一页（首次加载）返回，用于恢复计划面板。
type HistoryPage struct {
	Items      []HistoryItem `json:"items"`
	NextCursor string        `json:"nextCursor"`
	HasMore    bool          `json:"hasMore"`
	Plan       *PlanState    `json:"plan,omitempty"`
}

// AttachmentPathCheck 是粘贴路径检查的结果。
type AttachmentPathCheck struct {
	Path string `json:"path"`
	Kind string `json:"kind"` // file / dir / missing
	Size int64  `json:"size"`
}

// historySource 描述一个已定位的会话记录及其文件签名。
type historySource struct {
	agent      string
	sessionRef string
	files      []string
	// caps 与 files 对齐：大于 0 时表示只保留 top-level ordinal 小于该值的记录。
	caps      []int
	signature string
}

type historyCacheEntry struct {
	signature string
	items     []HistoryItem
	turns     []*rawTimelineTurn
	plan      *PlanState
}

var historyCacheState = struct {
	sync.Mutex
	entries map[string]historyCacheEntry
	order   []string
}{entries: make(map[string]historyCacheEntry)}

// ListExternalSessions 列出与任务操作目录一致的原生 Claude/Codex 会话。
func ListExternalSessions(directory string) ([]ExternalSessionSummary, error) {
	directory = canonicalHistoryDirectory(directory)
	if directory == "" {
		return nil, errors.New("任务操作目录不能为空")
	}
	claudeSessions, claudeErr := listClaudeHistorySessions(directory)
	codexSessions, codexErr := listCodexHistorySessions(directory)
	sessions := make([]ExternalSessionSummary, 0, len(claudeSessions)+len(codexSessions))
	sessions = append(sessions, claudeSessions...)
	sessions = append(sessions, codexSessions...)
	sort.SliceStable(sessions, func(i, j int) bool {
		return sessions[i].UpdatedAt.After(sessions[j].UpdatedAt)
	})
	if claudeErr != nil && codexErr != nil {
		return sessions, errors.Join(claudeErr, codexErr)
	}
	return sessions, nil
}

// ReadExternalHistory 读取一个会话的完整历史并按页返回。
func ReadExternalHistory(directory, agentKind, sessionRef, cursor string) (HistoryPage, error) {
	directory = canonicalHistoryDirectory(directory)
	if directory == "" {
		return HistoryPage{}, errors.New("任务操作目录不能为空")
	}
	agentKind = strings.ToLower(strings.TrimSpace(agentKind))
	if agentKind != AgentClaude && agentKind != AgentCodex {
		return HistoryPage{}, fmt.Errorf("不支持的代理类型: %q", agentKind)
	}
	sessionRef = strings.TrimSpace(sessionRef)
	if !safeHistorySessionRef(sessionRef) {
		return HistoryPage{}, errors.New("会话 ID 无效")
	}
	var source historySource
	var err error
	if agentKind == AgentClaude {
		source, err = findClaudeHistorySource(directory, sessionRef)
	} else {
		source, err = findCodexHistorySource(directory, sessionRef)
	}
	if err != nil {
		return HistoryPage{}, err
	}
	items, _, plan, err := cachedHistoryItems(source)
	if err != nil {
		return HistoryPage{}, err
	}
	page, err := historyPage(items, cursor)
	if err != nil {
		return HistoryPage{}, err
	}
	if strings.TrimSpace(cursor) == "" && plan != nil {
		page.Plan = plan
	}
	return page, nil
}

// CheckAttachmentPaths 检查粘贴的路径是普通文件、文件夹还是不存在。
func CheckAttachmentPaths(paths []string) []AttachmentPathCheck {
	checks := make([]AttachmentPathCheck, 0, len(paths))
	for _, path := range paths {
		check := AttachmentPathCheck{Path: path, Kind: "missing"}
		info, err := os.Stat(path)
		if err == nil {
			switch {
			case info.Mode().IsRegular():
				check.Kind = "file"
				check.Size = info.Size()
			case info.IsDir():
				check.Kind = "dir"
			}
		}
		checks = append(checks, check)
	}
	return checks
}

// ReleaseAgentHistory 释放一个会话的解析缓存。
func ReleaseAgentHistory(agentKind, sessionRef string) {
	key := agentKind + "\x00" + sessionRef
	historyCacheState.Lock()
	delete(historyCacheState.entries, key)
	for index, current := range historyCacheState.order {
		if current == key {
			historyCacheState.order = append(historyCacheState.order[:index], historyCacheState.order[index+1:]...)
			break
		}
	}
	historyCacheState.Unlock()
}

var historyParseFlight flightGroup

func cachedHistoryItems(source historySource) ([]HistoryItem, []*rawTimelineTurn, *PlanState, error) {
	key := source.agent + "\x00" + source.sessionRef
	historyCacheState.Lock()
	if entry, found := historyCacheState.entries[key]; found && entry.signature == source.signature {
		items := entry.items
		turns := entry.turns
		plan := entry.plan
		historyCacheState.Unlock()
		return items, turns, plan, nil
	}
	historyCacheState.Unlock()

	value, err := historyParseFlight.Do(key+"\x00"+source.signature, func() (any, error) {
		historyCacheState.Lock()
		if entry, found := historyCacheState.entries[key]; found && entry.signature == source.signature {
			historyCacheState.Unlock()
			return entry, nil
		}
		historyCacheState.Unlock()

		var items []HistoryItem
		var plan *PlanState
		var parseErr error
		if source.agent == AgentClaude {
			items, plan, parseErr = parseClaudeHistory(source.files[0])
		} else {
			items, plan, parseErr = parseCodexHistory(source)
		}
		if parseErr != nil {
			return nil, parseErr
		}
		turns := buildRawTurnFromHistoryItems(items)
		entry := historyCacheEntry{signature: source.signature, items: items, turns: turns, plan: plan}

		historyCacheState.Lock()
		if _, found := historyCacheState.entries[key]; !found {
			if len(historyCacheState.order) >= historyCacheLimit {
				oldest := historyCacheState.order[0]
				historyCacheState.order = historyCacheState.order[1:]
				delete(historyCacheState.entries, oldest)
			}
			historyCacheState.order = append(historyCacheState.order, key)
		}
		historyCacheState.entries[key] = entry
		historyCacheState.Unlock()
		return entry, nil
	})
	if err != nil {
		return nil, nil, nil, err
	}
	entry := value.(historyCacheEntry)
	return entry.items, entry.turns, entry.plan, nil
}

func historyPage(items []HistoryItem, cursor string) (HistoryPage, error) {
	total := len(items)
	end := total
	if strings.TrimSpace(cursor) != "" {
		value, err := strconv.Atoi(strings.TrimSpace(cursor))
		if err != nil || value < 0 || value > total {
			return HistoryPage{}, errors.New("历史游标无效")
		}
		end = value
	}
	start := end - historyPageSize
	if start < 0 {
		start = 0
	}
	pageItems := make([]HistoryItem, end-start)
	copy(pageItems, items[start:end])
	page := HistoryPage{Items: pageItems}
	if start > 0 {
		page.NextCursor = strconv.Itoa(start)
		page.HasMore = true
	}
	return page, nil
}

func canonicalHistoryDirectory(path string) string {
	path = strings.TrimSpace(path)
	if path == "" {
		return ""
	}
	if resolved, err := filepath.EvalSymlinks(path); err == nil {
		path = resolved
	}
	if absolute, err := filepath.Abs(path); err == nil {
		path = absolute
	}
	return filepath.Clean(path)
}

func sameHistoryDirectory(left, right string) bool {
	if runtime.GOOS == "windows" {
		return strings.EqualFold(left, right)
	}
	return left == right
}

func safeHistorySessionRef(value string) bool {
	if value == "" || len(value) > 128 {
		return false
	}
	for _, char := range value {
		if char >= 'a' && char <= 'z' || char >= 'A' && char <= 'Z' || char >= '0' && char <= '9' || char == '-' || char == '_' || char == '.' {
			continue
		}
		return false
	}
	return true
}

func historyTitle(value string) string {
	value = strings.TrimSpace(strings.ReplaceAll(value, "\n", " "))
	if value == "" {
		return ""
	}
	runes := []rune(value)
	if len(runes) > historyTitleRunes {
		return string(runes[:historyTitleRunes]) + "…"
	}
	return value
}

func historySignature(files []string) string {
	parts := make([]string, 0, len(files))
	for _, path := range files {
		info, err := os.Stat(path)
		if err != nil {
			parts = append(parts, path+"::missing")
			continue
		}
		parts = append(parts, fmt.Sprintf("%s:%d:%d", path, info.Size(), info.ModTime().UnixNano()))
	}
	return strings.Join(parts, "|")
}
