package desktopapi

import (
	"errors"
	"fmt"
	"io"
	"mime"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"

	"taskai/internal/remote"
)

const (
	// AgentTaskFilesURLPrefix 是桌面端任务文件资源路由前缀。
	AgentTaskFilesURLPrefix = "/agent-task-files/"
	// RemoteAgentFilesPathPrefix 是远程端任务文件读取路由前缀。
	RemoteAgentFilesPathPrefix = "/api/v1/agent-files/"
	maxAgentImageSize          = 5 << 20
	maxAgentHTMLSize           = 2 << 20
)

// AgentFileLink 是代理消息中本地文件链接解析后的结果。
type AgentFileLink struct {
	Kind string `json:"kind"` // image | html | file
	Name string `json:"name"`
	Path string `json:"path"`
	URL  string `json:"url"`
	Size int64  `json:"size"`
}

// AgentFileError 携带 HTTP 状态码与错误码，供本地和远程接口统一返回。
type AgentFileError struct {
	Status  int
	Code    string
	Message string
}

func (err *AgentFileError) Error() string { return err.Message }

type agentFileResolution struct {
	link         AgentFileLink
	absolutePath string
}

// resolveAgentFileLink 解析并校验 Markdown 中的本地文件链接。
func (app *App) resolveAgentFileLink(taskID, rawTarget, urlPrefix string) (AgentFileLink, error) {
	resolved, err := app.resolveAgentFileTarget(taskID, rawTarget, true)
	if err != nil {
		return AgentFileLink{}, err
	}
	link := resolved.link
	link.URL = urlPrefix + url.PathEscape(taskID) + "/" + encodeAgentFileRelativePath(link.Path)
	return link, nil
}

// resolveAgentTaskRelativePath 校验任务工作目录内的相对路径并返回文件信息。
func (app *App) resolveAgentTaskRelativePath(taskID, relativePath string) (agentFileResolution, error) {
	directory, err := app.agentFileWorkspaceDirectory(taskID)
	if err != nil {
		return agentFileResolution{}, err
	}
	return resolveInsideAgentWorkspace(directory, relativePath, true)
}

// resolveAgentFileTarget 把绝对路径、file:// 或相对路径解析为工作目录内普通文件。
func (app *App) resolveAgentFileTarget(taskID, rawTarget string, enforceSizeLimit bool) (agentFileResolution, error) {
	directory, err := app.agentFileWorkspaceDirectory(taskID)
	if err != nil {
		return agentFileResolution{}, err
	}
	target, err := parseLocalFileTarget(rawTarget, directory)
	if err != nil {
		return agentFileResolution{}, err
	}
	return resolveInsideAgentWorkspace(directory, target, enforceSizeLimit)
}

// agentFileWorkspaceDirectory 返回与代理进程一致的任务工作目录。
func (app *App) agentFileWorkspaceDirectory(taskID string) (string, error) {
	if strings.TrimSpace(taskID) == "" {
		return "", &AgentFileError{Status: http.StatusBadRequest, Code: "invalid_task", Message: "任务 ID 不能为空"}
	}
	_, directory, _, err := app.taskOperationContext(taskID)
	if err != nil {
		if strings.Contains(err.Error(), "任务不存在") {
			return "", &AgentFileError{Status: http.StatusNotFound, Code: "task_not_found", Message: "任务不存在"}
		}
		return "", &AgentFileError{Status: http.StatusBadRequest, Code: "task_unavailable", Message: err.Error()}
	}
	if strings.TrimSpace(directory) == "" {
		return "", &AgentFileError{Status: http.StatusBadRequest, Code: "task_unavailable", Message: "任务缺少工作目录"}
	}
	return directory, nil
}

