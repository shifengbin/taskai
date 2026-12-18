package remote

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha1"
	"crypto/subtle"
	"encoding/base32"
	"encoding/base64"
	"encoding/binary"
	"fmt"
	"net/url"
	"strings"
	"time"

	qrcode "github.com/skip2/go-qrcode"
)

const (
	totpSecretBytes = 20
	totpPeriod      = 30
	totpDigits      = 6
	totpSkewSteps   = 1
	totpIssuer      = "TaskAI"
	totpAccount     = "admin"
)

// TOTPRecord 保存 TOTP 密钥和最后成功使用的时间步，用于防重放。
type TOTPRecord struct {
	Secret   string `json:"secret"`
	LastStep int64  `json:"lastStep"`
}

// TOTPBinding 是开始绑定 TOTP 时返回给 PC 设置页面的信息。
type TOTPBinding struct {
	Secret    string `json:"secret"`
	URI       string `json:"uri"`
	QRDataURL string `json:"qrDataUrl"`
}

// generateTOTPSecret 生成 160 位随机 TOTP 密钥。
func generateTOTPSecret() ([]byte, error) {
	secret := make([]byte, totpSecretBytes)
	if _, err := rand.Read(secret); err != nil {
		return nil, fmt.Errorf("生成 TOTP 密钥失败: %w", err)
	}
	return secret, nil
}

// encodeTOTPSecret 把密钥编码为验证器可识别的无填充 Base32 文本。
func encodeTOTPSecret(secret []byte) string {
	return base32.StdEncoding.WithPadding(base32.NoPadding).EncodeToString(secret)
}

// decodeTOTPSecret 解析存储的 Base32 密钥，兼容带填充与不带填充的写法。
func decodeTOTPSecret(encoded string) ([]byte, error) {
	normalized := strings.ToUpper(strings.TrimSpace(encoded))
	normalized = strings.TrimRight(normalized, "=")
	if normalized == "" {
		return nil, fmt.Errorf("TOTP 密钥为空")
	}
	secret, err := base32.StdEncoding.WithPadding(base32.NoPadding).DecodeString(normalized)
	if err != nil {
		return nil, fmt.Errorf("TOTP 密钥格式不正确: %w", err)
	}
	return secret, nil
}

// totpCodeAtStep 按 RFC 6238 计算指定时间步的 6 位验证码。
func totpCodeAtStep(secret []byte, step int64) string {
	counter := make([]byte, 8)
	binary.BigEndian.PutUint64(counter, uint64(step))
	mac := hmac.New(sha1.New, secret)
	_, _ = mac.Write(counter)
	sum := mac.Sum(nil)
	offset := sum[len(sum)-1] & 0x0f
	binaryCode := (int(sum[offset])&0x7f)<<24 |
		(int(sum[offset+1])&0xff)<<16 |
		(int(sum[offset+2])&0xff)<<8 |
		(int(sum[offset+3]) & 0xff)
	return fmt.Sprintf("%06d", binaryCode%1000000)
}

// totpStepAt 返回给定时间对应的时间步。
func totpStepAt(now time.Time) int64 {
	return now.Unix() / totpPeriod
}

// matchTOTPStep 在允许的时间窗内查找验证码匹配的时间步，返回是否匹配及匹配步。
func matchTOTPStep(secret []byte, code string, now time.Time) (bool, int64) {
	code = strings.TrimSpace(code)
	if len(code) != totpDigits {
		return false, 0
	}
	for _, char := range code {
		if char < '0' || char > '9' {
			return false, 0
		}
	}
	currentStep := totpStepAt(now)
	for delta := int64(-totpSkewSteps); delta <= totpSkewSteps; delta++ {
		step := currentStep + delta
		expected := totpCodeAtStep(secret, step)
		if subtle.ConstantTimeCompare([]byte(expected), []byte(code)) == 1 {
			return true, step
		}
	}
	return false, 0
}

// buildTOTPURI 生成验证器可扫描的 otpauth URI。
func buildTOTPURI(secret []byte, account string) string {
	label := url.PathEscape(totpIssuer + ":" + account)
	query := url.Values{}
	query.Set("secret", encodeTOTPSecret(secret))
	query.Set("issuer", totpIssuer)
	query.Set("algorithm", "SHA1")
	query.Set("digits", fmt.Sprintf("%d", totpDigits))
	query.Set("period", fmt.Sprintf("%d", totpPeriod))
	return "otpauth://totp/" + label + "?" + query.Encode()
}

// buildTOTPBinding 生成待绑定密钥、URI 和二维码 PNG data URL。
func buildTOTPBinding(secret []byte) (TOTPBinding, error) {
	uri := buildTOTPURI(secret, totpAccount)
	png, err := qrcode.Encode(uri, qrcode.Medium, 256)
	if err != nil {
		return TOTPBinding{}, fmt.Errorf("生成 TOTP 二维码失败: %w", err)
	}
	return TOTPBinding{
		Secret:    encodeTOTPSecret(secret),
		URI:       uri,
		QRDataURL: "data:image/png;base64," + base64.StdEncoding.EncodeToString(png),
	}, nil
}
