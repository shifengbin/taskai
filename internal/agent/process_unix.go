//go:build !windows

package agent

import (
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"syscall"
)

func resolveAgentCommand(agent string, arguments []string) (string, []string, error) {
	path, err := exec.LookPath(agent)
	if err != nil {
		return "", nil, errors.New("找不到代理命令 " + agent)
	}
	return path, append([]string(nil), arguments...), nil
}

func configureProcessGroup(cmd *exec.Cmd) {
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
}

func killProcessGroup(cmd *exec.Cmd) error {
	if err := syscall.Kill(-cmd.Process.Pid, syscall.SIGKILL); err != nil && !errors.Is(err, os.ErrProcessDone) {
		return cmd.Process.Kill()
	}
	return nil
}

// AgentExecutableName returns the executable name used for display and tests.
func AgentExecutableName(agent string) string {
	return filepath.Base(agent)
}