// parseLocalFileTarget 识别 <> 包装、file://、绝对路径与相对工作目录的路径。
func parseLocalFileTarget(rawTarget, directory string) (string, error) {
	target := strings.TrimSpace(rawTarget)
	if strings.HasPrefix(target, "<") && strings.HasSuffix(target, ">") && len(target) >= 2 {
		target = strings.TrimSpace(target[1 : len(target)-1])
	}
	if target == "" {
		return "", &AgentFileError{Status: http.StatusBadRequest, Code: "invalid_path", Message: "文件路径不能为空"}
	}
	if strings.HasPrefix(strings.ToLower(target), "file:") {
		parsed, err := url.Parse(target)
		if err != nil {
			return "", &AgentFileError{Status: http.StatusBadRequest, Code: "invalid_path", Message: "文件地址格式不正确"}
		}
		if parsed.Host != "" && !strings.EqualFold(parsed.Host, "localhost") {
			return "", &AgentFileError{Status: http.StatusBadRequest, Code: "invalid_path", Message: "仅支持本机文件路径"}
		}
		pathValue := parsed.Path
		if pathValue == "" {
			pathValue = parsed.Opaque
		}
		if pathValue == "" {
			return "", &AgentFileError{Status: http.StatusBadRequest, Code: "invalid_path", Message: "文件地址格式不正确"}
		}
		if strings.Contains(pathValue, "%") {
			if decoded, decodeErr := url.PathUnescape(pathValue); decodeErr == nil {
				pathValue = decoded
			}
		}
		pathValue = filepath.FromSlash(pathValue)
		if isWindowsDriveSlashPath(pathValue) {
			pathValue = pathValue[1:]
		}
		return pathValue, nil
	}
	if strings.Contains(target, "%") {
		if decoded, err := url.PathUnescape(target); err == nil {
			target = decoded
		}
	}
	if filepath.IsAbs(target) || isWindowsAbsPath(target) {
		return filepath.FromSlash(target), nil
	}
	return filepath.Join(directory, filepath.FromSlash(target)), nil
}

func isWindowsDriveSlashPath(pathValue string) bool {
	return len(pathValue) >= 3 && pathValue[0] == '/' && isASCIILetter(pathValue[1]) && pathValue[2] == ':'
}

func isWindowsAbsPath(pathValue string) bool {
	if len(pathValue) >= 3 && isASCIILetter(pathValue[0]) && pathValue[1] == ':' {
		return pathValue[2] == '\\' || pathValue[2] == '/'
	}
	return strings.HasPrefix(pathValue, `\\`)
}

func isASCIILetter(value byte) bool {
	return (value >= 'a' && value <= 'z') || (value >= 'A' && value <= 'Z')
}

