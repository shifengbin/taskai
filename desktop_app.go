package main

import (
	"context"
	"sync"

	"github.com/wailsapp/wails/v2/pkg/runtime"

	"taskai/internal/appdata"
	"taskai/internal/desktopapi"
)

// App 是 Wails 的薄适配层：业务编排在 internal/desktopapi，这里只负责
// 把 Wails 的窗口、对话框和事件能力注入进去。
type App struct {
	*desktopapi.App

	ctxMu sync.RWMutex
	ctx   context.Context
}

func newApp(dataDirectory string) *App {
	app := &App{}
	app.App = desktopapi.NewApp(dataDirectory, desktopapi.Options{
		Version: appVersion,
		EventPublisher: func(name string, payload any) {
			if ctx := app.context(); ctx != nil {
				runtime.EventsEmit(ctx, name, payload)
			}
		},
		SelectDirectory: func(ctx context.Context) (string, error) {
			return runtime.OpenDirectoryDialog(ctx, runtime.OpenDialogOptions{Title: "选择任务目录"})
		},
		SelectAgentAttachments: func(ctx context.Context) ([]string, error) {
			return runtime.OpenMultipleFilesDialog(ctx, runtime.OpenDialogOptions{Title: "选择代理聊天附件"})
		},
		SelectBackgroundFile: func(ctx context.Context) (string, error) {
			return runtime.OpenFileDialog(ctx, runtime.OpenDialogOptions{
				Title:   "选择聊天代理背景图片或视频",
				Filters: []runtime.FileFilter{{DisplayName: "图片或视频", Pattern: "*.png;*.jpg;*.jpeg;*.webp;*.gif;*.mp4;*.webm"}},
			})
		},
		SaveFile: func(ctx context.Context, defaultFilename string) (string, error) {
			return runtime.SaveFileDialog(ctx, runtime.SaveDialogOptions{
				Title:           "保存文件",
				DefaultFilename: defaultFilename,
			})
		},
		WindowMaximise:    runtime.WindowMaximise,
		WindowIsMaximised: runtime.WindowIsMaximised,
		PrepareStartup: func() {
			waitForUserCommandPath(userShellPathWaitTimeout)
		},
	})
	return app
}

func (app *App) startup(ctx context.Context) {
	app.ctxMu.Lock()
	app.ctx = ctx
	app.ctxMu.Unlock()
	desktopapi.RunStartup(app.App, ctx)
}

func (app *App) shutdown(ctx context.Context) {
	desktopapi.RunShutdown(app.App, ctx)
}

func (app *App) beforeClose(ctx context.Context) bool {
	return desktopapi.ShouldClose(app.App, ctx)
}

func (app *App) context() context.Context {
	app.ctxMu.RLock()
	defer app.ctxMu.RUnlock()
	return app.ctx
}

func defaultDataDirectory() string {
	return appdata.DefaultDirectory()
}
