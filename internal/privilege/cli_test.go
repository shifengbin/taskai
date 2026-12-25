package privilege

import (
	"bytes"
	"context"
	"fmt"
	"net"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
)

// testBroker 提供最小 Unix socket 服务，记录授权请求并按顺序返回响应。
type testBroker struct {
	socketPath string
	token      string
	mu         sync.Mutex
	requests   []AuthRequest
	responses  []AuthResponse
}

func startTestBroker(t *testing.T, responses ...AuthResponse) *testBroker {
	t.Helper()
	socketPath := filepath.Join(t.TempDir(), "privilege.sock")
	listener, err := net.Listen("unix", socketPath)
	if err != nil {
		t.Fatalf("Listen() error = %v", err)
	}
	broker := &testBroker{socketPath: socketPath, token: "test-token", responses: responses}
	t.Cleanup(func() { _ = listener.Close() })
	go func() {
		for {
			connection, err := listener.Accept()
			if err != nil {
				return
			}
			go func(conn net.Conn) {
				defer conn.Close()
				var request AuthRequest
				if err := ReadJSONLine(conn, &request); err != nil {
					return
				}
				broker.mu.Lock()
				broker.requests = append(broker.requests, request)
				index := len(broker.requests) - 1
				response := AuthResponse{Cancelled: true}
				if index < len(broker.responses) {
					response = broker.responses[index]
				}
				broker.mu.Unlock()
				_ = WriteJSONLine(conn, response)
			}(connection)
		}
	}()
	return broker
}

func (broker *testBroker) recordedRequests() []AuthRequest {
	broker.mu.Lock()
	defer broker.mu.Unlock()
	return append([]AuthRequest(nil), broker.requests...)
}

func installFakeSudo(t *testing.T) string {
	t.Helper()
	directory := t.TempDir()
	script := `#!/bin/sh
if [ "$1" = "-n" ] && [ "$2" = "true" ] && [ "$#" -eq 2 ]; then
  if [ "${FAKE_SUDO_NOPASSWD:-}" = "1" ]; then exit 0; fi
  echo "sudo: a password is required" >&2
  exit 1
fi
if [ "$1" = "-S" ]; then
  for arg in "$@"; do
    if [ "$arg" = "-v" ]; then
      IFS= read -r pass || exit 1
      if [ "$pass" = "secret" ]; then exit 0; fi
      echo "Sorry, try again." >&2
      exit 1
    fi
  done
  exit 1
fi
if [ "$1" = "-n" ]; then
  shift
  if [ "$1" = "-u" ]; then shift; shift; fi
  if [ "$1" = "--" ]; then shift; fi
  printf 'ran:%s\n' "$*"
  exit "${FAKE_SUDO_EXIT:-0}"
fi
exit 1
`
	sudoPath := filepath.Join(directory, "sudo")
	if err := os.WriteFile(sudoPath, []byte(script), 0o755); err != nil {
		t.Fatalf("WriteFile(sudo) error = %v", err)
	}
	t.Setenv("PATH", directory+string(os.PathListSeparator)+os.Getenv("PATH"))
	return directory
}

func configurePrivilegeEnv(t *testing.T, socketPath, token string) {
	t.Helper()
	t.Setenv(EnvSocket, socketPath)
	t.Setenv(EnvToken, token)
	t.Setenv(EnvTaskID, "task-1")
	t.Setenv(EnvAgentSessionID, "session-1")
	t.Setenv(EnvAgentKind, "claude")
}

func TestPKExecAuthorizesAndRunsCommandWithoutLeakingPassword(t *testing.T) {
	installFakeSudo(t)
	broker := startTestBroker(t, AuthResponse{Password: "secret"})
	configurePrivilegeEnv(t, broker.socketPath, broker.token)

	var stdout, stderr bytes.Buffer
	code := runPKExec([]string{"--user", "alice", "echo", "hello"}, strings.NewReader(""), &stdout, &stderr)
	if code != 0 {
		t.Fatalf("runPKExec() code = %d, stderr = %q", code, stderr.String())
	}
	if got := strings.TrimSpace(stdout.String()); got != "ran:echo hello" {
		t.Fatalf("命令输出 = %q", got)
	}
	if strings.Contains(stdout.String(), "secret") || strings.Contains(stderr.String(), "secret") {
		t.Fatal("密码不应出现在命令输出或错误输出中")
	}
	requests := broker.recordedRequests()
	if len(requests) != 1 {
		t.Fatalf("授权请求次数 = %d，期望 1", len(requests))
	}
	request := requests[0]
	if request.Token != broker.token || request.TaskID != "task-1" || request.AgentSessionID != "session-1" || request.Agent != "claude" || request.Command != "echo hello" {
		t.Fatalf("授权请求 = %#v", request)
	}
}

