package remote

import (
	"encoding/base32"
	"encoding/base64"
	"encoding/json"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"

	"golang.org/x/crypto/argon2"
)

func TestNewStoreMissingFileIsUnconfigured(t *testing.T) {
	path := filepath.Join(t.TempDir(), "nested", authDataFileName)
	store, err := NewStore(path)
	if err != nil {
		t.Fatalf("NewStore() error = %v", err)
	}
	if store.PasswordConfigured() || store.TOTPBound() {
		t.Fatal("没有鉴权文件时不应视为已配置密码或 TOTP")
	}
	if len(store.ListDevices()) != 0 || len(store.ListAudit()) != 0 {
		t.Fatal("没有鉴权文件时设备和审计应为空")
	}
	if _, err := os.Stat(path); !os.IsNotExist(err) {
		t.Fatalf("读取缺失文件不应创建鉴权文件: %v", err)
	}
}

func TestStoreAtomicSavePermissionsAndReload(t *testing.T) {
	path := filepath.Join(t.TempDir(), authDataFileName)
	store, err := NewStore(path)
	if err != nil {
		t.Fatalf("NewStore() error = %v", err)
	}
	if err := store.SetPassword("secret-pass"); err != nil {
		t.Fatalf("SetPassword() error = %v", err)
	}
	info, err := os.Stat(path)
	if err != nil {
		t.Fatalf("Stat() error = %v", err)
	}
	if runtime.GOOS != "windows" && info.Mode().Perm() != authFilePermission {
		t.Fatalf("鉴权文件权限 = %v，期望 %v", info.Mode().Perm(), os.FileMode(authFilePermission))
	}
	entries, err := os.ReadDir(filepath.Dir(path))
	if err != nil {
		t.Fatalf("ReadDir() error = %v", err)
	}
	for _, entry := range entries {
		if entry.Name() != authDataFileName {
			t.Fatalf("保存后残留临时文件: %s", entry.Name())
		}
	}
	reloaded, err := NewStore(path)
	if err != nil {
		t.Fatalf("NewStore() reload error = %v", err)
	}
	if !reloaded.PasswordConfigured() || !reloaded.VerifyPassword("secret-pass") {
		t.Fatal("重新加载后密码不可用")
	}
}

func TestPasswordHashAndVerify(t *testing.T) {
	if err := validatePassword("1234567"); err == nil {
		t.Fatal("少于 8 位的密码应被拒绝")
	}
	record, err := hashPassword("correct-horse")
	if err != nil {
		t.Fatalf("hashPassword() error = %v", err)
	}
	if strings.Contains(record.Hash, "correct-horse") || strings.Contains(record.Salt, "correct-horse") {
		t.Fatal("密码记录不应包含明文")
	}
	if !verifyPasswordRecord(&record, "correct-horse") {
		t.Fatal("正确密码校验失败")
	}
	if verifyPasswordRecord(&record, "wrong-password") {
		t.Fatal("错误密码不应校验通过")
	}
	// 修改参数后仍按记录中的参数校验，证明没有硬编码默认参数。
	salt, _ := base64.StdEncoding.DecodeString(record.Salt)
	record.Time = 1
	record.Memory = 32 * 1024
	record.Threads = 1
	record.Hash = base64.StdEncoding.EncodeToString(argon2.IDKey([]byte("correct-horse"), salt, record.Time, record.Memory, record.Threads, record.KeyLen))
	if !verifyPasswordRecord(&record, "correct-horse") {
		t.Fatal("参数变更后按记录参数校验失败")
	}
}

func TestStoreSetPasswordAndRevokesSessions(t *testing.T) {
	store, err := NewStore(filepath.Join(t.TempDir(), authDataFileName))
	if err != nil {
		t.Fatalf("NewStore() error = %v", err)
	}
	if err := store.SetPassword("first-password"); err != nil {
		t.Fatalf("首次设置密码失败: %v", err)
	}
	token, _, err := store.CreateSession("手机", "1.2.3.4")
	if err != nil {
		t.Fatalf("CreateSession() error = %v", err)
	}
	var invalidated []string
	store.SetOnInvalidate(func(deviceID string) { invalidated = append(invalidated, deviceID) })
	if err := store.SetPassword("short"); err == nil {
		t.Fatal("新密码过短时应拒绝修改")
	}
	if err := store.SetPassword("second-password"); err != nil {
		t.Fatalf("修改密码失败: %v", err)
	}
	if !store.VerifyPassword("second-password") || store.VerifyPassword("first-password") {
		t.Fatal("修改后应只接受新密码")
	}
	if _, err := store.LookupSession(token); err == nil {
		t.Fatal("修改密码后旧会话应失效")
	}
	if len(invalidated) != 1 {
		t.Fatalf("修改密码应通知 1 个设备失效，实际 %d", len(invalidated))
	}
}

