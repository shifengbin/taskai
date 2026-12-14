package desktopapi

import (
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
)

const (
	agentChatBackgroundDir    = "backgrounds"
	agentChatBackgroundPrefix = "agent-chat-background-"
	agentChatBackgroundTemp   = ".agent-chat-background-"
	agentChatBackgroundURL    = "/agent-chat-background/"
)

var storedAgentChatBackgroundName = regexp.MustCompile(`^agent-chat-background-[0-9a-f]{16}\.(png|jpg|jpeg|webp|gif|mp4|webm)$`)

var agentChatBackgroundContentTypes = map[string]string{
	".png":  "image/png",
	".jpg":  "image/jpeg",
	".jpeg": "image/jpeg",
	".webp": "image/webp",
	".gif":  "image/gif",
	".mp4":  "video/mp4",
	".webm": "video/webm",
}

// SelectAgentChatBackground 打开背景选择框，复制图片或视频并返回受管理的文件名。
func (app *App) SelectAgentChatBackground() (string, error) {
	path, err := app.selectBackgroundFile(app.applicationContext())
	if err != nil {
		return "", err
	}
	if strings.TrimSpace(path) == "" {
		return "", nil
	}
	return app.storeAgentChatBackground(path)
}

// StoreAgentChatBackground 接收界面已经选好的文件路径，按内容哈希复制并返回受管理的文件名。
func (app *App) StoreAgentChatBackground(source string) (string, error) {
	return app.storeAgentChatBackground(source)
}

// storeAgentChatBackground 识别图片或视频格式，按内容哈希复制到应用数据目录，不限制文件大小。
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
		return "", fmt.Errorf("不是支持的背景格式，请选择 PNG、JPG、WEBP、GIF、MP4 或 WEBM")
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
	case "video/mp4":
		return ".mp4", true
	case "video/webm":
		return ".webm", true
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

// startAgentChatBackgroundServer 启动本机 HTTP 媒体服务。
// WebKitGTK 的媒体播放器不支持 wails:// 自定义 scheme，视频必须通过 HTTP 加载。
func (app *App) startAgentChatBackgroundServer() (string, error) {
	app.backgroundServerMu.Lock()
	defer app.backgroundServerMu.Unlock()
	if app.backgroundBaseURL != "" {
		return app.backgroundBaseURL, nil
	}
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return "", fmt.Errorf("启动聊天背景服务失败: %w", err)
	}
	server := &http.Server{Handler: newAgentChatBackgroundHandler(app.dataDirectory)}
	app.backgroundServer = server
	app.backgroundBaseURL = "http://" + listener.Addr().String()
	go func() {
		if err := server.Serve(listener); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Printf("聊天背景服务退出: %v", err)
		}
	}()
	return app.backgroundBaseURL, nil
}

// GetAgentChatBackgroundBaseURL 返回本机背景媒体服务地址。
func (app *App) GetAgentChatBackgroundBaseURL() (string, error) {
	return app.startAgentChatBackgroundServer()
}

// NewAgentChatBackgroundHandler 从应用数据目录流式提供背景图片或视频。
func NewAgentChatBackgroundHandler(dataDirectory string) http.Handler {
	return newAgentChatBackgroundHandler(dataDirectory)
}

// newAgentChatBackgroundHandler 从应用数据目录流式提供背景图片或视频。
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
		response.Header().Set("Access-Control-Allow-Origin", "*")
		response.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
		http.ServeContent(response, request, name, info.ModTime(), file)
	})
}
