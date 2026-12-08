//go:build !windows

package main

import (
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"taskai/internal/settings"
)

func TestReadUserShellPathReadsPathBlock(t *testing.T) {
	want := filepath.Join(t.TempDir(), "shell-bin")
	shellPath := writeTestShell(t, "#!/bin/sh\n"+
		"printf '\\n%s\\nPATH=%s\\n%s\\n' '"+userShellEnvironmentBeginMarker+"' '"+want+"' '"+userShellEnvironmentEndMarker+"'\n")

	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()
	got, err := readUserShellPath(ctx, shellPath)
	if err != nil {
		t.Fatalf("readUserShellPath() error = %v", err)
	}
	if got != want {
		t.Fatalf("readUserShellPath() = %q，期望 %q", got, want)
	}
}

func TestDiscoverUserShellPathUsesConfiguredShell(t *testing.T) {
	want := filepath.Join(t.TempDir(), "shell-bin")
	shellPath := writeTestShell(t, "#!/bin/sh\n"+
		"printf '\\n%s\\nPATH=%s\\n%s\\n' '"+userShellEnvironmentBeginMarker+"' '"+want+"' '"+userShellEnvironmentEndMarker+"'\n")
	t.Setenv("SHELL", shellPath)

	got, ok := discoverUserShellPath()
	if !ok {
		t.Fatal("discoverUserShellPath() 未读取到 PATH")
	}
	if got != want {
		t.Fatalf("discoverUserShellPath() = %q，期望 %q", got, want)
	}
}

func TestReadUserShellPathRejectsShellWithoutPathBlock(t *testing.T) {
	shellPath := writeTestShell(t, "#!/bin/sh\nprintf 'PATH=/usr/bin\\n'\n")

	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()
	if _, err := readUserShellPath(ctx, shellPath); err == nil {
		t.Fatal("Shell 未输出 PATH 标记块时未返回错误")
	}
}

func TestReadUserShellPathStopsAtTimeout(t *testing.T) {
	shellPath := writeTestShell(t, "#!/bin/sh\nsleep 5\n")

	ctx, cancel := context.WithTimeout(context.Background(), 50*time.Millisecond)
	defer cancel()
	started := time.Now()
	if _, err := readUserShellPath(ctx, shellPath); err == nil {
		t.Fatal("Shell 超时后未返回错误")
	}
	if elapsed := time.Since(started); elapsed > 3*time.Second {
		t.Fatalf("超时返回耗时 = %v，期望不超过 3 秒", elapsed)
	}
}

func writeTestShell(t *testing.T, contents string) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "test-shell")
	if err := os.WriteFile(path, []byte(contents), 0o755); err != nil {
		t.Fatalf("WriteFile(%s) error = %v", path, err)
	}
	return path
}

func TestUserCommandFallbackDirectoriesIncludeCommonMacDirectories(t *testing.T) {
	home := t.TempDir()
	directories := userCommandFallbackDirectories(home)
	for _, expected := range []string{
		filepath.Join(home, ".local", "bin"),
		filepath.Join(home, "bin"),
		"/usr/local/bin",
		"/opt/homebrew/bin",
	} {
		found := false
		for _, directory := range directories {
			if strings.TrimSpace(directory) == expected {
				found = true
				break
			}
		}
		if !found {
			t.Fatalf("回退目录 %#v 缺少 %q", directories, expected)
		}
	}
}

func TestEnsureUserCommandPathFindsAgentInstalledThroughUserShell(t *testing.T) {
	binDirectory := t.TempDir()
	for _, name := range []string{"codex", "node"} {
		path := filepath.Join(binDirectory, name)
		if err := os.WriteFile(path, []byte("#!/bin/sh\nexit 0\n"), 0o755); err != nil {
			t.Fatalf("WriteFile(%s) error = %v", name, err)
		}
	}
	shellPath := writeTestShell(t, "#!/bin/sh\n"+
		"printf '\\n%s\\nPATH=%s\\n%s\\n' '"+userShellEnvironmentBeginMarker+"' '"+binDirectory+"' '"+userShellEnvironmentEndMarker+"'\n")
	t.Setenv("SHELL", shellPath)
	t.Setenv("PATH", "/usr/bin:/bin:/usr/sbin:/sbin")

	ensureUserCommandPath()

	codexPath, err := exec.LookPath("codex")
	if err != nil {
		t.Fatalf("LookPath(codex) error = %v; PATH=%s", err, os.Getenv("PATH"))
	}
	if codexPath != filepath.Join(binDirectory, "codex") {
		t.Fatalf("LookPath(codex) = %q，期望 %q", codexPath, filepath.Join(binDirectory, "codex"))
	}
	if detected := settings.DetectInstalledAgentCommands(); !detected.Codex {
		t.Fatal("代理命令检测未找到 codex")
	}
}