// resolveInsideAgentWorkspace 解析符号链接并校验目标仍在工作目录内且为普通文件。
func resolveInsideAgentWorkspace(directory, target string, enforceSizeLimit bool) (agentFileResolution, error) {
	rootAbs, err := filepath.Abs(directory)
	if err != nil {
		return agentFileResolution{}, &AgentFileError{Status: http.StatusBadRequest, Code: "task_unavailable", Message: "任务工作目录不可用"}
	}
	rootCanonical, err := filepath.EvalSymlinks(rootAbs)
	if err != nil {
		return agentFileResolution{}, &AgentFileError{Status: http.StatusBadRequest, Code: "task_unavailable", Message: "任务工作目录不可用"}
	}
	rootInfo, err := os.Stat(rootCanonical)
	if err != nil || !rootInfo.IsDir() {
		return agentFileResolution{}, &AgentFileError{Status: http.StatusBadRequest, Code: "task_unavailable", Message: "任务工作目录不可用"}
	}
	candidate := target
	if !filepath.IsAbs(candidate) {
		candidate = filepath.Join(rootAbs, candidate)
	}
	candidate = filepath.Clean(candidate)
	candidateAbs, err := filepath.Abs(candidate)
	if err != nil {
		return agentFileResolution{}, &AgentFileError{Status: http.StatusBadRequest, Code: "invalid_path", Message: "文件路径不正确"}
	}
	// 先校验未解析的规范路径，避免目录外路径进入后续 stat。
	if !pathWithinDirectory(rootAbs, candidateAbs) {
		return agentFileResolution{}, &AgentFileError{Status: http.StatusBadRequest, Code: "invalid_path", Message: "文件路径超出任务工作目录"}
	}
	canonical, err := filepath.EvalSymlinks(candidateAbs)
	if err != nil {
		if os.IsNotExist(err) {
			return agentFileResolution{}, &AgentFileError{Status: http.StatusNotFound, Code: "file_not_found", Message: "文件不存在"}
		}
		return agentFileResolution{}, &AgentFileError{Status: http.StatusBadRequest, Code: "file_unavailable", Message: "无法读取文件"}
	}
	if !pathWithinDirectory(rootCanonical, canonical) {
		return agentFileResolution{}, &AgentFileError{Status: http.StatusBadRequest, Code: "invalid_path", Message: "文件路径超出任务工作目录"}
	}
	info, err := os.Stat(canonical)
	if err != nil {
		if os.IsNotExist(err) {
			return agentFileResolution{}, &AgentFileError{Status: http.StatusNotFound, Code: "file_not_found", Message: "文件不存在"}
		}
		return agentFileResolution{}, &AgentFileError{Status: http.StatusBadRequest, Code: "file_unavailable", Message: "无法读取文件"}
	}
	if !info.Mode().IsRegular() {
		return agentFileResolution{}, &AgentFileError{Status: http.StatusBadRequest, Code: "not_file", Message: "只能读取普通文件"}
	}
	kind := classifyAgentFile(canonical)
	if enforceSizeLimit && kind == "image" && info.Size() > maxAgentImageSize {
		return agentFileResolution{}, &AgentFileError{Status: http.StatusRequestEntityTooLarge, Code: "file_too_large", Message: "图片文件超过 5MB 上限"}
	}
	if enforceSizeLimit && kind == "html" && info.Size() > maxAgentHTMLSize {
		return agentFileResolution{}, &AgentFileError{Status: http.StatusRequestEntityTooLarge, Code: "file_too_large", Message: "HTML 文件超过 2MB 上限"}
	}
	relative, err := filepath.Rel(rootCanonical, canonical)
	if err != nil || relative == "." || strings.HasPrefix(relative, ".."+string(filepath.Separator)) || relative == ".." {
		return agentFileResolution{}, &AgentFileError{Status: http.StatusBadRequest, Code: "invalid_path", Message: "文件路径超出任务工作目录"}
	}
	name := filepath.Base(candidateAbs)
	if name == "." || name == string(filepath.Separator) {
		name = filepath.Base(canonical)
	}
	return agentFileResolution{
		link: AgentFileLink{
			Kind: kind,
			Name: name,
			Path: filepath.ToSlash(relative),
			Size: info.Size(),
		},
		absolutePath: canonical,
	}, nil
}

func pathWithinDirectory(root, candidate string) bool {
	relative, err := filepath.Rel(root, candidate)
	if err != nil {
		return false
	}
	return relative == "." || (relative != ".." && !strings.HasPrefix(relative, ".."+string(filepath.Separator)))
}

func classifyAgentFile(path string) string {
	switch strings.ToLower(filepath.Ext(path)) {
	case ".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp":
		return "image"
	case ".html", ".htm":
		return "html"
	default:
		return "file"
	}
}

func encodeAgentFileRelativePath(relative string) string {
	segments := strings.Split(filepath.ToSlash(relative), "/")
	for index, segment := range segments {
		segments[index] = url.PathEscape(segment)
	}
	return strings.Join(segments, "/")
}

// ResolveAgentFileLink 解析代理消息中的本地文件链接并返回可访问的桌面资源地址。
func (app *App) ResolveAgentFileLink(taskID, target string) (AgentFileLink, error) {
	return app.resolveAgentFileLink(taskID, target, AgentTaskFilesURLPrefix)
}

func (app *App) resolveAgentFileLinkRemote(taskID, target string) (AgentFileLink, error) {
	link, err := app.resolveAgentFileLink(taskID, target, RemoteAgentFilesPathPrefix)
	if err != nil {
		return AgentFileLink{}, remoteAgentFileError(err)
	}
	return link, nil
}

