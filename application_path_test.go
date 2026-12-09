package main

import (
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"
)

func TestEnsureUserCommandPathWithUsesUserShellPathFirst(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("USERPROFILE", home)
	appDirectory := filepath.Join(t.TempDir(), "app-bin")
	shellDirectory := filepath.Join(t.TempDir(), "shell-bin")
	t.Setenv("PATH", appDirectory)

	ensureUserCommandPathWith(func() (string, bool) {
		return shellDirectory + string(os.PathListSeparator) + appDirectory, true
	})

	entries := filepath.SplitList(os.Getenv("PATH"))
	if len(entries) < 2 || entries[0] != shellDirectory || entries[1] != appDirectory {
		t.Fatalf("PATH = %#v，期望用户 Shell 目录在前、应用目录随后", entries)
	}
	for _, directory := range []string{
		filepath.Join(home, ".local", "bin"),
		filepath.Join(home, "bin"),
	} {
		if !containsPathDirectory(os.Getenv("PATH"), directory) {
			t.Fatalf("PATH = %q，缺少目录 %q", os.Getenv("PATH"), directory)
		}
	}
}

func TestEnsureUserCommandPathWithFallsBackWhenShellPathUnavailable(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("USERPROFILE", home)
	appDirectory := filepath.Join(t.TempDir(), "app-bin")
	t.Setenv("PATH", appDirectory)

	ensureUserCommandPathWith(func() (string, bool) { return "", false })

	entries := filepath.SplitList(os.Getenv("PATH"))
	want := append([]string{appDirectory}, userCommandFallbackDirectories(home)...)
	if !reflect.DeepEqual(entries, want) {
		t.Fatalf("PATH = %#v，期望 %#v", entries, want)
	}
}

func TestEnsureUserCommandPathWithIgnoresEmptyShellPath(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("USERPROFILE", home)
	appDirectory := filepath.Join(t.TempDir(), "app-bin")
	t.Setenv("PATH", appDirectory)

	ensureUserCommandPathWith(func() (string, bool) { return "   ", true })

	if got := filepath.SplitList(os.Getenv("PATH"))[0]; got != appDirectory {
		t.Fatalf("PATH 首项 = %q，期望保留应用原目录 %q", got, appDirectory)
	}
}

func TestMergePathValuesUsesShellOrderAndDeduplicates(t *testing.T) {
	first := filepath.Join(t.TempDir(), "first")
	second := filepath.Join(t.TempDir(), "second")
	third := filepath.Join(t.TempDir(), "third")
	primary := strings.Join([]string{first, second, "."}, string(os.PathListSeparator))
	secondary := strings.Join([]string{second, third, "relative-bin"}, string(os.PathListSeparator))

	got := mergePathValues(primary, secondary)
	want := strings.Join([]string{first, second, third}, string(os.PathListSeparator))
	if got != want {
		t.Fatalf("mergePathValues() = %q，期望 %q", got, want)
	}
}

func TestAppendPathDirectoriesPreservesExistingEntriesAndAppendsMissing(t *testing.T) {
	existing := filepath.Join(t.TempDir(), "existing")
	homeBin := filepath.Join(t.TempDir(), "bin")
	userBin := filepath.Join(t.TempDir(), ".local", "bin")
	pathValue := existing + string(os.PathListSeparator) + homeBin

	got := appendPathDirectories(pathValue, userBin, homeBin)
	want := pathValue + string(os.PathListSeparator) + userBin
	if got != want {
		t.Fatalf("appendPathDirectories() = %q，期望 %q", got, want)
	}
}

func TestAppendPathDirectoriesHandlesEmptyPath(t *testing.T) {
	first := filepath.Join(t.TempDir(), "first")
	second := filepath.Join(t.TempDir(), "second")
	want := first + string(os.PathListSeparator) + second

	if got := appendPathDirectories("", first, second); got != want {
		t.Fatalf("appendPathDirectories() = %q，期望 %q", got, want)
	}
}

func TestParseUserShellPathIgnoresStartupOutput(t *testing.T) {
	want := filepath.Join(t.TempDir(), "shell-bin") + string(os.PathListSeparator) + "/usr/bin"
	output := "welcome\n" +
		userShellEnvironmentBeginMarker + "\n" +
		"PATH=" + want + "\n" +
		userShellEnvironmentEndMarker + "\n"

	got, err := parseUserShellPath(output)
	if err != nil {
		t.Fatalf("parseUserShellPath() error = %v", err)
	}
	if got != want {
		t.Fatalf("parseUserShellPath() = %q，期望 %q", got, want)
	}
}

func TestParseUserShellPathRejectsMissingMarker(t *testing.T) {
	if _, err := parseUserShellPath("PATH=/usr/bin\n"); err == nil {
		t.Fatal("缺少环境变量标记时未返回错误")
	}
}

func TestParseUserShellPathRejectsMissingPath(t *testing.T) {
	output := userShellEnvironmentBeginMarker + "\n\n" + userShellEnvironmentEndMarker + "\n"
	if _, err := parseUserShellPath(output); err == nil {
		t.Fatal("Shell 返回空 PATH 时未返回错误")
	}
}

func TestWaitForUserCommandPathReturnsImmediatelyWithoutDiscovery(t *testing.T) {
	previous := userCommandPathReady
	userCommandPathReady = nil
	t.Cleanup(func() { userCommandPathReady = previous })

	started := time.Now()
	waitForUserCommandPath(time.Second)
	if elapsed := time.Since(started); elapsed > 100*time.Millisecond {
		t.Fatalf("未启动 Shell 读取时等待了 %v，期望立即返回", elapsed)
	}
}

func TestWaitForUserCommandPathReturnsWhenReady(t *testing.T) {
	ready := make(chan struct{})
	previous := userCommandPathReady
	userCommandPathReady = ready
	t.Cleanup(func() { userCommandPathReady = previous })
	close(ready)

	started := time.Now()
	waitForUserCommandPath(time.Second)
	if elapsed := time.Since(started); elapsed > 100*time.Millisecond {
		t.Fatalf("PATH 已就绪时等待了 %v，期望立即返回", elapsed)
	}
}

func TestWaitForUserCommandPathStopsAtTimeout(t *testing.T) {
	previous := userCommandPathReady
	userCommandPathReady = make(chan struct{})
	t.Cleanup(func() { userCommandPathReady = previous })

	started := time.Now()
	waitForUserCommandPath(50 * time.Millisecond)
	elapsed := time.Since(started)
	if elapsed < 40*time.Millisecond || elapsed > time.Second {
		t.Fatalf("等待耗时 = %v，期望约 50 毫秒", elapsed)
	}
}

func containsPathDirectory(pathValue, directory string) bool {
	for _, entry := range filepath.SplitList(pathValue) {
		if filepath.Clean(entry) == filepath.Clean(directory) {
			return true
		}
	}
	return false
}
