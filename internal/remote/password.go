package remote

import (
	"crypto/rand"
	"crypto/subtle"
	"encoding/base64"
	"fmt"
	"unicode/utf8"

	"golang.org/x/crypto/argon2"
)

const (
	// MinPasswordLength 是管理员密码的最短字符数。
	MinPasswordLength = 8
	passwordSaltLen   = 16
	passwordKeyLen    = 32
	argonTime         = 3
	argonMemoryKiB    = 64 * 1024
	argonThreads      = 2
	passwordAlgorithm = "argon2id"
)

// PasswordRecord 是持久化的密码哈希参数与结果，不保存明文密码。
type PasswordRecord struct {
	Algorithm string `json:"algorithm"`
	Salt      string `json:"salt"`
	Hash      string `json:"hash"`
	Time      uint32 `json:"time"`
	Memory    uint32 `json:"memory"`
	Threads   uint8  `json:"threads"`
	KeyLen    uint32 `json:"keyLen"`
}

// validatePassword 校验管理员密码长度要求。
func validatePassword(password string) error {
	if utf8.RuneCountInString(password) < MinPasswordLength {
		return Errorf(400, "invalid_password", "密码至少需要 %d 位", MinPasswordLength)
	}
	return nil
}

// hashPassword 使用 Argon2id 生成带随机盐的密码哈希记录。
func hashPassword(password string) (PasswordRecord, error) {
	salt := make([]byte, passwordSaltLen)
	if _, err := rand.Read(salt); err != nil {
		return PasswordRecord{}, fmt.Errorf("生成密码盐失败: %w", err)
	}
	hash := argon2.IDKey([]byte(password), salt, argonTime, argonMemoryKiB, argonThreads, passwordKeyLen)
	return PasswordRecord{
		Algorithm: passwordAlgorithm,
		Salt:      base64.StdEncoding.EncodeToString(salt),
		Hash:      base64.StdEncoding.EncodeToString(hash),
		Time:      argonTime,
		Memory:    argonMemoryKiB,
		Threads:   argonThreads,
		KeyLen:    passwordKeyLen,
	}, nil
}

// verifyPasswordRecord 用记录中的参数重新计算哈希并做常量时间比较。
func verifyPasswordRecord(record *PasswordRecord, password string) bool {
	if record == nil || record.Algorithm != passwordAlgorithm || password == "" {
		return false
	}
	salt, err := base64.StdEncoding.DecodeString(record.Salt)
	if err != nil {
		return false
	}
	expected, err := base64.StdEncoding.DecodeString(record.Hash)
	if err != nil || len(expected) == 0 {
		return false
	}
	keyLen := record.KeyLen
	if keyLen == 0 {
		keyLen = uint32(len(expected))
	}
	actual := argon2.IDKey([]byte(password), salt, record.Time, record.Memory, record.Threads, keyLen)
	return len(actual) == len(expected) && subtle.ConstantTimeCompare(actual, expected) == 1
}