func TestStoreDeleteTOTPBindingRevokesSessions(t *testing.T) {
	store, err := NewStore(filepath.Join(t.TempDir(), authDataFileName))
	if err != nil {
		t.Fatalf("NewStore() error = %v", err)
	}
	now := time.Unix(1_800_000_000, 0)
	store.now = func() time.Time { return now }
	binding, err := store.BeginTOTPBinding()
	if err != nil {
		t.Fatalf("BeginTOTPBinding() error = %v", err)
	}
	secret, _ := decodeTOTPSecret(binding.Secret)
	if err := store.ConfirmTOTPBinding(totpCodeAtStep(secret, totpStepAt(now))); err != nil {
		t.Fatalf("ConfirmTOTPBinding() error = %v", err)
	}
	token, _, err := store.CreateSession("手机", "1.2.3.4")
	if err != nil {
		t.Fatalf("CreateSession() error = %v", err)
	}
	var invalidated []string
	store.SetOnInvalidate(func(deviceID string) { invalidated = append(invalidated, deviceID) })
	if err := store.DeleteTOTPBinding(); err != nil {
		t.Fatalf("DeleteTOTPBinding() error = %v", err)
	}
	if store.TOTPBound() {
		t.Fatal("删除后不应仍视为已绑定 TOTP")
	}
	if err := store.VerifyTOTP(totpCodeAtStep(secret, totpStepAt(now)+1)); err == nil {
		t.Fatal("删除后旧 TOTP 密钥不应继续可用")
	}
	if _, err := store.LookupSession(token); err == nil {
		t.Fatal("删除 TOTP 后旧会话应失效")
	}
	if len(invalidated) != 1 {
		t.Fatalf("删除 TOTP 应通知 1 个设备失效，实际 %d", len(invalidated))
	}
	if err := store.DeleteTOTPBinding(); err == nil {
		t.Fatal("重复删除应返回未绑定错误")
	}
	reloaded, err := NewStore(store.path)
	if err != nil {
		t.Fatalf("NewStore() reload error = %v", err)
	}
	if reloaded.TOTPBound() {
		t.Fatal("重新加载后不应仍有 TOTP 绑定")
	}
}

func TestTOTPBindingAndVerification(t *testing.T) {
	store, err := NewStore(filepath.Join(t.TempDir(), authDataFileName))
	if err != nil {
		t.Fatalf("NewStore() error = %v", err)
	}
	now := time.Unix(1_800_000_000, 0)
	store.now = func() time.Time { return now }
	binding, err := store.BeginTOTPBinding()
	if err != nil {
		t.Fatalf("BeginTOTPBinding() error = %v", err)
	}
	if binding.Secret == "" || !strings.HasPrefix(binding.URI, "otpauth://totp/") || !strings.HasPrefix(binding.QRDataURL, "data:image/png;base64,") {
		t.Fatalf("绑定信息不完整: %+v", binding)
	}
	secret, err := decodeTOTPSecret(binding.Secret)
	if err != nil {
		t.Fatalf("decodeTOTPSecret() error = %v", err)
	}
	if err := store.ConfirmTOTPBinding("000000"); err == nil {
		t.Fatal("错误验证码不应绑定成功")
	}
	if store.TOTPBound() {
		t.Fatal("绑定失败后不应视为已绑定")
	}
	step := totpStepAt(now)
	if err := store.ConfirmTOTPBinding(totpCodeAtStep(secret, step)); err != nil {
		t.Fatalf("ConfirmTOTPBinding() error = %v", err)
	}
	if !store.TOTPBound() {
		t.Fatal("绑定成功后应返回已绑定")
	}
	// 同一验证码/时间步不可重复使用。
	if err := store.VerifyTOTP(totpCodeAtStep(secret, step)); err == nil {
		t.Fatal("同一时间步验证码重复使用时必须拒绝")
	}
	// 下一个时间窗的有效码可以使用。
	if err := store.VerifyTOTP(totpCodeAtStep(secret, step+1)); err != nil {
		t.Fatalf("下一个时间窗验证码校验失败: %v", err)
	}
	// 上一个时间窗（早于最后使用步）视为重放。
	if err := store.VerifyTOTP(totpCodeAtStep(secret, step-1)); err == nil {
		t.Fatal("早于最后使用步的验证码应拒绝")
	}
	// 超出允许时间窗。
	if err := store.VerifyTOTP(totpCodeAtStep(secret, step+3)); err == nil {
		t.Fatal("超出时间窗的验证码应拒绝")
	}
}

