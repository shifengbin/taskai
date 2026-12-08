//go:build !windows

package main

import (
	"context"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"
)

const userShellPathTimeout = 5 * time.Second

func discoverUserShellPath() (string, bool) {
	shellPath := resolveUserShell()
	if shellPath == "" {
		return "", false
	}

	ctx, cancel := context.WithTimeout(context.Background(), userShellPathTimeout)
	defer cancel()
	pathValue, err := readUserShellPath(ctx, shellPath)
	if err != nil {
		return "", false
	}
	return pathValue, true
}

func resolveUserShell() string {
	if value := strings.TrimSpace(os.Getenv("SHELL")); value != "" {
		if path, err := exec.LookPath(value); err == nil {
			return path
		}
	}
	for _, candidate := range []string{"/bin/zsh", "/bin/bash", "/bin/sh"} {
		info, err := os.Stat(candidate)
		if err == nil && !info.IsDir() {
			return candidate
		}
	}
	return ""
}

// readUserShellPath 用交互式 Shell 读取配置后的 PATH。
// 交互模式会读取 .zshrc、.bashrc 等文件，这是用户添加 node、codex 等命令目录的常见位置。
// 不叠加登录模式，因为部分 Shell 配置会在登录文件里再次加载交互文件，导致重复执行和明显变慢。
func readUserShellPath(ctx context.Context, shellPath string) (string, error) {
	script := userShellPathScript(shellPath)
	cmd := exec.CommandContext(ctx, shellPath, "-i", "-c", script)
	cmd.Env = append(os.Environ(), "TERM=dumb")
	output, err := os.CreateTemp("", "taskai-shell-path-*.out")
	if err != nil {
		return "", err
	}
	outputPath := output.Name()
	defer os.Remove(outputPath)
	cmd.Stdout = output
	cmd.Stderr = nil
	runErr := cmd.Run()
	_ = output.Close()
	contents, readErr := os.ReadFile(outputPath)
	if readErr != nil {
		return "", readErr
	}
	if runErr != nil {
		if errors.Is(ctx.Err(), context.DeadlineExceeded) {
			return "", ctx.Err()
		}
		return "", runErr
	}
	return parseUserShellPath(string(contents))
}

// userShellPathScript 只输出 PATH，避免把用户环境中的其他变量写入临时文件。
func userShellPathScript(shellPath string) string {
	readPath := `"$PATH"`
	if strings.EqualFold(filepath.Base(shellPath), "fish") {
		readPath = `(string join : $PATH)`
	}
	return "printf '\\n" + userShellEnvironmentBeginMarker + "\\nPATH=%s\\n" + userShellEnvironmentEndMarker + "\\n' " + readPath
}

func userCommandFallbackDirectories(home string) []string {
	return []string{
		filepath.Join(home, ".local", "bin"),
		filepath.Join(home, "bin"),
		"/usr/local/bin",
		"/opt/homebrew/bin",
	}
}