// remoteAgentFileError 把本地文件错误转为带状态码的远程错误。
func remoteAgentFileError(err error) error {
	var fileErr *AgentFileError
	if errors.As(err, &fileErr) {
		return remote.NewError(fileErr.Status, fileErr.Code, fileErr.Message)
	}
	return remote.AsError(err)
}

// SaveAgentFile 弹出另存为窗口并把任务文件副本保存到用户选择的位置。
func (app *App) SaveAgentFile(taskID, target string) (string, error) {
	resolved, err := app.resolveAgentFileTarget(taskID, target, false)
	if err != nil {
		return "", err
	}
	destination, err := app.saveFileDialog(app.applicationContext(), resolved.link.Name)
	if err != nil {
		return "", err
	}
	if strings.TrimSpace(destination) == "" {
		return "", nil
	}
	return copyAgentFileUnique(resolved.absolutePath, destination)
}

// copyAgentFileUnique 创建不覆盖已有文件的目标文件并复制内容。
func copyAgentFileUnique(source, destination string) (string, error) {
	input, err := os.Open(source)
	if err != nil {
		return "", fmt.Errorf("读取文件失败: %w", err)
	}
	defer input.Close()
	directory := filepath.Dir(destination)
	base := filepath.Base(destination)
	extension := filepath.Ext(base)
	stem := strings.TrimSuffix(base, extension)
	for attempt := 0; attempt < 10000; attempt++ {
		name := base
		if attempt > 0 {
			name = fmt.Sprintf("%s (%d)%s", stem, attempt, extension)
		}
		targetPath := filepath.Join(directory, name)
		output, err := os.OpenFile(targetPath, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600)
		if err != nil {
			if os.IsExist(err) {
				continue
			}
			return "", fmt.Errorf("保存文件失败: %w", err)
		}
		if _, err := io.Copy(output, input); err != nil {
			_ = output.Close()
			_ = os.Remove(targetPath)
			return "", fmt.Errorf("复制文件失败: %w", err)
		}
		if err := output.Close(); err != nil {
			_ = os.Remove(targetPath)
			return "", fmt.Errorf("保存文件失败: %w", err)
		}
		return targetPath, nil
	}
	return "", fmt.Errorf("目标位置同名文件过多")
}

// agentPreviewEntry 记录最近打开的 HTML 预览文件，供缺少 Referer 的根路径资源查找。
type agentPreviewEntry struct {
	taskID       string
	relativePath string
}

// agentPreviewRegistry 保存最近打开的桌面 HTML 预览文件，按最近使用顺序查找根路径资源。
type agentPreviewRegistry struct {
	mu      sync.Mutex
	entries []agentPreviewEntry
}

func (registry *agentPreviewRegistry) remember(taskID, relativePath string) {
	cleaned, ok := sanitizePreviewRootPath(relativePath)
	if !ok {
		return
	}
	registry.mu.Lock()
	defer registry.mu.Unlock()
	next := []agentPreviewEntry{{taskID: taskID, relativePath: cleaned}}
	for _, entry := range registry.entries {
		if entry.taskID == taskID && entry.relativePath == cleaned {
			continue
		}
		next = append(next, entry)
		if len(next) >= 8 {
			break
		}
	}
	registry.entries = next
}

func (registry *agentPreviewRegistry) resolve(app *App, rootPath string) (agentFileResolution, bool) {
	if app == nil {
		return agentFileResolution{}, false
	}
	registry.mu.Lock()
	entries := append([]agentPreviewEntry(nil), registry.entries...)
	registry.mu.Unlock()
	for _, entry := range entries {
		if resolved, err := app.resolvePreviewRootResource(entry.taskID, entry.relativePath, rootPath); err == nil {
			return resolved, true
		}
	}
	return agentFileResolution{}, false
}

