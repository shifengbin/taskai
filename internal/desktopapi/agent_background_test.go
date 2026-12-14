package desktopapi

import (
	"bytes"
	"image"
	"image/color"
	"image/png"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func testBackgroundPNG(t *testing.T, shade uint8) []byte {
	t.Helper()
	picture := image.NewRGBA(image.Rect(0, 0, 2, 2))
	for y := 0; y < 2; y++ {
		for x := 0; x < 2; x++ {
			picture.SetRGBA(x, y, color.RGBA{R: shade, G: shade, B: shade, A: 255})
		}
	}
	var buffer bytes.Buffer
	if err := png.Encode(&buffer, picture); err != nil {
		t.Fatalf("png.Encode() error = %v", err)
	}
	return buffer.Bytes()
}

func testBackgroundMP4() []byte {
	data := make([]byte, 512)
	copy(data[0:4], []byte{0, 0, 0, 16})
	copy(data[4:8], []byte("ftyp"))
	copy(data[8:12], []byte("mp41"))
	return data
}

func testBackgroundWebM() []byte {
	data := make([]byte, 512)
	copy(data[:4], []byte{0x1A, 0x45, 0xDF, 0xA3})
	return data
}

func TestStoreAgentChatBackground(t *testing.T) {
	dataDirectory := t.TempDir()
	app := &App{dataDirectory: dataDirectory}
	sourceDirectory := t.TempDir()
	firstPath := filepath.Join(sourceDirectory, "first.png")
	if err := os.WriteFile(firstPath, testBackgroundPNG(t, 10), 0o600); err != nil {
		t.Fatal(err)
	}
	secondPath := filepath.Join(sourceDirectory, "second.png")
	if err := os.WriteFile(secondPath, testBackgroundPNG(t, 200), 0o600); err != nil {
		t.Fatal(err)
	}

	firstName, err := app.storeAgentChatBackground(firstPath)
	if err != nil {
		t.Fatalf("storeAgentChatBackground() error = %v", err)
	}
	if !storedAgentChatBackgroundName.MatchString(firstName) {
		t.Fatalf("背景文件名 = %q", firstName)
	}
	stored, err := os.ReadFile(filepath.Join(dataDirectory, agentChatBackgroundDir, firstName))
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(stored, testBackgroundPNG(t, 10)) {
		t.Fatal("背景内容不一致")
	}

	reused, err := app.storeAgentChatBackground(firstPath)
	if err != nil || reused != firstName {
		t.Fatalf("同图复用 = %q, err = %v", reused, err)
	}

	secondName, err := app.storeAgentChatBackground(secondPath)
	if err != nil {
		t.Fatalf("第二张背景 error = %v", err)
	}
	if secondName == firstName {
		t.Fatal("不同图片使用了同一个文件名")
	}

	textPath := filepath.Join(sourceDirectory, "not-image.txt")
	if err := os.WriteFile(textPath, []byte("not an image"), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := app.storeAgentChatBackground(textPath); err == nil {
		t.Fatal("非图片文件应被拒绝")
	}
}

func TestStoreAgentChatBackgroundVideoFormats(t *testing.T) {
	app := &App{dataDirectory: t.TempDir()}
	cases := map[string]struct {
		content []byte
		wantExt string
	}{
		"clip.mp4":  {content: testBackgroundMP4(), wantExt: ".mp4"},
		"clip.webm": {content: testBackgroundWebM(), wantExt: ".webm"},
	}
	for filename, current := range cases {
		source := filepath.Join(t.TempDir(), filename)
		if err := os.WriteFile(source, current.content, 0o600); err != nil {
			t.Fatal(err)
		}
		stored, err := app.storeAgentChatBackground(source)
		if err != nil {
			t.Fatalf("存储 %s error = %v", filename, err)
		}
		if filepath.Ext(stored) != current.wantExt {
			t.Fatalf("存储 %s 扩展名 = %q，期望 %q", filename, filepath.Ext(stored), current.wantExt)
		}
		if _, err := os.Stat(filepath.Join(app.dataDirectory, agentChatBackgroundDir, stored)); err != nil {
			t.Fatalf("存储文件不存在: %v", err)
		}
	}
}

func TestCleanupAgentChatBackgrounds(t *testing.T) {
	dataDirectory := t.TempDir()
	directory := filepath.Join(dataDirectory, agentChatBackgroundDir)
	if err := os.MkdirAll(directory, 0o700); err != nil {
		t.Fatal(err)
	}
	keep := "agent-chat-background-0123456789abcdef.png"
	stale := "agent-chat-background-ffffffffffffffff.png"
	staleVideo := "agent-chat-background-eeeeeeeeeeeeeeee.mp4"
	temp := agentChatBackgroundTemp + "123456"
	other := "notes.txt"
	for _, name := range []string{keep, stale, staleVideo, temp, other} {
		if err := os.WriteFile(filepath.Join(directory, name), []byte("x"), 0o600); err != nil {
			t.Fatal(err)
		}
	}

	cleanupAgentChatBackgrounds(dataDirectory, keep)

	for name, want := range map[string]bool{keep: true, stale: false, staleVideo: false, temp: false, other: true} {
		_, err := os.Stat(filepath.Join(directory, name))
		if want && err != nil {
			t.Fatalf("%s 应保留: %v", name, err)
		}
		if !want && err == nil {
			t.Fatalf("%s 应被清理", name)
		}
	}
}

func TestAgentChatBackgroundHTTPServer(t *testing.T) {
	app := &App{dataDirectory: t.TempDir()}
	directory := filepath.Join(app.dataDirectory, agentChatBackgroundDir)
	if err := os.MkdirAll(directory, 0o700); err != nil {
		t.Fatal(err)
	}
	name := "agent-chat-background-0123456789abcdef.mp4"
	if err := os.WriteFile(filepath.Join(directory, name), testBackgroundMP4(), 0o600); err != nil {
		t.Fatal(err)
	}
	baseURL, err := app.startAgentChatBackgroundServer()
	if err != nil {
		t.Fatalf("startAgentChatBackgroundServer() error = %v", err)
	}
	defer func() {
		app.backgroundServerMu.Lock()
		server := app.backgroundServer
		app.backgroundServer = nil
		app.backgroundBaseURL = ""
		app.backgroundServerMu.Unlock()
		if server != nil {
			_ = server.Close()
		}
	}()

	request, err := http.NewRequest(http.MethodGet, baseURL+agentChatBackgroundURL+name, nil)
	if err != nil {
		t.Fatal(err)
	}
	request.Header.Set("Range", "bytes=0-3")
	response, err := (&http.Client{Timeout: 5 * time.Second}).Do(request)
	if err != nil {
		t.Fatalf("背景服务请求失败: %v", err)
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusPartialContent {
		t.Fatalf("状态码 = %d", response.StatusCode)
	}
	if got := response.Header.Get("Content-Type"); got != "video/mp4" {
		t.Fatalf("Content-Type = %q", got)
	}
	if got := response.Header.Get("Content-Range"); !strings.HasPrefix(got, "bytes 0-3/") {
		t.Fatalf("Content-Range = %q", got)
	}
}

func TestAgentChatBackgroundHandlerServesVideoWithRange(t *testing.T) {
	dataDirectory := t.TempDir()
	directory := filepath.Join(dataDirectory, agentChatBackgroundDir)
	if err := os.MkdirAll(directory, 0o700); err != nil {
		t.Fatal(err)
	}
	name := "agent-chat-background-0123456789abcdef.mp4"
	content := testBackgroundMP4()
	if err := os.WriteFile(filepath.Join(directory, name), content, 0o600); err != nil {
		t.Fatal(err)
	}
	handler := newAgentChatBackgroundHandler(dataDirectory)

	request := httptest.NewRequest(http.MethodGet, agentChatBackgroundURL+name, nil)
	request.Header.Set("Range", "bytes=0-3")
	response := httptest.NewRecorder()
	handler.ServeHTTP(response, request)
	if response.Code != http.StatusPartialContent {
		t.Fatalf("Range 状态码 = %d", response.Code)
	}
	if got := response.Header().Get("Content-Type"); got != "video/mp4" {
		t.Fatalf("视频 Content-Type = %q", got)
	}
	if got := response.Header().Get("Content-Range"); !strings.HasPrefix(got, "bytes 0-3/") {
		t.Fatalf("Content-Range = %q", got)
	}
}

func TestAgentChatBackgroundHandler(t *testing.T) {
	dataDirectory := t.TempDir()
	directory := filepath.Join(dataDirectory, agentChatBackgroundDir)
	if err := os.MkdirAll(directory, 0o700); err != nil {
		t.Fatal(err)
	}
	name := "agent-chat-background-0123456789abcdef.png"
	content := testBackgroundPNG(t, 64)
	if err := os.WriteFile(filepath.Join(directory, name), content, 0o600); err != nil {
		t.Fatal(err)
	}
	handler := newAgentChatBackgroundHandler(dataDirectory)

	request := httptest.NewRequest(http.MethodGet, agentChatBackgroundURL+name, nil)
	response := httptest.NewRecorder()
	handler.ServeHTTP(response, request)
	if response.Code != http.StatusOK {
		t.Fatalf("GET 状态码 = %d", response.Code)
	}
	if got := response.Header().Get("Content-Type"); got != "image/png" {
		t.Fatalf("Content-Type = %q", got)
	}
	if got := response.Header().Get("Cache-Control"); got == "" {
		t.Fatal("缺少缓存头")
	}
	if !bytes.Equal(response.Body.Bytes(), content) {
		t.Fatal("响应内容不一致")
	}

	missing := httptest.NewRecorder()
	handler.ServeHTTP(missing, httptest.NewRequest(http.MethodGet, agentChatBackgroundURL+"agent-chat-background-ffffffffffffffff.png", nil))
	if missing.Code != http.StatusNotFound {
		t.Fatalf("缺失文件状态码 = %d", missing.Code)
	}

	notAllowed := httptest.NewRecorder()
	handler.ServeHTTP(notAllowed, httptest.NewRequest(http.MethodPost, agentChatBackgroundURL+name, nil))
	if notAllowed.Code != http.StatusMethodNotAllowed {
		t.Fatalf("POST 状态码 = %d", notAllowed.Code)
	}

	traversal := httptest.NewRecorder()
	handler.ServeHTTP(traversal, httptest.NewRequest(http.MethodGet, agentChatBackgroundURL+"../"+name, nil))
	if traversal.Code != http.StatusNotFound {
		t.Fatalf("路径穿越状态码 = %d", traversal.Code)
	}
}
