package main

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"time"
)

const (
	userShellEnvironmentBeginMarker = "__TASKAI_ENV_BEGIN__"
	userShellEnvironmentEndMarker   = "__TASKAI_ENV_END__"
	userShellPathWaitTimeout        = 6 * time.Second
)

// userCommandPathReady 在应用启动时由后台 Shell 读取完成后关闭。
// 菜单同步等待它，避免在 PATH 尚未补齐时误判代理未安装。
var userCommandPathReady <-chan struct{}

// ensureUserCommandPath 让桌面启动的应用获得与用户终端一致的命令查找路径。
// 桌面启动器通常只提供系统目录，用户通过 Shell 配置安装的 codex、node 等命令不在其中。
func ensureUserCommandPath() {
	ensureUserCommandPathWith(discoverUserShellPath)
}

func waitForUserCommandPath(timeout time.Duration) {
	if userCommandPathReady == nil {
		return
	}
	timer := time.NewTimer(timeout)
	defer timer.Stop()
	select {
	case <-userCommandPathReady:
	case <-timer.C:
	}
}

func ensureUserCommandPathWith(discover func() (string, bool)) {
	home, err := os.UserHomeDir()
	if err != nil {
		home = ""
	}
	current := os.Getenv("PATH")
	updated := current
	if shellPath, ok := discover(); ok && strings.TrimSpace(shellPath) != "" {
		updated = mergePathValues(shellPath, current)
	}
	updated = appendPathDirectories(updated, userCommandFallbackDirectories(home)...)
	if updated != current {
		_ = os.Setenv("PATH", updated)
	}
}

// parseUserShellPath 从 Shell 输出中读取 PATH。Shell 配置可能先打印提示或警告，
// 因此只接受标记之间的内容。
func parseUserShellPath(output string) (string, error) {
	begin := strings.LastIndex(output, userShellEnvironmentBeginMarker)
	if begin < 0 {
		return "", errors.New("用户 Shell 未返回 PATH")
	}
	content := output[begin+len(userShellEnvironmentBeginMarker):]
	if end := strings.Index(content, userShellEnvironmentEndMarker); end >= 0 {
		content = content[:end]
	}
	for _, line := range strings.Split(content, "\n") {
		line = strings.TrimSuffix(line, "\r")
		if !strings.HasPrefix(line, "PATH=") {
			continue
		}
		value := strings.TrimPrefix(line, "PATH=")
		if value != "" {
			return value, nil
		}
	}
	return "", errors.New("用户 Shell 返回的 PATH 为空")
}

// mergePathValues 把用户 Shell 的 PATH 放在前面，再补充应用已有目录。
// 这样应用中的命令优先级与用户终端一致，同时保留桌面启动环境提供的目录。
func mergePathValues(primary, secondary string) string {
	entries := make([]string, 0)
	seen := make(map[string]bool)
	for _, pathValue := range []string{primary, secondary} {
		for _, entry := range filepath.SplitList(pathValue) {
			cleaned, ok := cleanPathEntry(entry)
			if !ok || seen[cleaned] {
				continue
			}
			seen[cleaned] = true
			entries = append(entries, cleaned)
		}
	}
	return strings.Join(entries, string(os.PathListSeparator))
}

// appendPathDirectories 将尚未存在的目录追加到 PATH 末尾，保留已有命令的优先级。
func appendPathDirectories(pathValue string, directories ...string) string {
	entries := make([]string, 0)
	seen := make(map[string]bool)
	for _, entry := range filepath.SplitList(pathValue) {
		cleaned, ok := cleanPathEntry(entry)
		if !ok || seen[cleaned] {
			continue
		}
		seen[cleaned] = true
		entries = append(entries, cleaned)
	}
	for _, directory := range directories {
		cleaned, ok := cleanPathEntry(directory)
		if !ok || seen[cleaned] {
			continue
		}
		seen[cleaned] = true
		entries = append(entries, cleaned)
	}
	return strings.Join(entries, string(os.PathListSeparator))
}

func cleanPathEntry(entry string) (string, bool) {
	trimmed := strings.TrimSpace(entry)
	if trimmed == "" {
		return "", false
	}
	cleaned := filepath.Clean(trimmed)
	if cleaned == "." || !filepath.IsAbs(cleaned) {
		return "", false
	}
	return cleaned, true
}
