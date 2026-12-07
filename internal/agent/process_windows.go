//go:build windows

package agent

import (
	"errors"
	"os/exec"
	"path/filepath"
	"strings"
)

func resolveAgentCommand(agent string, arguments []string) (string, []string, error) {
	path, err := exec.LookPath(agent)
	if err != nil {
		return "", nil, errors.New("找不到代理命令 " + agent)
	}
	switch strings.ToLower(filepath.Ext(path)) {
	case ".cmd", ".bat":
		return "cmd.exe", append([]string{"/C", path}, arguments...), nil
	case ".ps1":
		return "powershell.exe", append([]string{"-NoLogo", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", path}, arguments...), nil
	default:
		return path, append([]string(nil), arguments...), nil
	}
}

func configureProcessGroup(*exec.Cmd) {}

func killProcessGroup(cmd *exec.Cmd) error {
	if cmd.Process == nil {
		return nil
	}
	return cmd.Process.Kill()
}

// AgentExecutableName returns the executable name used for display and tests.
func AgentExecutableName(agent string) string {
	return filepath.Base(agent)
}
