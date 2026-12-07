package main

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"

	"github.com/wailsapp/wails/v2/pkg/runtime"
)

const (
	agentChatBackgroundDir    = "backgrounds"
	agentChatBackgroundPrefix = "agent-chat-background-"
	agentChatBackgroundTemp   = ".agent-chat-background-"
	agentChatBackgroundURL    = "/agent-chat-background/"
)

var storedAgentChatBackgroundName = regexp.MustCompile(`^agent-chat-background-[0-9a-f]{16}\.(png|jpg|jpeg|webp|gif)$`)

var agentChatBackgroundContentTypes = map[string]string{
	".png":  "image/png",
	".jpg":  "image/jpeg",
	".jpeg": "image/jpeg",
	".webp": "image/webp",
	".gif":  "image/gif",
}

// SelectAgentChatBackground 打开图片选择框，复制图片并返回受管理的文件名。
func (app *App) SelectAgentChatBackground() (string, error) {
	path, err := runtime.OpenFileDialog(app.applicationContext(), runtime.OpenDialogOptions{
		Title:   "选择聊天代理背景图片",
		Filters: []runtime.FileFilter{{DisplayName: "图片", Pattern: "*.png;*.jpg;*.jpeg;*.webp;*.gif"}},
	})
	if err != nil {
		return "", err
	}
	if strings.TrimSpace(path) == "" {
		return "", nil
	}
	return app.storeAgentChatBackground(path)
}

// storeAgentChatBackground 识别图片格式，按内容哈希复制到应用数据目录，不限制文件大小。
func (app *App) storeAgentChatBackground(source string) (string, error) {
	info, err := os.Stat(source)
	if err != nil || !info.Mode().IsRegular() {
		return "", fmt.Errorf("背景图片不可用")
	}
	file, err := os.Open(source)
	if err != nil {
		return "", fmt.Errorf("读取背景图片失败: %w", err)
	}
	defer file.Close()

	header := make([]byte, 512)
	read, _ := io.ReadFull(file, header)
	extension, ok := agentChatBackgroundExtension(http.DetectContentType(header[:read]))
	if !ok {
		return "", fmt.Errorf("不是支持的图片格式，请选择 PNG、JPG、WEBP 或 GIF")
	}
	if _, err := file.Seek(0, io.SeekStart); err != nil {
		return "", fmt.Errorf("读取背景图片失败: %w", err)
	}

	directory := filepath.Join(app.dataDirectory, agentChatBackgroundDir)
	if err := os.MkdirAll(directory, 0o700); err != nil {
		return "", fmt.Errorf("创建背景目录失败: %w", err)
	}
	temp, err := os.CreateTemp(directory, agentChatBackgroundTemp+"*")
	if err != nil {
		return "", fmt.Errorf("创建背景文件失败: %w", err)
	}
	tempPath := temp.Name()
	removeTemp := true
	defer func() {
		if removeTemp {
			_ = os.Remove(tempPath)
		}
	}()

	hasher := sha256.New()
	if _, err := io.Copy(io.MultiWriter(temp, hasher), file); err != nil {
		_ = temp.Close()
		return "", fmt.Errorf("复制背景图片失败: %w", err)
	}
	if err := temp.Close(); err != nil {
		return "", fmt.Errorf("保存背景图片失败: %w", err)
	}

	name := agentChatBackgroundPrefix + hex.EncodeToString(hasher.Sum(nil))[:16] + extension
	target := filepath.Join(directory, name)
	if existing, err := os.Stat(target); err == nil {
		if !existing.Mode().IsRegular() {
			return "", fmt.Errorf("背景文件目标不可用")
		}
		return name, nil
	}
	if err := os.Rename(tempPath, target); err != nil {
		return "", fmt.Errorf("保存背景图片失败: %w", err)
	}
	removeTemp = false
	return name, nil
}

func agentChatBackgroundExtension(contentType string) (string, bool) {
	switch contentType {
	case "image/png":
		return ".png", true
	case "image/jpeg":
		return ".jpg", true
	case "image/webp":
		return ".webp", true
	case "image/gif":
		return ".gif", true
	default:
		return "", false
	}
}

// cleanupAgentChatBackgrounds 删除没有被当前设置引用的背景文件和上次中断留下的临时文件。
func cleanupAgentChatBackgrounds(dataDirectory, keep string) {
	directory := filepath.Join(dataDirectory, agentChatBackgroundDir)
	entries, err := os.ReadDir(directory)
	if err != nil {
		return
	}
	for _, entry := range entries {
		if entry.IsDir() {
			continue
		}
		name := entry.Name()
		if name == keep {
			continue
		}
		if storedAgentChatBackgroundName.MatchString(name) || strings.HasPrefix(name, agentChatBackgroundTemp) {
			_ = os.Remove(filepath.Join(directory, name))
		}
	}
}

// newAgentChatBackgroundHandler 从应用数据目录流式提供背景图片。
func newAgentChatBackgroundHandler(dataDirectory string) http.Handler {
	directory := filepath.Join(dataDirectory, agentChatBackgroundDir)
	return http.HandlerFunc(func(response http.ResponseWriter, request *http.Request) {
		if !strings.HasPrefix(request.URL.Path, agentChatBackgroundURL) {
			http.NotFound(response, request)
			return
		}
		if request.Method != http.MethodGet && request.Method != http.MethodHead {
			response.WriteHeader(http.StatusMethodNotAllowed)
			return
		}
		name := strings.TrimPrefix(request.URL.Path, agentChatBackgroundURL)
		if !storedAgentChatBackgroundName.MatchString(name) {
			http.NotFound(response, request)
			return
		}
		file, err := os.Open(filepath.Join(directory, name))
		if err != nil {
			http.NotFound(response, request)
			return
		}
		defer file.Close()
		info, err := file.Stat()
		if err != nil || !info.Mode().IsRegular() {
			http.NotFound(response, request)
			return
		}
		if contentType, found := agentChatBackgroundContentTypes[strings.ToLower(filepath.Ext(name))]; found {
			response.Header().Set("Content-Type", contentType)
		}
		response.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
		http.ServeContent(response, request, name, info.ModTime(), file)
	})
}
