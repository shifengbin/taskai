package main

import (
	"os"
	"path/filepath"
	"strings"
)

// ensureUserCommandPath 补充桌面启动时常见的用户命令目录，避免应用与终端使用不同的 PATH。
func ensureUserCommandPath() {
	home, err := os.UserHomeDir()
	if err != nil {
		return
	}
	current := os.Getenv("PATH")
	updated := appendPathDirectories(
		current,
		filepath.Join(home, ".local", "bin"),
		filepath.Join(home, "bin"),
	)
	if updated != current {
		_ = os.Setenv("PATH", updated)
	}
}

// appendPathDirectories 将尚未存在的目录追加到 PATH 末尾，保留已有命令的优先级。
func appendPathDirectories(pathValue string, directories ...string) string {
	entries := filepath.SplitList(pathValue)
	seen := make(map[string]bool, len(entries)+len(directories))
	for _, entry := range entries {
		seen[filepath.Clean(entry)] = true
	}
	for _, directory := range directories {
		cleaned := filepath.Clean(directory)
		if cleaned == "." || seen[cleaned] {
			continue
		}
		entries = append(entries, cleaned)
		seen[cleaned] = true
	}
	return strings.Join(entries, string(os.PathListSeparator))
}
