package remote

import "fmt"

// Error 带有 HTTP 状态码和错误码，供远程接口直接映射为响应。
type Error struct {
	Status  int
	Code    string
	Message string
}

// Error 返回可直接展示给用户的中文消息。
func (err *Error) Error() string {
	return err.Message
}

// NewError 创建一个带状态码的远程接口错误。
func NewError(status int, code, message string) *Error {
	return &Error{Status: status, Code: code, Message: message}
}

// Errorf 创建一个带格式化消息的远程接口错误。
func Errorf(status int, code, format string, args ...any) *Error {
	return &Error{Status: status, Code: code, Message: fmt.Sprintf(format, args...)}
}

// AsError 把普通错误转换为远程接口错误，已经是远程错误的保持原样。
func AsError(err error) *Error {
	if err == nil {
		return nil
	}
	if remoteErr, ok := err.(*Error); ok {
		return remoteErr
	}
	return NewError(400, "business_error", err.Error())
}