// sanitizePreviewRootPath 把 HTML 根路径资源转换为任务工作目录内的干净相对路径。
func sanitizePreviewRootPath(requestPath string) (string, bool) {
	raw := strings.TrimPrefix(requestPath, "/")
	if raw == "" || strings.ContainsRune(raw, '\x00') {
		return "", false
	}
	cleaned := filepath.Clean(filepath.FromSlash(raw))
	if cleaned == "." || cleaned == ".." || filepath.IsAbs(cleaned) || strings.HasPrefix(cleaned, ".."+string(filepath.Separator)) {
		return "", false
	}
	return filepath.ToSlash(cleaned), true
}

// resolvePreviewRootResource 从预览 HTML 所在目录逐级向上查找根路径资源，结果必须仍在任务工作目录内。
func (app *App) resolvePreviewRootResource(taskID, previewRelativePath, rootPath string) (agentFileResolution, error) {
	cleanedRoot, ok := sanitizePreviewRootPath(rootPath)
	if !ok {
		return agentFileResolution{}, &AgentFileError{Status: http.StatusBadRequest, Code: "invalid_path", Message: "文件路径不正确"}
	}
	preview, err := app.resolveAgentTaskRelativePath(taskID, previewRelativePath)
	if err != nil {
		return agentFileResolution{}, err
	}
	previewDir := filepath.ToSlash(filepath.Dir(filepath.FromSlash(preview.link.Path)))
	if previewDir == "." {
		previewDir = ""
	}
	rootCandidates := []string{cleanedRoot}
	if filepath.Ext(cleanedRoot) == "" {
		rootCandidates = append(rootCandidates,
			cleanedRoot+".html",
			filepath.ToSlash(filepath.Join(filepath.FromSlash(cleanedRoot), "index.html")),
		)
	}
	var firstErr error
	for {
		for _, rootCandidate := range rootCandidates {
			candidate := rootCandidate
			if previewDir != "" {
				candidate = filepath.ToSlash(filepath.Join(filepath.FromSlash(previewDir), filepath.FromSlash(rootCandidate)))
			}
			resolved, resolveErr := app.resolveAgentTaskRelativePath(taskID, candidate)
			if resolveErr == nil {
				return resolved, nil
			}
			var fileErr *AgentFileError
			if !errors.As(resolveErr, &fileErr) {
				return agentFileResolution{}, resolveErr
			}
			if fileErr.Status == http.StatusNotFound || (fileErr.Status == http.StatusBadRequest && fileErr.Code == "not_file") {
				// 兼容静态站点常见的无扩展名路由和目录默认首页，继续检查候选文件。
				if firstErr == nil {
					firstErr = resolveErr
				}
				continue
			}
			return agentFileResolution{}, resolveErr
		}
		if previewDir == "" {
			break
		}
		parent := filepath.ToSlash(filepath.Dir(filepath.FromSlash(previewDir)))
		if parent == "." || parent == "" {
			previewDir = ""
		} else {
			previewDir = parent
		}
	}
	if firstErr != nil {
		return agentFileResolution{}, firstErr
	}
	return agentFileResolution{}, &AgentFileError{Status: http.StatusNotFound, Code: "file_not_found", Message: "文件不存在"}
}