func TestTOTPRebindFailureKeepsOldBinding(t *testing.T) {
	store, err := NewStore(filepath.Join(t.TempDir(), authDataFileName))
	if err != nil {
		t.Fatalf("NewStore() error = %v", err)
	}
	now := time.Unix(1_800_000_000, 0)
	store.now = func() time.Time { return now }
	first, _ := store.BeginTOTPBinding()
	firstSecret, _ := decodeTOTPSecret(first.Secret)
	step := totpStepAt(now)
	if err := store.ConfirmTOTPBinding(totpCodeAtStep(firstSecret, step)); err != nil {
		t.Fatalf("首次绑定失败: %v", err)
	}
	second, err := store.BeginTOTPBinding()
	if err != nil {
		t.Fatalf("BeginTOTPBinding() error = %v", err)
	}
	if second.Secret == first.Secret {
		t.Fatal("重新绑定应生成新密钥")
	}
	if err := store.ConfirmTOTPBinding("123456"); err == nil {
		t.Fatal("错误确认码不应成功")
	}
	if err := store.VerifyTOTP(totpCodeAtStep(firstSecret, step+1)); err != nil {
		t.Fatalf("重绑失败后旧 TOTP 密钥应保留: %v", err)
	}
	_ = second
}

func TestSessionLifecycleSlidingExpiryAndRevoke(t *testing.T) {
	store, err := NewStore(filepath.Join(t.TempDir(), authDataFileName))
	if err != nil {
		t.Fatalf("NewStore() error = %v", err)
	}
	now := time.Unix(1_800_000_000, 0)
	store.now = func() time.Time { return now }
	store.sessionTTL = time.Hour
	token, device, err := store.CreateSession("  我的手机  ", "10.0.0.2")
	if err != nil {
		t.Fatalf("CreateSession() error = %v", err)
	}
	if device.Name != "我的手机" || device.LastIP != "10.0.0.2" {
		t.Fatalf("设备信息 = %+v", device)
	}
	if len(store.ListDevices()) != 1 || store.DeviceLabel(device.ID) != "我的手机" {
		t.Fatal("设备列表或标签不正确")
	}
	now = now.Add(30 * time.Minute)
	lookedUp, err := store.LookupSession(token)
	if err != nil {
		t.Fatalf("有效会话查询失败: %v", err)
	}
	if lookedUp.ID != device.ID {
		t.Fatalf("查询返回设备 ID = %q，期望 %q", lookedUp.ID, device.ID)
	}
	// 滑动续期后，从第一次登录起 1 小时后仍有效。
	now = now.Add(45 * time.Minute)
	if _, err := store.LookupSession(token); err != nil {
		t.Fatalf("滑动续期后的会话应仍有效: %v", err)
	}
	// 再超过 1 小时未活动则过期并触发失效回调。
	var invalidated []string
	store.SetOnInvalidate(func(deviceID string) { invalidated = append(invalidated, deviceID) })
	now = now.Add(61 * time.Minute)
	if _, err := store.LookupSession(token); err == nil {
		t.Fatal("超过有效期未活动的会话应失效")
	}
	if len(invalidated) != 1 || invalidated[0] != device.ID {
		t.Fatalf("过期会话应触发失效回调，实际 %v", invalidated)
	}
	if len(store.ListDevices()) != 0 {
		t.Fatal("过期设备应从列表移除")
	}
}

