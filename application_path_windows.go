//go:build windows

package main

import "path/filepath"

// discoverUserShellPath 在 Windows 使用系统继承的命令查找路径，不执行 Unix Shell 配置。
func discoverUserShellPath() (string, bool) {
	return "", false
}

func userCommandFallbackDirectories(home string) []string {
	return []string{
		filepath.Join(home, ".local", "bin"),
		filepath.Join(home, "bin"),
	}
}
