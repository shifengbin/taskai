package privilege

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"strings"
	"time"
)

// WriteJSONLine 把单个 JSON 对象写入连接并追加换行。
func WriteJSONLine(writer io.Writer, value any) error {
	payload, err := json.Marshal(value)
	if err != nil {
		return err
	}
	payload = append(payload, '\n')
	_, err = writer.Write(payload)
	return err
}

// ReadJSONLine 从连接读取一条不超过上限的 JSON 消息。
func ReadJSONLine(reader io.Reader, target any) error {
	buffered := bufio.NewReaderSize(io.LimitReader(reader, MaxMessageBytes), 4096)
	line, err := buffered.ReadBytes('\n')
	if err != nil && !errors.Is(err, io.EOF) {
		return err
	}
	line = []byte(strings.TrimSpace(string(line)))
	if len(line) == 0 {
		return io.EOF
	}
	if len(line) >= MaxMessageBytes {
		return errors.New("授权消息过大")
	}
	if err := json.Unmarshal(line, target); err != nil {
		return fmt.Errorf("解析授权消息失败: %w", err)
	}
	return nil
}

// RequestAuthorization 向 TaskAI 本地授权代理发送一次授权请求并等待客户端响应。
func RequestAuthorization(ctx context.Context, socketPath, token string, request AuthRequest, timeout time.Duration) (AuthResponse, error) {
	socketPath = strings.TrimSpace(socketPath)
	if socketPath == "" {
		return AuthResponse{}, errors.New("未配置授权服务地址")
	}
	request.Token = token
	if timeout > 0 {
		var cancel context.CancelFunc
		ctx, cancel = context.WithTimeout(ctx, timeout)
		defer cancel()
	}
	dialer := net.Dialer{Timeout: 10 * time.Second}
	connection, err := dialer.DialContext(ctx, "unix", socketPath)
	if err != nil {
		return AuthResponse{}, fmt.Errorf("连接 TaskAI 授权服务失败: %w", err)
	}
	defer connection.Close()
	if deadline, found := ctx.Deadline(); found {
		_ = connection.SetDeadline(deadline)
	}
	if err := WriteJSONLine(connection, request); err != nil {
		return AuthResponse{}, fmt.Errorf("发送授权请求失败: %w", err)
	}
	var response AuthResponse
	if err := ReadJSONLine(connection, &response); err != nil {
		return AuthResponse{}, fmt.Errorf("读取授权结果失败: %w", err)
	}
	return response, nil
}