func TestSessionTokenStoredOnlyAsHash(t *testing.T) {
	path := filepath.Join(t.TempDir(), authDataFileName)
	store, err := NewStore(path)
	if err != nil {
		t.Fatalf("NewStore() error = %v", err)
	}
	token, _, err := store.CreateSession("手机", "127.0.0.1")
	if err != nil {
		t.Fatalf("CreateSession() error = %v", err)
	}
	contents, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("ReadFile() error = %v", err)
	}
	if strings.Contains(string(contents), token) {
		t.Fatal("鉴权文件不应保存会话凭证明文")
	}
	var data authData
	if err := json.Unmarshal(contents, &data); err != nil {
		t.Fatalf("Unmarshal() error = %v", err)
	}
	if len(data.Devices) != 1 || data.Devices[0].SessionHash != hashToken(token) {
		t.Fatal("鉴权文件应只保存会话凭证摘要")
	}
}

func TestRevokeDeviceAndAll(t *testing.T) {
	store, err := NewStore(filepath.Join(t.TempDir(), authDataFileName))
	if err != nil {
		t.Fatalf("NewStore() error = %v", err)
	}
	tokenA, deviceA, _ := store.CreateSession("A", "1.1.1.1")
	tokenB, deviceB, _ := store.CreateSession("B", "2.2.2.2")
	var invalidated []string
	store.SetOnInvalidate(func(deviceID string) { invalidated = append(invalidated, deviceID) })
	if err := store.RevokeDevice(deviceA.ID); err != nil {
		t.Fatalf("RevokeDevice() error = %v", err)
	}
	if _, err := store.LookupSession(tokenA); err == nil {
		t.Fatal("注销后设备 A 会话应失效")
	}
	if _, err := store.LookupSession(tokenB); err != nil {
		t.Fatalf("设备 B 会话应仍有效: %v", err)
	}
	if len(invalidated) != 1 || invalidated[0] != deviceA.ID {
		t.Fatalf("注销单设备回调不正确: %v", invalidated)
	}
	if err := store.RevokeAllDevices(); err != nil {
		t.Fatalf("RevokeAllDevices() error = %v", err)
	}
	if _, err := store.LookupSession(tokenB); err == nil {
		t.Fatal("注销全部后设备 B 会话应失效")
	}
	if len(invalidated) != 2 || invalidated[1] != deviceB.ID {
		t.Fatalf("注销全部回调不正确: %v", invalidated)
	}
	if err := store.RevokeDevice("missing"); err == nil {
		t.Fatal("注销不存在设备应返回错误")
	}
}

func TestAuditLogIsBoundedAndKeepsFields(t *testing.T) {
	store, err := NewStore(filepath.Join(t.TempDir(), authDataFileName))
	if err != nil {
		t.Fatalf("NewStore() error = %v", err)
	}
	store.maxAudit = 3
	for index := 0; index < 5; index++ {
		if err := store.RecordAudit("login.failed", "10.0.0.1", "手机", "失败"); err != nil {
			t.Fatalf("RecordAudit() error = %v", err)
		}
	}
	entries := store.ListAudit()
	if len(entries) != 3 {
		t.Fatalf("审计记录数量 = %d，期望 3", len(entries))
	}
	if entries[0].Event != "login.failed" || entries[0].IP != "10.0.0.1" || entries[0].Device != "手机" || entries[0].Result != "失败" {
		t.Fatalf("审计字段不完整: %+v", entries[0])
	}
}

func TestDecodeTOTPSecretAcceptsPadding(t *testing.T) {
	store, _ := NewStore(filepath.Join(t.TempDir(), authDataFileName))
	binding, _ := store.BeginTOTPBinding()
	padded := base32.StdEncoding.EncodeToString(mustDecodeTOTP(t, binding.Secret))
	if _, err := decodeTOTPSecret(padded); err != nil {
		t.Fatalf("带填充密钥解析失败: %v", err)
	}
}

func mustDecodeTOTP(t *testing.T, secret string) []byte {
	t.Helper()
	value, err := decodeTOTPSecret(secret)
	if err != nil {
		t.Fatalf("decodeTOTPSecret() error = %v", err)
	}
	return value
}
