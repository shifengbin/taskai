package main

import (
	"errors"
	"reflect"
	"strings"
	"sync"
	"testing"
	"time"

	"taskai/internal/settings"
	"taskai/internal/task"
)

func TestStartupPersistsDetectedAgentTaskMenusOnce(t *testing.T) {
	app := newApp(t.TempDir())
	app.agentCommandDetector = func() settings.DetectedAgentCommands {
		return settings.DetectedAgentCommands{Codex: true, Claude: true}
	}
	saveCalls := 0
	app.agentMenuSynchronizer = func(detected settings.DetectedAgentCommands) (settings.Settings, bool, error) {
		current, changed, err := app.repository.MergeDetectedAgentTaskMenuItems(detected)
		if changed {
			saveCalls++
		}
		return current, changed, err
	}

	app.startup(nil)
	app.startup(nil)

	current, err := app.GetSettings()
	if err != nil {
		t.Fatalf("GetSettings() error = %v", err)
	}
	if saveCalls != 1 {
		t.Fatalf("代理菜单设置保存次数 = %d，期望 1", saveCalls)
	}
	want := []settings.TaskMenuItem{
		{ID: settings.TaskMenuItemDetectedCodexID, Kind: settings.TaskMenuItemKindAgentChat, Name: "codex", Agent: settings.AgentKindCodex},
		{ID: settings.TaskMenuItemDetectedClaudeID, Kind: settings.TaskMenuItemKindAgentChat, Name: "claude", Agent: settings.AgentKindClaude},
	}
	if got := current.TaskMenuItems[len(current.TaskMenuItems)-2:]; !reflect.DeepEqual(got, want) {
		t.Fatalf("启动后的代理菜单项 = %#v，期望 %#v", got, want)
	}
}

func TestStartupKeepsSettingsAtomicWhenAgentMenuSaveFails(t *testing.T) {
	app := newApp(t.TempDir())
	app.agentCommandDetector = func() settings.DetectedAgentCommands {
		return settings.DetectedAgentCommands{Codex: true, Claude: true}
	}
	app.agentMenuSynchronizer = func(settings.DetectedAgentCommands) (settings.Settings, bool, error) {
		return settings.Settings{}, false, errors.New("磁盘已满")
	}
	var published string
	app.startupErrorPublisher = func(message string) {
		published = message
	}

	app.startup(nil)

	if !strings.Contains(published, "磁盘已满") {
		t.Fatalf("启动错误通知 = %q，期望包含保存错误", published)
	}
	current, err := app.GetSettings()
	if err != nil {
		t.Fatalf("GetSettings() error = %v", err)
	}
	for _, item := range current.TaskMenuItems {
		if item.ID == settings.TaskMenuItemDetectedCodexID || item.ID == settings.TaskMenuItemDetectedClaudeID {
			t.Fatalf("保存失败后出现部分代理菜单项 = %#v", current.TaskMenuItems)
		}
	}
	if app.ctx != nil {
		t.Fatal("使用 nil 上下文启动后 app.ctx 应保持 nil，但启动必须正常返回")
	}
}

func TestStartupDoesNotSaveUnavailableAgentMenus(t *testing.T) {
	app := newApp(t.TempDir())
	app.agentCommandDetector = func() settings.DetectedAgentCommands {
		return settings.DetectedAgentCommands{}
	}
	saveCalls := 0
	app.agentMenuSynchronizer = func(detected settings.DetectedAgentCommands) (settings.Settings, bool, error) {
		current, changed, err := app.repository.MergeDetectedAgentTaskMenuItems(detected)
		if changed {
			saveCalls++
		}
		return current, changed, err
	}

	app.startup(nil)

	if saveCalls != 0 {
		t.Fatalf("没有检测到代理时保存次数 = %d，期望 0", saveCalls)
	}
}

type recordingTaskCloser struct {
	name  string
	calls *[]string
}

func (closer recordingTaskCloser) CloseTask(string) error {
	*closer.calls = append(*closer.calls, closer.name)
	return nil
}

