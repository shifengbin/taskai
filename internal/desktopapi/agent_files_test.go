package desktopapi

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"taskai/internal/remote"
	"taskai/internal/task"
)

func prepareAgentFileTask(t *testing.T) (*App, string, string) {
	t.Helper()
	app := newAppWithoutActiveTaskTemplate(t, t.TempDir())
	created, err := app.CreateTask("本地文件链接", "", task.DefaultColor)
	if err != nil {
		t.Fatalf("CreateTask() error = %v", err)
	}
	started := startTaskAndWait(t, app, created.ID)
	_, directory, _, err := app.taskOperationContext(started.ID)
	if err != nil {
		t.Fatalf("taskOperationContext() error = %v", err)
	}
	return app, started.ID, directory
}

func writeAgentFile(t *testing.T, directory, relative, content string) string {
	t.Helper()
	path := filepath.Join(directory, filepath.FromSlash(relative))
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(content), 0o600); err != nil {
		t.Fatal(err)
	}
	return path
}

func writeAgentSparseFile(t *testing.T, path string, size int64) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		t.Fatal(err)
	}
	file, err := os.Create(path)
	if err != nil {
		t.Fatal(err)
	}
	if err := file.Truncate(size); err != nil {
		_ = file.Close()
		t.Fatal(err)
	}
	if err := file.Close(); err != nil {
		t.Fatal(err)
	}
}