func TestPKExecRetriesAfterWrongPassword(t *testing.T) {
	installFakeSudo(t)
	broker := startTestBroker(t, AuthResponse{Password: "wrong"}, AuthResponse{Password: "secret"})
	configurePrivilegeEnv(t, broker.socketPath, broker.token)

	var stdout, stderr bytes.Buffer
	code := runPKExec([]string{"whoami"}, strings.NewReader(""), &stdout, &stderr)
	if code != 0 {
		t.Fatalf("runPKExec() code = %d, stderr = %q", code, stderr.String())
	}
	requests := broker.recordedRequests()
	if len(requests) != 2 || requests[1].Error != "密码错误，请重试" {
		t.Fatalf("重试授权请求 = %#v", requests)
	}
	if strings.Contains(fmt.Sprintf("%#v", requests), "wrong") || strings.Contains(fmt.Sprintf("%#v", requests), "secret") {
		t.Fatal("授权请求不应携带密码")
	}
}

func TestPKExecCancelReturnsFailure(t *testing.T) {
	installFakeSudo(t)
	broker := startTestBroker(t, AuthResponse{Cancelled: true})
	configurePrivilegeEnv(t, broker.socketPath, broker.token)

	var stdout, stderr bytes.Buffer
	code := runPKExec([]string{"whoami"}, strings.NewReader(""), &stdout, &stderr)
	if code != 126 || !strings.Contains(stderr.String(), "授权已取消") {
		t.Fatalf("取消结果 code = %d, stderr = %q", code, stderr.String())
	}
}

func TestPKExecUsesPasswordlessSudoWithoutPrompt(t *testing.T) {
	installFakeSudo(t)
	t.Setenv("FAKE_SUDO_NOPASSWD", "1")
	broker := startTestBroker(t)
	configurePrivilegeEnv(t, broker.socketPath, broker.token)

	var stdout, stderr bytes.Buffer
	code := runPKExec([]string{"whoami"}, strings.NewReader(""), &stdout, &stderr)
	if code != 0 || strings.TrimSpace(stdout.String()) != "ran:whoami" {
		t.Fatalf("无密码 sudo 结果 code = %d stdout = %q stderr = %q", code, stdout.String(), stderr.String())
	}
	if requests := broker.recordedRequests(); len(requests) != 0 {
		t.Fatalf("无密码 sudo 不应请求界面授权: %#v", requests)
	}
}

func TestPKExecRequiresTaskAIEnvironment(t *testing.T) {
	installFakeSudo(t)
	t.Setenv(EnvSocket, "")
	t.Setenv(EnvToken, "")
	var stdout, stderr bytes.Buffer
	code := runPKExec([]string{"whoami"}, strings.NewReader(""), &stdout, &stderr)
	if code != 127 || !strings.Contains(stderr.String(), "TaskAI 代理聊天会话") {
		t.Fatalf("缺少环境结果 code = %d stderr = %q", code, stderr.String())
	}
}

func TestPKExecParseOptions(t *testing.T) {
	options, err := parsePKExecArgs([]string{"--disable-internal-agent", "--user=alice", "--", "echo", "-n"})
	if err != nil {
		t.Fatalf("parsePKExecArgs() error = %v", err)
	}
	if options.User != "alice" || strings.Join(options.Command, " ") != "echo -n" {
		t.Fatalf("解析结果 = %#v", options)
	}
	if _, err := parsePKExecArgs([]string{"--unknown", "echo"}); err == nil {
		t.Fatal("未知选项应返回错误")
	}
	if options, err := parsePKExecArgs([]string{"--version"}); err != nil || !options.Version {
		t.Fatalf("--version 解析结果 = %#v / %v", options, err)
	}
	handled, _ := MaybeRunCLI([]string{"taskai"})
	if handled {
		t.Fatal("普通应用启动不应进入授权命令模式")
	}
}

func TestRequestAuthorizationTimeout(t *testing.T) {
	directory := t.TempDir()
	socketPath := filepath.Join(directory, "slow.sock")
	listener, err := net.Listen("unix", socketPath)
	if err != nil {
		t.Fatalf("Listen() error = %v", err)
	}
	defer listener.Close()
	go func() {
		connection, err := listener.Accept()
		if err == nil {
			defer connection.Close()
			time.Sleep(200 * time.Millisecond)
		}
	}()
	start := time.Now()
	_, err = RequestAuthorization(context.Background(), socketPath, "token", AuthRequest{Command: "whoami"}, 50*time.Millisecond)
	if err == nil {
		t.Fatal("超时应返回错误")
	}
	if time.Since(start) > time.Second {
		t.Fatalf("超时耗时过长: %v", time.Since(start))
	}
}
