package agent

import (
	"encoding/base64"
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"strings"
)

const (
	maxToolImages          = 3
	maxToolImageBytes      = 2 << 20
	maxToolImageTotalBytes = 6 << 20
	toolTextFallbackLimit  = 8000
)

// appendToolImage 按数量和大小上限收集工具图片；超限时只增加省略计数。
func appendToolImage(images *[]ToolImage, omitted *int, totalBytes *int, mediaType, base64Data, url, name string) {
	if len(*images) >= maxToolImages {
		*omitted++
		return
	}
	mediaType = strings.TrimSpace(mediaType)
	if data := stripBase64Whitespace(base64Data); data != "" {
		decoded := base64.StdEncoding.DecodedLen(len(data))
		if decoded <= 0 || decoded > maxToolImageBytes || *totalBytes+decoded > maxToolImageTotalBytes {
			*omitted++
			return
		}
		if mediaType == "" {
			mediaType = "application/octet-stream"
		}
		*totalBytes += decoded
		*images = append(*images, ToolImage{
			MediaType: mediaType,
			DataURL:   "data:" + mediaType + ";base64," + data,
			Name:      name,
		})
		return
	}
	if target := strings.TrimSpace(url); target != "" {
		lower := strings.ToLower(target)
		if !strings.HasPrefix(lower, "http://") && !strings.HasPrefix(lower, "https://") {
			*omitted++
			return
		}
		if *totalBytes+len(target) > maxToolImageTotalBytes {
			*omitted++
			return
		}
		*totalBytes += len(target)
		*images = append(*images, ToolImage{MediaType: mediaType, DataURL: target, Name: name})
		return
	}
	*omitted++
}

func stripBase64Whitespace(value string) string {
	return strings.Map(func(r rune) rune {
		switch r {
		case ' ', '\t', '\r', '\n':
			return -1
		}
		return r
	}, value)
}

// claudeToolResultContent 从 Claude tool_result 内容中提取文本和图片。
func claudeToolResultContent(raw json.RawMessage) (string, []ToolImage, int) {
	if len(raw) == 0 {
		return "", nil, 0
	}
	var text string
	if err := json.Unmarshal(raw, &text); err == nil {
		return text, nil, 0
	}
	var blocks []struct {
		Type   string `json:"type"`
		Text   string `json:"text"`
		Name   string `json:"name"`
		Source *struct {
			Type      string `json:"type"`
			MediaType string `json:"media_type"`
			Data      string `json:"data"`
			URL       string `json:"url"`
		} `json:"source"`
	}
	if err := json.Unmarshal(raw, &blocks); err != nil {
		return string(raw), nil, 0
	}
	texts := make([]string, 0, len(blocks))
	images := make([]ToolImage, 0)
	omitted := 0
	totalBytes := 0
	for _, block := range blocks {
		switch block.Type {
		case "text":
			if block.Text != "" {
				texts = append(texts, block.Text)
			}
		case "image":
			if block.Source == nil {
				omitted++
				continue
			}
			appendToolImage(&images, &omitted, &totalBytes, block.Source.MediaType, block.Source.Data, block.Source.URL, block.Name)
		}
	}
	return strings.Join(texts, "\n"), images, omitted
}

// codexMcpToolResult 从 Codex mcpToolCall.result 中提取文本、结构化内容和图片。
func codexMcpToolResult(raw json.RawMessage) (string, []ToolImage, int) {
	if len(raw) == 0 || strings.TrimSpace(string(raw)) == "null" {
		return "", nil, 0
	}
	var result struct {
		Content           []json.RawMessage `json:"content"`
		StructuredContent json.RawMessage   `json:"structuredContent"`
	}
	if err := json.Unmarshal(raw, &result); err != nil || (len(result.Content) == 0 && len(result.StructuredContent) == 0) {
		return truncateToolText(string(raw)), nil, 0
	}
	texts := make([]string, 0, len(result.Content))
	images := make([]ToolImage, 0)
	omitted := 0
	totalBytes := 0
	for _, item := range result.Content {
		var block struct {
			Type     string `json:"type"`
			Text     string `json:"text"`
			Data     string `json:"data"`
			MimeType string `json:"mimeType"`
			Name     string `json:"name"`
		}
		if json.Unmarshal(item, &block) != nil {
			texts = append(texts, string(item))
			continue
		}
		switch block.Type {
		case "text":
			if block.Text != "" {
				texts = append(texts, block.Text)
			}
		case "image":
			appendToolImage(&images, &omitted, &totalBytes, block.MimeType, block.Data, "", block.Name)
		default:
			texts = append(texts, string(item))
		}
	}
	if len(result.StructuredContent) > 0 && strings.TrimSpace(string(result.StructuredContent)) != "null" {
		texts = append(texts, truncateToolText(string(result.StructuredContent)))
	}
	return strings.Join(texts, "\n"), images, omitted
}

// readToolImageFile 读取本地图片并转为受限的缩略图数据；读取失败时返回空列表。
func readToolImageFile(path string) ([]ToolImage, int) {
	path = strings.TrimSpace(path)
	if path == "" {
		return nil, 0
	}
	info, err := os.Stat(path)
	if err != nil || !info.Mode().IsRegular() || info.Size() <= 0 {
		return nil, 0
	}
	if info.Size() > maxToolImageBytes {
		return nil, 1
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, 0
	}
	mediaType := http.DetectContentType(data)
	if !strings.HasPrefix(mediaType, "image/") {
		return nil, 0
	}
	images := make([]ToolImage, 0, 1)
	omitted := 0
	totalBytes := 0
	appendToolImage(&images, &omitted, &totalBytes, mediaType, base64.StdEncoding.EncodeToString(data), "", filepath.Base(path))
	return images, omitted
}

func truncateToolText(text string) string {
	runes := []rune(text)
	if len(runes) <= toolTextFallbackLimit {
		return text
	}
	return string(runes[:toolTextFallbackLimit]) + "\n…（内容已截断）"
}