func TestResolveAgentFileLink(t *testing.T) {
	app, taskID, directory := prepareAgentFileTask(t)
	imagePath := writeAgentFile(t, directory, "preview/截图 1.png", "png-data")
	htmlPath := writeAgentFile(t, directory, "preview/index.html", "<html>ok</html>")
	textPath := writeAgentFile(t, directory, "notes/说明.txt", "hello")
	if err := os.MkdirAll(filepath.Join(directory, "preview", "empty-dir"), 0o700); err != nil {
		t.Fatal(err)
	}

	t.Run("绝对图片路径与分类", func(t *testing.T) {
		link, err := app.ResolveAgentFileLink(taskID, imagePath)
		if err != nil {
			t.Fatalf("ResolveAgentFileLink() error = %v", err)
		}
		if link.Kind != "image" || link.Name != "截图 1.png" || link.Path != "preview/截图 1.png" || link.Size != int64(len("png-data")) {
			t.Fatalf("图片解析结果 = %#v", link)
		}
		if !strings.HasPrefix(link.URL, AgentTaskFilesURLPrefix+taskID+"/") || !strings.Contains(link.URL, "%20") {
			t.Fatalf("图片 URL = %q", link.URL)
		}
	})

	t.Run("file 协议和尖括号包装", func(t *testing.T) {
		link, err := app.ResolveAgentFileLink(taskID, "<file://"+htmlPath+">")
		if err != nil {
			t.Fatalf("ResolveAgentFileLink(file://) error = %v", err)
		}
		if link.Kind != "html" || link.Name != "index.html" || link.Path != "preview/index.html" {
			t.Fatalf("HTML 解析结果 = %#v", link)
		}
		angle, err := app.ResolveAgentFileLink(taskID, "<"+textPath+">")
		if err != nil || angle.Kind != "file" || angle.Name != "说明.txt" {
			t.Fatalf("尖括号 HTML 解析结果 = %#v err=%v", angle, err)
		}
	})

	t.Run("相对任务工作目录", func(t *testing.T) {
		link, err := app.ResolveAgentFileLink(taskID, "notes/说明.txt")
		if err != nil {
			t.Fatalf("ResolveAgentFileLink(relative) error = %v", err)
		}
		if link.Kind != "file" || link.Path != "notes/说明.txt" {
			t.Fatalf("相对路径解析结果 = %#v", link)
		}
		encoded, err := app.ResolveAgentFileLink(taskID, "preview/%E6%88%AA%E5%9B%BE%201.png")
		if err != nil || encoded.Kind != "image" {
			t.Fatalf("编码路径解析结果 = %#v err=%v", encoded, err)
		}
	})

	t.Run("越界路径和目录被拒绝", func(t *testing.T) {
		outside := filepath.Join(t.TempDir(), "secret.txt")
		if err := os.WriteFile(outside, []byte("secret"), 0o600); err != nil {
			t.Fatal(err)
		}
		for _, target := range []string{
			"../" + filepath.Base(outside),
			outside,
			filepath.Join(directory, "preview", "empty-dir"),
			filepath.Join(directory, "preview", "missing.txt"),
		} {
			if _, err := app.ResolveAgentFileLink(taskID, target); err == nil {
				t.Fatalf("目标 %q 应被拒绝", target)
			}
		}
	})

	t.Run("符号链接越界被拒绝而内部链接允许", func(t *testing.T) {
		outsideDir := t.TempDir()
		outsideFile := filepath.Join(outsideDir, "outside.txt")
		if err := os.WriteFile(outsideFile, []byte("outside"), 0o600); err != nil {
			t.Fatal(err)
		}
		escapeLink := filepath.Join(directory, "escape.txt")
		if err := os.Symlink(outsideFile, escapeLink); err != nil {
			t.Skipf("当前环境不支持符号链接: %v", err)
		}
		if _, err := app.ResolveAgentFileLink(taskID, escapeLink); err == nil || !strings.Contains(err.Error(), "超出任务工作目录") {
			t.Fatalf("越界符号链接 error = %v", err)
		}
		internalLink := filepath.Join(directory, "inside.txt")
		if err := os.Symlink(textPath, internalLink); err != nil {
			t.Fatal(err)
		}
		link, err := app.ResolveAgentFileLink(taskID, internalLink)
		if err != nil || link.Path != "notes/说明.txt" {
			t.Fatalf("内部符号链接 = %#v err=%v", link, err)
		}
	})

	t.Run("大小上限", func(t *testing.T) {
		largeImage := filepath.Join(directory, "large.png")
		writeAgentSparseFile(t, largeImage, maxAgentImageSize+1)
		if _, err := app.ResolveAgentFileLink(taskID, largeImage); err == nil || !strings.Contains(err.Error(), "5MB") {
			t.Fatalf("超大图片 error = %v", err)
		}
		largeHTML := filepath.Join(directory, "large.html")
		writeAgentSparseFile(t, largeHTML, maxAgentHTMLSize+1)
		if _, err := app.ResolveAgentFileLink(taskID, largeHTML); err == nil || !strings.Contains(err.Error(), "2MB") {
			t.Fatalf("超大 HTML error = %v", err)
		}
		largeFile := filepath.Join(directory, "large.bin")
		writeAgentSparseFile(t, largeFile, maxAgentImageSize+10)
		link, err := app.ResolveAgentFileLink(taskID, largeFile)
		if err != nil || link.Kind != "file" {
			t.Fatalf("普通大文件应可解析 = %#v err=%v", link, err)
		}
	})

	t.Run("不存在的任务和空路径", func(t *testing.T) {
		if _, err := app.ResolveAgentFileLink("missing-task", textPath); err == nil || !strings.Contains(err.Error(), "任务不存在") {
			t.Fatalf("不存在任务 error = %v", err)
		}
		if _, err := app.ResolveAgentFileLink(taskID, " "); err == nil {
			t.Fatal("空路径应报错")
		}
		if _, err := app.ResolveAgentFileLink(taskID, "file://remote-host/tmp/a.txt"); err == nil {
			t.Fatal("非本机 file URL 应报错")
		}
	})
}

