package main

import (
	"bytes"
	"image"
	"image/color"
	"image/png"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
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

func TestCleanupAgentChatBackgrounds(t *testing.T) {
	dataDirectory := t.TempDir()
	directory := filepath.Join(dataDirectory, agentChatBackgroundDir)
	if err := os.MkdirAll(directory, 0o700); err != nil {
		t.Fatal(err)
	}
	keep := "agent-chat-background-0123456789abcdef.png"
	stale := "agent-chat-background-ffffffffffffffff.png"
	temp := agentChatBackgroundTemp + "123456"
	other := "notes.txt"
	for _, name := range []string{keep, stale, temp, other} {
		if err := os.WriteFile(filepath.Join(directory, name), []byte("x"), 0o600); err != nil {
			t.Fatal(err)
		}
	}

	cleanupAgentChatBackgrounds(dataDirectory, keep)

	for name, want := range map[string]bool{keep: true, stale: false, temp: false, other: true} {
		_, err := os.Stat(filepath.Join(directory, name))
		if want && err != nil {
			t.Fatalf("%s 应保留: %v", name, err)
		}
		if !want && err == nil {
			t.Fatalf("%s 应被清理", name)
		}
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
