package agent

import (
	"bufio"
	"fmt"
	"io"
	"os"
	"os/exec"

	"taskai/internal/backgroundprocess"
)

type process struct {
	cmd    *exec.Cmd
	stdin  io.WriteCloser
	stdout *bufio.Reader
	stderr *bufio.Reader
}

func startAgentProcess(command, directory string, arguments []string, environment []string) (*process, error) {
	command, arguments, err := resolveAgentCommand(command, arguments)
	if err != nil {
		return nil, err
	}
	cmd := exec.Command(command, arguments...)
	cmd.Dir = directory
	cmd.Env = append(os.Environ(), environment...)
	backgroundprocess.Configure(cmd)
	configureProcessGroup(cmd)

	stdin, err := cmd.StdinPipe()
	if err != nil {
		return nil, fmt.Errorf("创建代理标准输入失败: %w", err)
	}
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		_ = stdin.Close()
		return nil, fmt.Errorf("创建代理标准输出失败: %w", err)
	}
	stderr, err := cmd.StderrPipe()
	if err != nil {
		_ = stdin.Close()
		_ = stdout.Close()
		return nil, fmt.Errorf("创建代理标准错误失败: %w", err)
	}
	if err := cmd.Start(); err != nil {
		_ = stdin.Close()
		_ = stdout.Close()
		_ = stderr.Close()
		return nil, fmt.Errorf("启动代理进程失败: %w", err)
	}
	return &process{
		cmd:    cmd,
		stdin:  stdin,
		stdout: bufio.NewReaderSize(stdout, 64*1024),
		stderr: bufio.NewReaderSize(stderr, 16*1024),
	}, nil
}

func (current *process) closeStdin() error {
	if current.stdin == nil {
		return nil
	}
	return current.stdin.Close()
}

func (current *process) kill() error {
	if current.cmd == nil || current.cmd.Process == nil {
		return nil
	}
	return killProcessGroup(current.cmd)
}
