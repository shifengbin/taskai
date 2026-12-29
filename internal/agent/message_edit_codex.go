package agent

import (
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"
)

type codexTurnItem struct {
	ID       string `json:"id"`
	Type     string `json:"type"`
	ClientID string `json:"clientId,omitempty"`
}

type codexTurnSummary struct {
	ID    string          `json:"id"`
	Items []codexTurnItem `json:"items"`
}

type codexTurnsListResponse struct {
	Data       []codexTurnSummary `json:"data"`
	NextCursor string             `json:"nextCursor"`
}

type codexTruncateTarget struct {
	TurnID            string
	BoundaryMessageID string
	Adjusted          bool
}

const codexTurnStopTimeout = 5 * time.Second

func (session *Session) codexTurns() ([]codexTurnSummary, error) {
	session.mu.Lock()
	threadID := session.sessionRef
	session.mu.Unlock()
	if strings.TrimSpace(threadID) == "" {
		return nil, errors.New("Codex 线程尚未就绪")
	}
	turns := make([]codexTurnSummary, 0)
	cursor := ""
	for page := 0; page < 100; page++ {
		params := map[string]any{
			"threadId":      threadID,
			"sortDirection": "asc",
			"itemsView":     "full",
			"limit":         100,
		}
		if cursor != "" {
			params["cursor"] = cursor
		}
		result, err := session.rpcRequest("thread/turns/list", params, handshakeTimeout)
		if err != nil {
			return nil, fmt.Errorf("读取 Codex 回合列表失败: %w", err)
		}
		var response codexTurnsListResponse
		if err := json.Unmarshal(result, &response); err != nil {
			return nil, fmt.Errorf("解析 Codex 回合列表失败: %w", err)
		}
		turns = append(turns, response.Data...)
		if response.NextCursor == "" || response.NextCursor == cursor {
			break
		}
		cursor = response.NextCursor
	}
	return turns, nil
}

func firstCodexUserMessageID(turn codexTurnSummary) string {
	for _, item := range turn.Items {
		if item.Type == "userMessage" && strings.TrimSpace(item.ID) != "" {
			return item.ID
		}
	}
	return ""
}

// resolveCodexTruncateTarget 根据前端消息标识定位 Codex 回合和完整回合边界。
func (session *Session) resolveCodexTruncateTarget(messageID string) (codexTruncateTarget, error) {
	messageID = strings.TrimSpace(messageID)
	if messageID == "" {
		return codexTruncateTarget{}, errors.New("消息 ID 不能为空")
	}
	locator, midTurn := session.messageLocator(messageID)
	turns, turnsErr := session.codexTurns()
	if turnsErr == nil {
		for _, turn := range turns {
			for _, item := range turn.Items {
				if item.Type != "userMessage" {
					continue
				}
				if item.ID != messageID && item.ClientID != messageID {
					continue
				}
				boundary := firstCodexUserMessageID(turn)
				if boundary == "" {
					boundary = item.ID
				}
				return codexTruncateTarget{
					TurnID:            turn.ID,
					BoundaryMessageID: boundary,
					Adjusted:          boundary != item.ID,
				}, nil
			}
		}
		for _, turn := range turns {
			if turn.ID == messageID {
				return codexTruncateTarget{
					TurnID:            turn.ID,
					BoundaryMessageID: firstCodexUserMessageID(turn),
				}, nil
			}
		}
	}
	if locator != "" {
		boundary := ""
		if turnsErr == nil {
			for _, turn := range turns {
				if turn.ID == locator {
					boundary = firstCodexUserMessageID(turn)
					break
				}
			}
		}
		return codexTruncateTarget{
			TurnID:            locator,
			BoundaryMessageID: boundary,
			Adjusted:          midTurn,
		}, nil
	}
	if turnsErr != nil {
		return codexTruncateTarget{}, turnsErr
	}
	return codexTruncateTarget{}, errors.New("目标消息不存在或已被删除")
}

func codexTruncateDeleteCount(directory, sessionRef, boundaryMessageID string) int {
	if strings.TrimSpace(boundaryMessageID) == "" {
		return 0
	}
	source, err := findCodexHistorySource(directory, sessionRef)
	if err != nil {
		return 0
	}
	items, _, _, err := cachedHistoryItems(source)
	if err != nil {
		return 0
	}
	for index, item := range items {
		if item.Kind == "user" && item.ID == boundaryMessageID {
			return len(items) - index
		}
	}
	return 0
}

func (session *Session) planCodexTruncate(messageID string) (TruncatePlan, error) {
	target, err := session.resolveCodexTruncateTarget(messageID)
	if err != nil {
		return TruncatePlan{}, err
	}
	session.mu.Lock()
	directory := session.Directory
	sessionRef := session.sessionRef
	session.mu.Unlock()
	return TruncatePlan{
		DeleteCount:             codexTruncateDeleteCount(directory, sessionRef, target.BoundaryMessageID),
		AdjustedForTurnBoundary: target.Adjusted,
		DeleteFromMessageID:     target.BoundaryMessageID,
	}, nil
}

func (session *Session) waitCodexStopped(timeout time.Duration) error {
	deadline := time.Now().Add(timeout)
	for {
		session.mu.Lock()
		stopped := !session.working || session.state == StateIdle || session.state == StateExited
		session.mu.Unlock()
		if stopped {
			return nil
		}
		if time.Now().After(deadline) {
			return errors.New("等待 Codex 回合停止超时")
		}
		time.Sleep(20 * time.Millisecond)
	}
}

func (session *Session) truncateCodex(messageID string) (HistoryPage, error) {
	session.mu.Lock()
	working := session.working
	currentTurnID := session.currentTurnID
	directory := session.Directory
	threadID := session.sessionRef
	session.mu.Unlock()
	if working {
		if strings.TrimSpace(currentTurnID) == "" {
			return HistoryPage{}, errors.New("当前没有可中断的 Codex 回合")
		}
		if err := session.sendCodexInterrupt(currentTurnID); err != nil {
			return HistoryPage{}, err
		}
		if err := session.waitCodexStopped(codexTurnStopTimeout); err != nil {
			return HistoryPage{}, err
		}
	}
	target, err := session.resolveCodexTruncateTarget(messageID)
	if err != nil {
		return HistoryPage{}, err
	}
	if strings.TrimSpace(threadID) == "" {
		return HistoryPage{}, errors.New("Codex 线程尚未就绪")
	}
	if _, err := session.rpcRequest("thread/revert", map[string]any{
		"threadId":     threadID,
		"beforeTurnId": target.TurnID,
	}, handshakeTimeout); err != nil {
		return HistoryPage{}, fmt.Errorf("截断 Codex 会话历史失败: %w", err)
	}
	session.mu.Lock()
	session.currentTurnID = ""
	session.pendingApprovals = make(map[string]pendingApproval)
	session.pendingSteers = 0
	session.pendingSteerUUIDs = make(map[string]bool)
	if session.messageLocators != nil {
		session.messageLocators = make(map[string]messageLocator)
	}
	session.mu.Unlock()
	session.clearReplayContent()
	ReleaseAgentHistory(AgentCodex, threadID)
	return ReadExternalHistory(directory, AgentCodex, threadID, "")
}