// NewAgentAssetHandler 组合桌面端任务文件资源路由和原聊天背景路由。
func NewAgentAssetHandler(app *App, dataDirectory string) http.Handler {
	background := NewAgentChatBackgroundHandler(dataDirectory)
	previews := &agentPreviewRegistry{}
	return http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		if taskID, relativePath, ok := desktopTaskFileRequest(request); ok {
			if app == nil {
				http.NotFound(writer, request)
				return
			}
			if (request.Method == http.MethodGet || request.Method == http.MethodHead) &&
				(strings.EqualFold(filepath.Ext(relativePath), ".html") || strings.EqualFold(filepath.Ext(relativePath), ".htm")) {
				if resolved, err := app.resolveAgentTaskRelativePath(taskID, relativePath); err == nil && resolved.link.Kind == "html" {
					previews.remember(taskID, relativePath)
				}
			}
			app.serveDesktopTaskFile(writer, request, taskID, relativePath)
			return
		}
		// HTML 根路径资源（如 /communication/live.js）可能相对 HTML 所在目录的上级站点根目录，
		// 优先按 Referer 中的当前预览文件查找，WebKit 不发送 Referer 时再按最近打开的预览文件查找。
		if app != nil && (request.Method == http.MethodGet || request.Method == http.MethodHead) &&
			!strings.HasPrefix(request.URL.Path, "/api/") &&
			!strings.HasPrefix(request.URL.Path, "/agent-chat-background/") &&
			request.URL.Path != "/" {
			refererHandled := false
			if taskID, previewPath, ok := desktopPreviewReferer(request); ok {
				refererHandled = true
				if resolved, err := app.resolvePreviewRootResource(taskID, previewPath, request.URL.Path); err == nil {
					serveAgentFileContent(writer, request, resolved, false, false)
					return
				}
			}
			if !refererHandled {
				if resolved, ok := previews.resolve(app, request.URL.Path); ok {
					serveAgentFileContent(writer, request, resolved, false, false)
					return
				}
			}
		}
		background.ServeHTTP(writer, request)
	})
}

// desktopTaskFileRequest 解析 /agent-task-files/<taskId>/<relative-path> 任务文件请求。
func desktopTaskFileRequest(request *http.Request) (taskID, relativePath string, ok bool) {
	if !strings.HasPrefix(request.URL.Path, AgentTaskFilesURLPrefix) {
		return "", "", false
	}
	rest := strings.TrimPrefix(request.URL.Path, AgentTaskFilesURLPrefix)
	parts := strings.SplitN(rest, "/", 2)
	if len(parts) != 2 || strings.TrimSpace(parts[0]) == "" || strings.TrimSpace(parts[1]) == "" {
		return "", "", false
	}
	decodedTask, err := url.PathUnescape(parts[0])
	if err != nil {
		return "", "", false
	}
	decodedPath, err := url.PathUnescape(parts[1])
	if err != nil {
		return "", "", false
	}
	return decodedTask, decodedPath, true
}

// desktopPreviewReferer 从 Referer 中解析当前预览的任务和 HTML 文件路径。
func desktopPreviewReferer(request *http.Request) (taskID, previewPath string, ok bool) {
	referer := strings.TrimSpace(request.Header.Get("Referer"))
	if referer == "" {
		return "", "", false
	}
	parsed, err := url.Parse(referer)
	if err != nil || !strings.HasPrefix(parsed.Path, AgentTaskFilesURLPrefix) {
		return "", "", false
	}
	rest := strings.TrimPrefix(parsed.Path, AgentTaskFilesURLPrefix)
	parts := strings.SplitN(rest, "/", 2)
	if len(parts) != 2 || strings.TrimSpace(parts[0]) == "" || strings.TrimSpace(parts[1]) == "" {
		return "", "", false
	}
	taskValue, err := url.PathUnescape(parts[0])
	if err != nil {
		return "", "", false
	}
	previewValue, err := url.PathUnescape(parts[1])
	if err != nil {
		return "", "", false
	}
	return taskValue, previewValue, true
}

func (app *App) serveDesktopTaskFile(writer http.ResponseWriter, request *http.Request, taskID, relativePath string) {
	if request.Method != http.MethodGet && request.Method != http.MethodHead {
		writer.WriteHeader(http.StatusMethodNotAllowed)
		return
	}
	resolved, err := app.resolveAgentTaskRelativePath(taskID, relativePath)
	if err != nil {
		status := http.StatusBadRequest
		var fileErr *AgentFileError
		if errors.As(err, &fileErr) && fileErr.Status != 0 {
			status = fileErr.Status
		}
		http.Error(writer, err.Error(), status)
		return
	}
	serveAgentFileContent(writer, request, resolved, false, false)
}

