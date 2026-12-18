// Package publicorigin 负责远程访问对外地址的校验与 Host/Origin 匹配。
package publicorigin

import (
	"fmt"
	"net"
	"net/url"
	"strconv"
	"strings"
)

const defaultHTTPSPort = "443"

// Normalize 校验并规范化对外访问地址，返回规范地址和用于 Host 匹配的主机模式。
// 支持 https://*.example.com、https://*.cpolar.* 形式的主机名通配符，* 必须是完整标签。
func Normalize(raw string) (string, string, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return "", "", nil
	}
	parsed, err := url.Parse(trimmed)
	if err != nil || !strings.EqualFold(parsed.Scheme, "https") || parsed.Host == "" || parsed.User != nil ||
		parsed.RawQuery != "" || parsed.Fragment != "" || parsed.Opaque != "" {
		return "", "", fmt.Errorf("对外访问地址必须是 https 协议且只能包含域名和端口")
	}
	if parsed.Path != "" && parsed.Path != "/" {
		return "", "", fmt.Errorf("对外访问地址不能包含路径")
	}
	host := parsed.Host
	hostname := parsed.Hostname()
	if strings.Contains(hostname, "*") || strings.Contains(host, "*") {
		host, err = normalizeWildcardHost(hostname, parsed.Port())
		if err != nil {
			return "", "", err
		}
	} else if port := parsed.Port(); port != "" {
		if err := validatePort(port); err != nil {
			return "", "", err
		}
	}
	return "https://" + host, host, nil
}

// IsWildcardHost 判断规范化后的主机模式是否包含通配符标签。
func IsWildcardHost(pattern string) bool {
	return strings.Contains(strings.ToLower(strings.TrimSpace(pattern)), "*")
}

// IsWildcard 判断对外访问地址或主机模式是否使用了通配符。
func IsWildcard(origin string) bool {
	if parsed, err := url.Parse(strings.TrimSpace(origin)); err == nil && parsed.Host != "" {
		return IsWildcardHost(parsed.Host)
	}
	return IsWildcardHost(origin)
}

// MatchesHost 判断请求 Host 是否属于配置的主机模式。
func MatchesHost(pattern, requestHost string) bool {
	pattern = strings.ToLower(strings.TrimSpace(pattern))
	if !IsWildcardHost(pattern) {
		return strings.EqualFold(strings.TrimSpace(requestHost), pattern)
	}
	patternHost, patternPort, ok := splitHostPort(pattern)
	if !ok {
		return false
	}
	patternLabels := strings.Split(patternHost, ".")
	if !isValidWildcardLabels(patternLabels) {
		return false
	}
	requestName, requestPort, ok := splitHostPort(strings.TrimSpace(requestHost))
	if !ok || !samePort(patternPort, requestPort) {
		return false
	}
	requestName = strings.ToLower(requestName)
	if !isHostname(requestName) {
		return false
	}
	return matchHostLabels(patternLabels, strings.Split(requestName, "."))
}

// MatchesOrigin 判断 Origin 请求头是否属于允许的对外访问地址。
func MatchesOrigin(configuredOrigin, configuredHost, requestOrigin string) bool {
	trimmed := strings.TrimSpace(requestOrigin)
	if !IsWildcardHost(configuredHost) {
		return strings.EqualFold(trimmed, configuredOrigin)
	}
	parsed, err := url.Parse(trimmed)
	if err != nil || !strings.EqualFold(parsed.Scheme, "https") || parsed.Host == "" || parsed.User != nil ||
		parsed.Path != "" || parsed.RawQuery != "" || parsed.Fragment != "" || parsed.Opaque != "" {
		return false
	}
	return MatchesHost(configuredHost, parsed.Host)
}