func TestAgentTaskFileAssetHandler(t *testing.T) {
	app, taskID, directory := prepareAgentFileTask(t)
	writeAgentFile(t, directory, "preview/index.html", "<html><link rel=\"stylesheet\" href=\"style.css\"><script src=\"/root.js\"></script></html>")
	writeAgentFile(t, directory, "preview/style.css", "body{color:red}")
	writeAgentFile(t, directory, "preview/root.js", "console.log('root')")
	writeAgentFile(t, directory, "preview/communication/live.html", "<html>live</html>")
	writeAgentFile(t, directory, "preview/communication/live.js", "console.log('live')")
	writeAgentFile(t, directory, "preview/boards/index.html", "<html>board</html>")
	writeAgentFile(t, directory, "preview/assets/logo.png", "logo-data")
	writeAgentFile(t, directory, "large.png", "placeholder")
	writeAgentSparseFile(t, filepath.Join(directory, "large.png"), maxAgentImageSize+1)
	handler := NewAgentAssetHandler(app, app.dataDirectory)

	request := func(method, target, referer string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(method, "http://wails.localhost"+target, nil)
		if referer != "" {
			req.Header.Set("Referer", referer)
		}
		recorder := httptest.NewRecorder()
		handler.ServeHTTP(recorder, req)
		return recorder
	}

	t.Run("读取 HTML 与相对资源", func(t *testing.T) {
		htmlURL := AgentTaskFilesURLPrefix + taskID + "/preview/index.html"
		response := request(http.MethodGet, htmlURL, "")
		if response.Code != http.StatusOK || response.Body.String() != "<html><link rel=\"stylesheet\" href=\"style.css\"><script src=\"/root.js\"></script></html>" {
			t.Fatalf("HTML 响应 = %d %s", response.Code, response.Body.String())
		}
		if !strings.HasPrefix(response.Header().Get("Content-Type"), "text/html") || response.Header().Get("X-Content-Type-Options") != "nosniff" {
			t.Fatalf("HTML 响应头 = %#v", response.Header())
		}
		css := request(http.MethodGet, AgentTaskFilesURLPrefix+taskID+"/preview/style.css", "")
		if css.Code != http.StatusOK || !strings.HasPrefix(css.Header().Get("Content-Type"), "text/css") {
			t.Fatalf("CSS 响应 = %d %s", css.Code, css.Header().Get("Content-Type"))
		}
	})

	t.Run("Referer 映射根路径资源并校验边界", func(t *testing.T) {
		previewURL := "http://wails.localhost" + AgentTaskFilesURLPrefix + taskID + "/preview/index.html"
		rootJS := request(http.MethodGet, "/root.js", previewURL)
		if rootJS.Code != http.StatusOK || rootJS.Body.String() != "console.log('root')" {
			t.Fatalf("根路径资源响应 = %d %s", rootJS.Code, rootJS.Body.String())
		}
		asset := request(http.MethodGet, "/assets/logo.png", previewURL)
		if asset.Code != http.StatusOK || asset.Body.String() != "logo-data" || asset.Header().Get("Content-Type") != "image/png" {
			t.Fatalf("根路径图片响应 = %d %s", asset.Code, asset.Header().Get("Content-Type"))
		}
		escape := request(http.MethodGet, "/../../secret.txt", previewURL)
		if escape.Code == http.StatusOK {
			t.Fatalf("越界 Referer 资源不应成功: %d", escape.Code)
		}
		liveURL := "http://wails.localhost" + AgentTaskFilesURLPrefix + taskID + "/preview/communication/live.html"
		live := request(http.MethodGet, "/communication/live.js", liveURL)
		if live.Code != http.StatusOK || live.Body.String() != "console.log('live')" {
			t.Fatalf("子目录 HTML 根路径资源响应 = %d %s", live.Code, live.Body.String())
		}
		extensionless := request(http.MethodGet, "/communication/live", liveURL)
		if extensionless.Code != http.StatusOK || extensionless.Body.String() != "<html>live</html>" {
			t.Fatalf("无扩展名 HTML 路由响应 = %d %s", extensionless.Code, extensionless.Body.String())
		}
		directoryIndex := request(http.MethodGet, "/boards", liveURL)
		if directoryIndex.Code != http.StatusOK || directoryIndex.Body.String() != "<html>board</html>" {
			t.Fatalf("目录默认首页响应 = %d %s", directoryIndex.Code, directoryIndex.Body.String())
		}
	})

	t.Run("无 Referer 时按最近 HTML 文件向上查找根路径资源", func(t *testing.T) {
		// 子目录页面需要先请求一次，才能让缺少 Referer 的根路径资源找到站点根目录。
		liveURL := AgentTaskFilesURLPrefix + taskID + "/preview/communication/live.html"
		if response := request(http.MethodGet, liveURL, ""); response.Code != http.StatusOK {
			t.Fatalf("HTML 响应 = %d", response.Code)
		}
		if response := request(http.MethodGet, "/communication/live.js", ""); response.Code != http.StatusOK || response.Body.String() != "console.log('live')" {
			t.Fatalf("无 Referer 子目录根路径资源响应 = %d %s", response.Code, response.Body.String())
		}
	})

	t.Run("无 Referer 时按最近预览目录映射根路径资源", func(t *testing.T) {
		if response := request(http.MethodGet, "/root.js", ""); response.Code != http.StatusOK || response.Body.String() != "console.log('root')" {
			t.Fatalf("无 Referer 根路径资源响应 = %d %s", response.Code, response.Body.String())
		}
		if response := request(http.MethodGet, "/assets/logo.png", ""); response.Code != http.StatusOK || response.Body.String() != "logo-data" {
			t.Fatalf("无 Referer 根路径图片响应 = %d %s", response.Code, response.Body.String())
		}
		if response := request(http.MethodGet, "/../secret.txt", ""); response.Code == http.StatusOK {
			t.Fatalf("无 Referer 越界路径不应成功: %d", response.Code)
		}
	})

	t.Run("GET/HEAD 之外拒绝、越界和超限", func(t *testing.T) {
		if response := request(http.MethodPost, AgentTaskFilesURLPrefix+taskID+"/preview/index.html", ""); response.Code != http.StatusMethodNotAllowed {
			t.Fatalf("POST 状态 = %d", response.Code)
		}
		if response := request(http.MethodHead, AgentTaskFilesURLPrefix+taskID+"/preview/style.css", ""); response.Code != http.StatusOK {
			t.Fatalf("HEAD 状态 = %d", response.Code)
		}
		if response := request(http.MethodGet, AgentTaskFilesURLPrefix+taskID+"/../secret.txt", ""); response.Code == http.StatusOK {
			t.Fatalf("越界路径不应成功: %d", response.Code)
		}
		if response := request(http.MethodGet, AgentTaskFilesURLPrefix+taskID+"/large.png", ""); response.Code != http.StatusRequestEntityTooLarge {
			t.Fatalf("超限状态 = %d", response.Code)
		}
		if response := request(http.MethodGet, AgentTaskFilesURLPrefix+taskID+"/missing.txt", ""); response.Code != http.StatusNotFound {
			t.Fatalf("缺失文件状态 = %d", response.Code)
		}
	})
}