func (app *App) serveRemoteAgentFile(writer http.ResponseWriter, request *http.Request, _ remote.Client) error {
	if request.Method != http.MethodGet && request.Method != http.MethodHead {
		return remote.NewError(http.StatusMethodNotAllowed, "method_not_allowed", "只支持 GET 或 HEAD 请求")
	}
	rest := strings.TrimPrefix(request.URL.Path, RemoteAgentFilesPathPrefix)
	parts := strings.SplitN(rest, "/", 2)
	if len(parts) != 2 || strings.TrimSpace(parts[0]) == "" || strings.TrimSpace(parts[1]) == "" {
		return remote.NewError(http.StatusBadRequest, "invalid_path", "文件路径不正确")
	}
	taskID, err := url.PathUnescape(parts[0])
	if err != nil || strings.TrimSpace(taskID) == "" {
		return remote.NewError(http.StatusBadRequest, "invalid_path", "文件路径不正确")
	}
	relativePath, err := url.PathUnescape(parts[1])
	if err != nil {
		return remote.NewError(http.StatusBadRequest, "invalid_path", "文件路径不正确")
	}
	var resolved agentFileResolution
	var resolveErr error
	query := request.URL.Query()
	if query.Has("root") {
		// root 查询参数用于页面中的绝对根路径资源，相对预览 HTML 文件所在目录向上查找站点根目录。
		resolved, resolveErr = app.resolvePreviewRootResource(taskID, relativePath, query.Get("root"))
	} else {
		resolved, resolveErr = app.resolveAgentTaskRelativePath(taskID, relativePath)
	}
	if resolveErr != nil {
		return remoteAgentFileError(resolveErr)
	}
	serveAgentFileContent(writer, request, resolved, true, resolved.link.Kind == "file")
	return nil
}

// serveAgentFileContent 输出文件内容并设置内容类型、缓存和下载头。
func serveAgentFileContent(writer http.ResponseWriter, request *http.Request, resolved agentFileResolution, remoteMode, forceAttachment bool) {
	file, err := os.Open(resolved.absolutePath)
	if err != nil {
		status := http.StatusNotFound
		if !os.IsNotExist(err) {
			status = http.StatusBadRequest
		}
		writer.WriteHeader(status)
		return
	}
	defer file.Close()
	info, err := file.Stat()
	if err != nil || !info.Mode().IsRegular() {
		writer.WriteHeader(http.StatusNotFound)
		return
	}
	contentType := agentFileContentType(resolved.absolutePath, resolved.link.Kind)
	if contentType != "" {
		writer.Header().Set("Content-Type", contentType)
	}
	writer.Header().Set("X-Content-Type-Options", "nosniff")
	if resolved.link.Kind == "html" {
		writer.Header().Del("X-Frame-Options")
		writer.Header().Set("Referrer-Policy", "unsafe-url")
	}
	if remoteMode {
		writer.Header().Set("Cache-Control", "private, max-age=60")
		if resolved.link.Kind == "html" {
			writer.Header().Set("Content-Security-Policy", "default-src * data: blob: 'unsafe-inline' 'unsafe-eval'")
		}
		if forceAttachment {
			writer.Header().Set("Content-Disposition", `attachment; filename*=UTF-8''`+url.PathEscape(resolved.link.Name))
		}
	}
	http.ServeContent(writer, request, resolved.link.Name, info.ModTime(), file)
}

func agentFileContentType(path, kind string) string {
	extension := strings.ToLower(filepath.Ext(path))
	switch extension {
	case ".png":
		return "image/png"
	case ".jpg", ".jpeg":
		return "image/jpeg"
	case ".gif":
		return "image/gif"
	case ".webp":
		return "image/webp"
	case ".bmp":
		return "image/bmp"
	case ".html", ".htm":
		return "text/html; charset=utf-8"
	case ".css":
		return "text/css; charset=utf-8"
	case ".js", ".mjs":
		return "text/javascript; charset=utf-8"
	case ".json":
		return "application/json; charset=utf-8"
	case ".svg":
		return "image/svg+xml"
	case ".txt":
		return "text/plain; charset=utf-8"
	}
	if contentType := mime.TypeByExtension(extension); contentType != "" {
		return contentType
	}
	if kind == "html" {
		return "text/html; charset=utf-8"
	}
	return ""
}
