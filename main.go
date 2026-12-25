package main

import (
	"crypto/sha256"
	"embed"
	"encoding/hex"
	"os"

	"github.com/wailsapp/wails/v2/pkg/options"
	"github.com/wailsapp/wails/v2/pkg/options/assetserver"
	"github.com/wailsapp/wails/v2/pkg/options/mac"

	"taskai/internal/desktopapi"
	"taskai/internal/privilege"
)

//go:embed all:frontend/dist
var assets embed.FS

const taskAISingleInstanceID = "com.taskai.desktop"

func main() {
	if handled, code := privilege.MaybeRunCLI(os.Args); handled {
		os.Exit(code)
	}
	pathReady := make(chan struct{})
	userCommandPathReady = pathReady
	go func() {
		defer close(pathReady)
		ensureUserCommandPath()
	}()
	if err := runApplication(); err != nil {
		println("Error:", err.Error())
	}
}

func resolveApplicationDataDirectory(coordinationDirectory string, resolve func() string) (string, *applicationInstanceLock, error) {
	instanceLock, err := acquireApplicationInstanceLock(coordinationDirectory)
	if err != nil {
		return "", nil, err
	}
	return resolve(), instanceLock, nil
}

func applicationOptions(app *App, dataDirectory string) *options.App {
	return &options.App{
		Title:  "taskai",
		Width:  1024,
		Height: 768,
		AssetServer: &assetserver.Options{
			Assets:  assets,
			Handler: desktopapi.NewAgentChatBackgroundHandler(dataDirectory),
		},
		BackgroundColour: &options.RGBA{R: 248, G: 250, B: 252, A: 1},
		SingleInstanceLock: &options.SingleInstanceLock{
			UniqueId: applicationSingleInstanceID(dataDirectory),
		},
		DragAndDrop: &options.DragAndDrop{
			EnableFileDrop: true,
		},
		// Wails 只在 Mac 选项非空时启用 macOS 绿色缩放按钮，缺少该选项会让窗口无法最大化或全屏。
		Mac:           &mac.Options{TitleBar: mac.TitleBarDefault()},
		OnStartup:     app.startup,
		OnShutdown:    app.shutdown,
		OnBeforeClose: app.beforeClose,
		Bind: []interface{}{
			app,
		},
	}
}

func applicationSingleInstanceID(dataDirectory string) string {
	digest := sha256.Sum256([]byte(dataDirectory))
	return taskAISingleInstanceID + "." + hex.EncodeToString(digest[:8])
}