func TestSaveAgentFile(t *testing.T) {
	app, taskID, directory := prepareAgentFileTask(t)
	source := writeAgentFile(t, directory, "deliverable.txt", "file-body")
	destinationDir := t.TempDir()

	t.Run("保存成功", func(t *testing.T) {
		target := filepath.Join(destinationDir, "saved.txt")
		app.saveFileDialog = func(_ context.Context, name string) (string, error) {
			if name != "deliverable.txt" {
				t.Fatalf("默认文件名 = %q", name)
			}
			return target, nil
		}
		saved, err := app.SaveAgentFile(taskID, source)
		if err != nil {
			t.Fatalf("SaveAgentFile() error = %v", err)
		}
		if saved != target {
			t.Fatalf("保存路径 = %q，期望 %q", saved, target)
		}
		data, _ := os.ReadFile(target)
		if string(data) != "file-body" {
			t.Fatalf("保存内容 = %q", data)
		}
	})

	t.Run("重名自动序号且不覆盖", func(t *testing.T) {
		target := filepath.Join(destinationDir, "report.txt")
		if err := os.WriteFile(target, []byte("existing"), 0o600); err != nil {
			t.Fatal(err)
		}
		app.saveFileDialog = func(context.Context, string) (string, error) {
			return target, nil
		}
		first, err := app.SaveAgentFile(taskID, "deliverable.txt")
		if err != nil {
			t.Fatalf("第一次保存 error = %v", err)
		}
		if first != filepath.Join(destinationDir, "report (1).txt") {
			t.Fatalf("第一次重名保存 = %q", first)
		}
		second, err := app.SaveAgentFile(taskID, "deliverable.txt")
		if err != nil {
			t.Fatalf("第二次保存 error = %v", err)
		}
		if second != filepath.Join(destinationDir, "report (2).txt") {
			t.Fatalf("第二次重名保存 = %q", second)
		}
		existing, _ := os.ReadFile(target)
		if string(existing) != "existing" {
			t.Fatalf("已有文件被覆盖: %q", existing)
		}
	})

	t.Run("取消和失败", func(t *testing.T) {
		app.saveFileDialog = func(context.Context, string) (string, error) { return "", nil }
		saved, err := app.SaveAgentFile(taskID, "deliverable.txt")
		if err != nil || saved != "" {
			t.Fatalf("取消保存 = %q err=%v", saved, err)
		}
		app.saveFileDialog = func(context.Context, string) (string, error) { return "", os.ErrPermission }
		if _, err := app.SaveAgentFile(taskID, "deliverable.txt"); err == nil {
			t.Fatal("对话框失败应返回错误")
		}
		app.saveFileDialog = func(context.Context, string) (string, error) {
			return filepath.Join(destinationDir, "missing-dir", "x.txt"), nil
		}
		if _, err := app.SaveAgentFile(taskID, "deliverable.txt"); err == nil {
			t.Fatal("目标目录不存在应返回错误")
		}
		if _, err := app.SaveAgentFile(taskID, "missing.txt"); err == nil {
			t.Fatal("源文件不存在应返回错误")
		}
	})
}