func TestApplicationTaskCloserClosesAgentsBeforeTerminals(t *testing.T) {
	calls := make([]string, 0, 2)
	closer := applicationTaskCloser{
		agents:    recordingTaskCloser{name: "agent", calls: &calls},
		terminals: recordingTaskCloser{name: "terminal", calls: &calls},
	}
	if err := closer.CloseTask("task-1"); err != nil {
		t.Fatalf("CloseTask() error = %v", err)
	}
	if len(calls) != 2 || calls[0] != "agent" || calls[1] != "terminal" {
		t.Fatalf("关闭顺序 = %#v", calls)
	}
}

func TestExecuteDetectedAgentTaskMenuRejectsChatItemsAsTerminalCommands(t *testing.T) {
	items, changed := settings.MergeDetectedAgentTaskMenuItems(nil, settings.DetectedAgentCommands{Codex: true, Claude: true})
	if !changed {
		t.Fatal("测试准备未生成代理菜单项")
	}
	app := newAppWithoutActiveTaskTemplate(t, t.TempDir())
	configured, err := app.GetSettings()
	if err != nil {
		t.Fatalf("GetSettings() error = %v", err)
	}
	configured.WorkspaceRoot = t.TempDir()
	configured.TaskMenuItems = items
	if _, err := app.SaveSettings(configured); err != nil {
		t.Fatalf("SaveSettings() error = %v", err)
	}
	created, err := app.CreateTask("代理菜单", "", task.DefaultColor)
	if err != nil {
		t.Fatalf("CreateTask() error = %v", err)
	}
	started := startTaskAndWait(t, app, created.ID)

	for _, itemID := range []string{settings.TaskMenuItemDetectedCodexID, settings.TaskMenuItemDetectedClaudeID} {
		if _, err := app.ExecuteTaskMenuCommand(started.ID, itemID, 100, 32); err == nil {
			t.Fatalf("ExecuteTaskMenuCommand(%q) 未拒绝聊天菜单项", itemID)
		}
	}
}

func TestGetSettingsWaitsForStartupAgentMenuSynchronization(t *testing.T) {
	app := newApp(t.TempDir())
	app.startupReady = make(chan struct{})
	started := make(chan struct{})
	release := make(chan struct{})
	var once sync.Once
	app.agentMenuSynchronizer = func(settings.DetectedAgentCommands) (settings.Settings, bool, error) {
		once.Do(func() { close(started) })
		<-release
		data, err := app.repository.Load()
		return data.Settings, false, err
	}

	startupDone := make(chan struct{})
	go func() {
		app.startup(nil)
		close(startupDone)
	}()
	<-started

	settingsResult := make(chan error, 1)
	go func() {
		_, err := app.GetSettings()
		settingsResult <- err
	}()
	select {
	case err := <-settingsResult:
		t.Fatalf("启动同步完成前 GetSettings() 提前返回: %v", err)
	case <-time.After(50 * time.Millisecond):
	}

	close(release)
	select {
	case err := <-settingsResult:
		if err != nil {
			t.Fatalf("GetSettings() error = %v", err)
		}
	case <-time.After(time.Second):
		t.Fatal("启动同步完成后 GetSettings() 未返回")
	}
	select {
	case <-startupDone:
	case <-time.After(time.Second):
		t.Fatal("startup() 未返回")
	}
}

func TestSaveSettingsWaitsForStartupAgentMenuSynchronization(t *testing.T) {
	app := newApp(t.TempDir())
	app.startupReady = make(chan struct{})
	started := make(chan struct{})
	release := make(chan struct{})
	app.agentMenuSynchronizer = func(settings.DetectedAgentCommands) (settings.Settings, bool, error) {
		close(started)
		<-release
		data, err := app.repository.Load()
		return data.Settings, false, err
	}

	go app.startup(nil)
	<-started
	next, err := app.loadSettings()
	if err != nil {
		t.Fatalf("loadSettings() error = %v", err)
	}
	saveResult := make(chan error, 1)
	go func() {
		_, err := app.SaveSettings(next)
		saveResult <- err
	}()
	select {
	case err := <-saveResult:
		t.Fatalf("启动同步完成前 SaveSettings() 提前返回: %v", err)
	case <-time.After(50 * time.Millisecond):
	}
	close(release)
	select {
	case err := <-saveResult:
		if err != nil {
			t.Fatalf("SaveSettings() error = %v", err)
		}
	case <-time.After(time.Second):
		t.Fatal("启动同步完成后 SaveSettings() 未返回")
	}
}
