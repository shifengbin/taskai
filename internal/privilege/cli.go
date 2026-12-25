package privilege

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"
)

const (
	helperVersion   = "1.0"
	maxAuthAttempts = 3
	sudoPromptWait  = DefaultPromptTimeout + 15*time.Second
)

const pkexecUsage = `用法: pkexec [--user 用户名] [--] 命令 [参数...]
       taskai-pkexec [--user 用户名] [--] 命令 [参数...]

通过 TaskAI 客户端界面输入系统登录密码，认证后使用 sudo 执行命令。
`

type pkexecOptions struct {
	User    string
	Command []string
	Help    bool
	Version bool
}

// MaybeRunCLI 在进程以 pkexec 或 taskai-pkexec 名称启动时执行授权命令并返回退出码。
func MaybeRunCLI(args []string) (bool, int) {
	if len(args) == 0 {
		return false, 0
	}
	name := strings.TrimSuffix(filepath.Base(strings.ReplaceAll(args[0], `\`, "/")), ".exe")
	if name != PKExecName && name != HelperName {
		return false, 0
	}
	return true, runPKExec(args[1:], os.Stdin, os.Stdout, os.Stderr)
}

// runPKExec 执行 pkexec 兼容命令行流程，返回进程退出码。
func runPKExec(args []string, stdin io.Reader, stdout, stderr io.Writer) int {
	options, err := parsePKExecArgs(args)
	if err != nil {
		fmt.Fprintf(stderr, "taskai-pkexec: %v\n", err)
		return 126
	}
	if options.Help {
		fmt.Fprint(stdout, pkexecUsage)
		return 0
	}
	if options.Version {
		fmt.Fprintf(stdout, "taskai-pkexec %s\n", helperVersion)
		return 0
	}

	sudoPath, err := exec.LookPath("sudo")
	if err != nil {
		fmt.Fprintln(stderr, "taskai-pkexec: 未找到 sudo 命令")
		return 127
	}
	socketPath := strings.TrimSpace(os.Getenv(EnvSocket))
	token := strings.TrimSpace(os.Getenv(EnvToken))
	if socketPath == "" || token == "" {
		fmt.Fprintln(stderr, "taskai-pkexec: 只能在 TaskAI 代理聊天会话中使用该命令")
		return 127
	}
	cwd, _ := os.Getwd()
	request := AuthRequest{
		TaskID:         strings.TrimSpace(os.Getenv(EnvTaskID)),
		AgentSessionID: strings.TrimSpace(os.Getenv(EnvAgentSessionID)),
		Agent:          strings.TrimSpace(os.Getenv(EnvAgentKind)),
		Command:        displayCommand(options.Command[0], options.Command[1:]),
		Cwd:            cwd,
	}
	if code := authorizePrivilege(socketPath, token, request, sudoPath, stderr); code != 0 {
		return code
	}
	return runSudoCommand(sudoPath, options, stdin, stdout, stderr)
}

// parsePKExecArgs 解析 pkexec 常用选项和待执行命令。
func parsePKExecArgs(args []string) (pkexecOptions, error) {
	var options pkexecOptions
	for index := 0; index < len(args); index++ {
		argument := args[index]
		switch {
		case argument == "--help" || argument == "-h":
			options.Help = true
			return options, nil
		case argument == "--version":
			options.Version = true
			return options, nil
		case argument == "--disable-internal-agent":
			continue
		case argument == "--user":
			if index+1 >= len(args) || strings.TrimSpace(args[index+1]) == "" {
				return options, errors.New("--user 需要指定用户名")
			}
			options.User = strings.TrimSpace(args[index+1])
			index++
		case strings.HasPrefix(argument, "--user="):
			options.User = strings.TrimSpace(strings.TrimPrefix(argument, "--user="))
			if options.User == "" {
				return options, errors.New("--user 需要指定用户名")
			}
		case argument == "--":
			options.Command = append(options.Command, args[index+1:]...)
			index = len(args)
		case strings.HasPrefix(argument, "-"):
			return options, fmt.Errorf("不支持的选项: %s", argument)
		default:
			options.Command = append(options.Command, args[index:]...)
			index = len(args)
		}
	}
	if len(options.Command) == 0 {
		return options, errors.New("缺少要执行的命令")
	}
	return options, nil
}

// authorizePrivilege 完成无密码 sudo 检查或通过 TaskAI 界面获取密码并完成 sudo 认证。
func authorizePrivilege(socketPath, token string, request AuthRequest, sudoPath string, stderr io.Writer) int {
	if passwordlessSudo(sudoPath) {
		return 0
	}
	retryMessage := ""
	for attempt := 1; attempt <= maxAuthAttempts; attempt++ {
		request.Error = retryMessage
		response, err := RequestAuthorization(context.Background(), socketPath, token, request, sudoPromptWait)
		if err != nil {
			fmt.Fprintf(stderr, "taskai-pkexec: %v\n", err)
			return 127
		}
		if response.Cancelled {
			if message := strings.TrimSpace(response.Error); message != "" {
				fmt.Fprintf(stderr, "taskai-pkexec: %s\n", message)
			} else {
				fmt.Fprintln(stderr, "taskai-pkexec: 授权已取消")
			}
			return 126
		}
		if message := strings.TrimSpace(response.Error); message != "" {
			fmt.Fprintf(stderr, "taskai-pkexec: %s\n", message)
			return 126
		}
		password := response.Password
		response.Password = ""
		if password == "" {
			fmt.Fprintln(stderr, "taskai-pkexec: 未提供密码")
			return 126
		}
		authErr := sudoAuthenticate(sudoPath, password)
		password = ""
		if authErr == nil {
			return 0
		}
		message := strings.TrimSpace(authErr.Error())
		if sudoPermissionFailure(message) {
			fmt.Fprintf(stderr, "taskai-pkexec: %s\n", message)
			return 126
		}
		if attempt == maxAuthAttempts {
			if message == "" {
				message = "密码认证失败"
			}
			fmt.Fprintf(stderr, "taskai-pkexec: %s\n", message)
			return 126
		}
		retryMessage = "密码错误，请重试"
	}
	return 126
}

// passwordlessSudo 判断当前 sudo 是否无需密码即可使用。
func passwordlessSudo(sudoPath string) bool {
	cmd := exec.Command(sudoPath, "-n", "true")
	cmd.Stdin = nil
	cmd.Stdout = io.Discard
	cmd.Stderr = io.Discard
	return cmd.Run() == nil
}

// sudoAuthenticate 使用 stdin 传递密码并验证 sudo 凭证，不把密码放入参数或环境变量。
func sudoAuthenticate(sudoPath, password string) error {
	cmd := exec.Command(sudoPath, "-S", "-p", "", "-v")
	cmd.Stdin = strings.NewReader(password + "\n")
	cmd.Stdout = io.Discard
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	if err := cmd.Run(); err != nil {
		message := strings.TrimSpace(stderr.String())
		if message == "" {
			message = err.Error()
		}
		return errors.New(message)
	}
	return nil
}

// sudoPermissionFailure 判断 sudo 错误是否不应继续提示输入密码。
func sudoPermissionFailure(message string) bool {
	lower := strings.ToLower(message)
	for _, marker := range []string{
		"sudoers", "not allowed", "not permitted", "may not run sudo", "no tty present", "askpass",
	} {
		if strings.Contains(lower, marker) {
			return true
		}
	}
	return false
}

// runSudoCommand 使用已认证的 sudo 时间戳执行目标命令并透传输入输出。
func runSudoCommand(sudoPath string, options pkexecOptions, stdin io.Reader, stdout, stderr io.Writer) int {
	args := []string{"-n"}
	if user := strings.TrimSpace(options.User); user != "" && user != "root" {
		args = append(args, "-u", user)
	}
	args = append(args, "--")
	args = append(args, options.Command...)
	command := exec.Command(sudoPath, args...)
	command.Stdin = stdin
	command.Stdout = stdout
	command.Stderr = stderr
	command.Env = os.Environ()
	err := command.Run()
	if err == nil {
		return 0
	}
	var exitError *exec.ExitError
	if errors.As(err, &exitError) {
		return exitError.ExitCode()
	}
	fmt.Fprintf(stderr, "taskai-pkexec: 执行命令失败: %v\n", err)
	return 127
}

// displayCommand 生成用于界面展示的命令行文本，不改变实际执行参数。
func displayCommand(program string, args []string) string {
	parts := make([]string, 0, len(args)+1)
	parts = append(parts, shellQuoteArgument(program))
	for _, argument := range args {
		parts = append(parts, shellQuoteArgument(argument))
	}
	return strings.Join(parts, " ")
}

// shellQuoteArgument 为命令展示添加必要引号。
func shellQuoteArgument(value string) string {
	if value == "" {
		return "''"
	}
	for _, char := range value {
		if (char >= 'a' && char <= 'z') || (char >= 'A' && char <= 'Z') || (char >= '0' && char <= '9') {
			continue
		}
		switch char {
		case '_', '-', '.', '/', ':', '@', '%', '+', ',', '=':
			continue
		}
		return "'" + strings.ReplaceAll(value, "'", `'\''`) + "'"
	}
	return value
}