func TestRemoteAgentFilePreviewAndDownload(t *testing.T) {
	app, taskID, directory := prepareAgentFileTask(t)
	writeAgentFile(t, directory, "preview/index.html", "<html>preview</html>")
	writeAgentFile(t, directory, "preview/style.css", "body{}")
	writeAgentFile(t, directory, "preview/communication/live.html", "<html>live</html>")
	writeAgentFile(t, directory, "preview/communication/live.js", "console.log('live')")
	writeAgentFile(t, directory, "preview/boards/index.html", "<html>board</html>")
	writeAgentFile(t, directory, "image.png", "image-bytes")
	writeAgentFile(t, directory, "report.txt", "download-body")
	writeAgentSparseFile(t, filepath.Join(directory, "large.html"), maxAgentHTMLSize+1)
	server, origin, token, _ := newRemoteTestServer(t, app)

	status, body, _ := postRemoteRPC(t, server.URL, origin, token, "ResolveAgentFileLink", []any{taskID, "image.png"})
	if status != http.StatusOK {
		t.Fatalf("ResolveAgentFileLink 失败: %d %s", status, body)
	}
	var envelope struct {
		Result AgentFileLink `json:"result"`
	}
	if err := json.Unmarshal(body, &envelope); err != nil {
		t.Fatalf("解析解析结果失败: %v", err)
	}
	imageLink := envelope.Result
	if imageLink.Kind != "image" || !strings.HasPrefix(imageLink.URL, RemoteAgentFilesPathPrefix+taskID+"/") {
		t.Fatalf("远程图片链接 = %#v", imageLink)
	}

	getFile := func(path string, withCookie bool) (*http.Response, []byte) {
		request, err := http.NewRequest(http.MethodGet, server.URL+path, nil)
		if err != nil {
			t.Fatal(err)
		}
		if withCookie {
			request.AddCookie(&http.Cookie{Name: remote.SessionCookieName, Value: token})
		}
		response, err := remoteHTTPClient().Do(request)
		if err != nil {
			t.Fatalf("GET %s 失败: %v", path, err)
		}
		contents, _ := io.ReadAll(response.Body)
		_ = response.Body.Close()
		return response, contents
	}

	response, data := getFile(imageLink.URL, true)
	if response.StatusCode != http.StatusOK || string(data) != "image-bytes" || response.Header.Get("Content-Type") != "image/png" {
		t.Fatalf("远程图片响应 = %d %q %s", response.StatusCode, data, response.Header.Get("Content-Type"))
	}

	htmlRequest, err := http.NewRequest(http.MethodGet, server.URL+RemoteAgentFilesPathPrefix+taskID+"/preview/index.html", nil)
	if err == nil {
		htmlRequest.AddCookie(&http.Cookie{Name: remote.SessionCookieName, Value: token})
	}
	htmlResponse, err := remoteHTTPClient().Do(htmlRequest)
	if err != nil {
		t.Fatal(err)
	}
	htmlBody, _ := io.ReadAll(htmlResponse.Body)
	_ = htmlResponse.Body.Close()
	if htmlResponse.StatusCode != http.StatusOK || string(htmlBody) != "<html>preview</html>" ||
		htmlResponse.Header.Get("X-Frame-Options") != "" || !strings.Contains(htmlResponse.Header.Get("Content-Security-Policy"), "unsafe-inline") {
		t.Fatalf("远程 HTML 响应 = %d %q headers=%#v", htmlResponse.StatusCode, htmlBody, htmlResponse.Header)
	}

	downloadResponse, downloadBody := getFile(RemoteAgentFilesPathPrefix+taskID+"/report.txt", true)
	if downloadResponse.StatusCode != http.StatusOK || string(downloadBody) != "download-body" ||
		!strings.Contains(downloadResponse.Header.Get("Content-Disposition"), "attachment") ||
		!strings.Contains(downloadResponse.Header.Get("Content-Disposition"), "report.txt") {
		t.Fatalf("远程下载响应 = %d %q headers=%#v", downloadResponse.StatusCode, downloadBody, downloadResponse.Header)
	}

	// 远程根路径资源按预览 HTML 所在目录向上查找站点根目录。
	rootResponse, rootBody := getFile(RemoteAgentFilesPathPrefix+taskID+"/preview/communication/live.html?root=%2Fcommunication%2Flive.js", true)
	if rootResponse.StatusCode != http.StatusOK || string(rootBody) != "console.log('live')" {
		t.Fatalf("远程根路径资源响应 = %d %q", rootResponse.StatusCode, rootBody)
	}
	extensionlessResponse, extensionlessBody := getFile(RemoteAgentFilesPathPrefix+taskID+"/preview/communication/live.html?root=%2Fcommunication%2Flive", true)
	if extensionlessResponse.StatusCode != http.StatusOK || string(extensionlessBody) != "<html>live</html>" {
		t.Fatalf("远程无扩展名 HTML 路由响应 = %d %q", extensionlessResponse.StatusCode, extensionlessBody)
	}
	boardResponse, boardBody := getFile(RemoteAgentFilesPathPrefix+taskID+"/preview/communication/live.html?root=%2Fboards", true)
	if boardResponse.StatusCode != http.StatusOK || string(boardBody) != "<html>board</html>" {
		t.Fatalf("远程目录默认首页响应 = %d %q", boardResponse.StatusCode, boardBody)
	}
	badRootResponse, badRootBody := getFile(RemoteAgentFilesPathPrefix+taskID+"/preview/communication/live.html?root=%2F..%2Fsecret.txt", true)
	if badRootResponse.StatusCode != http.StatusBadRequest || strings.Contains(string(badRootBody), "console.log('live')") {
		t.Fatalf("远程越界根路径资源响应 = %d %s", badRootResponse.StatusCode, badRootBody)
	}

	// 未登录请求被拒绝且不返回文件内容。
	unauthorized, unauthorizedBody := getFile(imageLink.URL, false)
	if unauthorized.StatusCode != http.StatusUnauthorized || strings.Contains(string(unauthorizedBody), "image-bytes") {
		t.Fatalf("未登录响应 = %d %s", unauthorized.StatusCode, unauthorizedBody)
	}
	// 非法路径、目录、超限和不存在分别返回错误。
	for _, testCase := range []struct {
		path string
		want int
	}{
		{path: RemoteAgentFilesPathPrefix + taskID + "/../secret.txt", want: http.StatusBadRequest},
		{path: RemoteAgentFilesPathPrefix + taskID + "/preview", want: http.StatusBadRequest},
		{path: RemoteAgentFilesPathPrefix + taskID + "/large.html", want: http.StatusRequestEntityTooLarge},
		{path: RemoteAgentFilesPathPrefix + taskID + "/missing.txt", want: http.StatusNotFound},
		{path: RemoteAgentFilesPathPrefix + "missing-task/image.png", want: http.StatusNotFound},
	} {
		response, content := getFile(testCase.path, true)
		if response.StatusCode != testCase.want {
			t.Fatalf("GET %s 状态 = %d，期望 %d，内容=%s", testCase.path, response.StatusCode, testCase.want, content)
		}
		if strings.Contains(string(content), "image-bytes") || strings.Contains(string(content), "download-body") {
			t.Fatalf("错误响应不应包含文件内容: %s", content)
		}
	}
}