// normalizeWildcardHost 校验通配符主机并返回小写规范化结果。
func normalizeWildcardHost(hostname, port string) (string, error) {
	lower := strings.ToLower(hostname)
	if len(lower) > 253 {
		return "", fmt.Errorf("通配符域名格式不正确，例如 https://*.cpolar.*")
	}
	labels := strings.Split(lower, ".")
	if !isValidWildcardLabels(labels) {
		return "", fmt.Errorf("通配符域名格式不正确，* 必须作为完整标签，例如 https://*.cpolar.*")
	}
	normalized := strings.Join(labels, ".")
	if port != "" {
		if err := validatePort(port); err != nil {
			return "", err
		}
		return normalized + ":" + port, nil
	}
	return normalized, nil
}

// isValidWildcardLabels 校验包含通配符标签的域名，至少保留一个普通标签。
func isValidWildcardLabels(labels []string) bool {
	if len(labels) < 2 {
		return false
	}
	literalCount := 0
	hasWildcard := false
	for _, label := range labels {
		if label == "*" {
			hasWildcard = true
			continue
		}
		if !isDNSLabel(label) {
			return false
		}
		literalCount++
	}
	if !hasWildcard || literalCount == 0 {
		return false
	}
	// 拒绝 *.cn 这类只有一个普通标签且以固定顶级域名结尾的过宽通配符。
	if literalCount == 1 && labels[len(labels)-1] != "*" {
		return false
	}
	return true
}

// matchHostLabels 匹配域名标签：最左侧 * 匹配一个或多个子域名标签，其余 * 只匹配一个标签。
func matchHostLabels(pattern, host []string) bool {
	if len(pattern) == 0 || len(host) == 0 {
		return false
	}
	if pattern[0] == "*" {
		remaining := pattern[1:]
		if len(remaining) == 0 || len(host) < len(remaining)+1 {
			return false
		}
		return matchExactLabels(remaining, host[len(host)-len(remaining):])
	}
	return matchExactLabels(pattern, host)
}

// matchExactLabels 按相同标签数量逐段匹配，* 匹配任意单个标签。
func matchExactLabels(pattern, host []string) bool {
	if len(pattern) != len(host) {
		return false
	}
	for index := range pattern {
		if pattern[index] == "*" {
			continue
		}
		if pattern[index] != host[index] {
			return false
		}
	}
	return true
}

// validatePort 校验端口范围。
func validatePort(port string) error {
	value, err := strconv.Atoi(port)
	if err != nil || value < 1 || value > 65535 {
		return fmt.Errorf("对外访问地址端口无效")
	}
	return nil
}

// splitHostPort 拆分主机与可选端口，拒绝格式错误的 Host。
func splitHostPort(value string) (string, string, bool) {
	if value == "" {
		return "", "", false
	}
	if strings.Contains(value, ":") {
		host, port, err := net.SplitHostPort(value)
		if err != nil || host == "" || validatePort(port) != nil {
			return "", "", false
		}
		return host, port, true
	}
	return value, "", true
}

// samePort 比较端口，未书写端口时按 HTTPS 默认 443 处理。
func samePort(patternPort, requestPort string) bool {
	if patternPort == "" {
		patternPort = defaultHTTPSPort
	}
	if requestPort == "" {
		requestPort = defaultHTTPSPort
	}
	return patternPort == requestPort
}

// isHostname 校验小写 ASCII 主机名，拒绝空标签和非法字符。
func isHostname(value string) bool {
	if value == "" || len(value) > 253 || strings.HasPrefix(value, ".") || strings.HasSuffix(value, ".") || strings.Contains(value, "..") {
		return false
	}
	for _, label := range strings.Split(value, ".") {
		if !isDNSLabel(label) {
			return false
		}
	}
	return true
}

// isDNSLabel 校验单个域名标签。
func isDNSLabel(label string) bool {
	if label == "" || len(label) > 63 {
		return false
	}
	for index := 0; index < len(label); index++ {
		value := label[index]
		if (value >= 'a' && value <= 'z') || (value >= '0' && value <= '9') || value == '-' {
			if value == '-' && (index == 0 || index == len(label)-1) {
				return false
			}
			continue
		}
		return false
	}
	return true
}
