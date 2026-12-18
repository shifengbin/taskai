package remote

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"
	"unicode"
	"unicode/utf8"
)

const (
	defaultSessionTTL         = 30 * 24 * time.Hour
	defaultMaxAuditEntries    = 200
	lastActivePersistInterval = 30 * time.Second
	maxDeviceNameLength       = 64
	authDataFileName          = "remote-auth.json"
	authFilePermission        = 0o600
)

// DeviceRecord 保存一个已登录远程设备的会话摘要和基本信息。
type DeviceRecord struct {
	ID           string    `json:"id"`
	Name         string    `json:"name"`
	SessionHash  string    `json:"sessionHash"`
	CreatedAt    time.Time `json:"createdAt"`
	LastActiveAt time.Time `json:"lastActiveAt"`
	ExpiresAt    time.Time `json:"expiresAt"`
	LastIP       string    `json:"lastIp,omitempty"`
}

// DeviceView 是返回给 PC 设置页面的设备信息，不包含会话凭证摘要。
type DeviceView struct {
	ID           string    `json:"id"`
	Name         string    `json:"name"`
	CreatedAt    time.Time `json:"createdAt"`
	LastActiveAt time.Time `json:"lastActiveAt"`
	ExpiresAt    time.Time `json:"expiresAt"`
	LastIP       string    `json:"lastIp,omitempty"`
}

// AuditEntry 是一条登录或敏感操作审计记录，不包含密码、验证码或会话凭证。
type AuditEntry struct {
	Time   time.Time `json:"time"`
	Event  string    `json:"event"`
	IP     string    `json:"ip,omitempty"`
	Device string    `json:"device,omitempty"`
	Result string    `json:"result"`
}

type authData struct {
	Password *PasswordRecord `json:"password,omitempty"`
	TOTP     *TOTPRecord     `json:"totp,omitempty"`
	Devices  []DeviceRecord  `json:"devices"`
	Audit    []AuditEntry    `json:"audit"`
}

// Store 管理远程访问的密码、TOTP、远程会话和审计数据。
type Store struct {
	path       string
	now        func() time.Time
	sessionTTL time.Duration
	maxAudit   int

	mu           sync.Mutex
	data         authData
	pendingTOTP  string
	lastPersist  time.Time
	onInvalidate func(deviceID string)
}

// NewStore 读取或初始化远程鉴权数据文件；文件不存在时视为尚未配置。
func NewStore(path string) (*Store, error) {
	store := &Store{
		path:        path,
		now:         time.Now,
		sessionTTL:  defaultSessionTTL,
		maxAudit:    defaultMaxAuditEntries,
		data:        authData{Devices: []DeviceRecord{}, Audit: []AuditEntry{}},
		lastPersist: time.Now(),
	}
	contents, err := os.ReadFile(path)
	if err != nil {
		if os.IsNotExist(err) {
			return store, nil
		}
		return nil, fmt.Errorf("读取远程鉴权数据失败: %w", err)
	}
	if len(strings.TrimSpace(string(contents))) > 0 {
		if err := json.Unmarshal(contents, &store.data); err != nil {
			return nil, fmt.Errorf("解析远程鉴权数据失败: %w", err)
		}
	}
	if store.data.Devices == nil {
		store.data.Devices = []DeviceRecord{}
	}
	if store.data.Audit == nil {
		store.data.Audit = []AuditEntry{}
	}
	return store, nil
}

// DefaultPath 返回指定数据目录下的远程鉴权数据文件路径。
func DefaultPath(dataDirectory string) string {
	return filepath.Join(dataDirectory, authDataFileName)
}

// SetOnInvalidate 设置会话失效时的回调，用于断开连接并关闭该设备的会话。
func (store *Store) SetOnInvalidate(callback func(deviceID string)) {
	store.mu.Lock()
	store.onInvalidate = callback
	store.mu.Unlock()
}

// PasswordConfigured 返回是否已经设置管理员密码。
func (store *Store) PasswordConfigured() bool {
	store.mu.Lock()
	defer store.mu.Unlock()
	return store.data.Password != nil
}

// TOTPBound 返回是否已经完成 TOTP 绑定。
func (store *Store) TOTPBound() bool {
	store.mu.Lock()
	defer store.mu.Unlock()
	return store.data.TOTP != nil && store.data.TOTP.Secret != ""
}

// VerifyPassword 校验管理员密码是否正确。
func (store *Store) VerifyPassword(password string) bool {
	store.mu.Lock()
	record := store.data.Password
	if record != nil {
		copied := *record
		record = &copied
	}
	store.mu.Unlock()
	return verifyPasswordRecord(record, password)
}

// SetPassword 首次设置或修改管理员密码；修改成功后所有远程会话失效。
func (store *Store) SetPassword(newPassword string) error {
	if err := validatePassword(newPassword); err != nil {
		return err
	}
	hashed, err := hashPassword(newPassword)
	if err != nil {
		return err
	}
	store.mu.Lock()
	store.data.Password = &hashed
	invalidated := store.revokeAllLocked()
	if err := store.saveLocked(); err != nil {
		store.mu.Unlock()
		return err
	}
	store.mu.Unlock()
	store.notifyInvalidated(invalidated)
	return nil
}

// DeleteTOTPBinding 删除已绑定的 TOTP 密钥并注销全部远程会话。
func (store *Store) DeleteTOTPBinding() error {
	store.mu.Lock()
	if store.data.TOTP == nil && store.pendingTOTP == "" {
		store.mu.Unlock()
		return NewError(400, "totp_not_bound", "尚未绑定 TOTP")
	}
	store.data.TOTP = nil
	store.pendingTOTP = ""
	invalidated := store.revokeAllLocked()
	if err := store.saveLocked(); err != nil {
		store.mu.Unlock()
		return err
	}
	store.mu.Unlock()
	store.notifyInvalidated(invalidated)
	return nil
}

// BeginTOTPBinding 生成待确认的 TOTP 密钥和二维码，确认前不覆盖已有绑定。
func (store *Store) BeginTOTPBinding() (TOTPBinding, error) {
	secret, err := generateTOTPSecret()
	if err != nil {
		return TOTPBinding{}, err
	}
	binding, err := buildTOTPBinding(secret)
	if err != nil {
		return TOTPBinding{}, err
	}
	store.mu.Lock()
	store.pendingTOTP = binding.Secret
	store.mu.Unlock()
	return binding, nil
}

// ConfirmTOTPBinding 校验待绑定密钥的验证码，成功后保存并注销旧会话。
func (store *Store) ConfirmTOTPBinding(code string) error {
	store.mu.Lock()
	pending := store.pendingTOTP
	if pending == "" {
		store.mu.Unlock()
		return NewError(400, "totp_binding_not_started", "请先开始绑定 TOTP")
	}
	secret, err := decodeTOTPSecret(pending)
	if err != nil {
		store.mu.Unlock()
		return NewError(400, "totp_binding_invalid", "TOTP 密钥无效，请重新开始绑定")
	}
	matched, step := matchTOTPStep(secret, code, store.now())
	if !matched {
		store.mu.Unlock()
		return NewError(400, "invalid_totp", "验证码不正确")
	}
	store.data.TOTP = &TOTPRecord{Secret: pending, LastStep: step}
	store.pendingTOTP = ""
	invalidated := store.revokeAllLocked()
	if err := store.saveLocked(); err != nil {
		store.mu.Unlock()
		return err
	}
	store.mu.Unlock()
	store.notifyInvalidated(invalidated)
	return nil
}

// VerifyTOTP 校验登录使用的 TOTP 验证码，同一时间步只允许成功一次。
func (store *Store) VerifyTOTP(code string) error {
	store.mu.Lock()
	defer store.mu.Unlock()
	if store.data.TOTP == nil || store.data.TOTP.Secret == "" {
		return NewError(400, "totp_not_bound", "尚未绑定 TOTP")
	}
	secret, err := decodeTOTPSecret(store.data.TOTP.Secret)
	if err != nil {
		return NewError(500, "totp_record_invalid", "TOTP 配置无效")
	}
	matched, step := matchTOTPStep(secret, code, store.now())
	if !matched {
		return NewError(401, "invalid_totp", "验证码不正确")
	}
	if step <= store.data.TOTP.LastStep {
		return NewError(401, "totp_replayed", "验证码已使用")
	}
	store.data.TOTP.LastStep = step
	if err := store.saveLocked(); err != nil {
		store.data.TOTP.LastStep = step - 1
		return err
	}
	return nil
}

// CreateSession 为一次成功登录创建远程设备和会话凭证，只保存凭证摘要。
func (store *Store) CreateSession(deviceName, ip string) (string, DeviceView, error) {
	name, err := normalizeDeviceName(deviceName)
	if err != nil {
		return "", DeviceView{}, err
	}
	tokenBytes := make([]byte, 32)
	if _, err := rand.Read(tokenBytes); err != nil {
		return "", DeviceView{}, fmt.Errorf("生成会话凭证失败: %w", err)
	}
	token := base64.RawURLEncoding.EncodeToString(tokenBytes)
	idBytes := make([]byte, 8)
	if _, err := rand.Read(idBytes); err != nil {
		return "", DeviceView{}, fmt.Errorf("生成设备标识失败: %w", err)
	}
	now := store.now()
	record := DeviceRecord{
		ID:           "device-" + hex.EncodeToString(idBytes),
		Name:         name,
		SessionHash:  hashToken(token),
		CreatedAt:    now,
		LastActiveAt: now,
		ExpiresAt:    now.Add(store.sessionTTL),
		LastIP:       ip,
	}
	store.mu.Lock()
	store.data.Devices = append(store.data.Devices, record)
	if err := store.saveLocked(); err != nil {
		store.data.Devices = store.data.Devices[:len(store.data.Devices)-1]
		store.mu.Unlock()
		return "", DeviceView{}, err
	}
	store.mu.Unlock()
	return token, deviceViewFromRecord(record), nil
}

// LookupSession 校验会话凭证并滑动延长有效期；过期会话会被清理并触发失效回调。
func (store *Store) LookupSession(token string) (DeviceView, error) {
	token = strings.TrimSpace(token)
	if token == "" {
		return DeviceView{}, unauthorizedError()
	}
	digest := hashToken(token)
	store.mu.Lock()
	index := -1
	for i := range store.data.Devices {
		if store.data.Devices[i].SessionHash == digest {
			index = i
			break
		}
	}
	if index < 0 {
		store.mu.Unlock()
		return DeviceView{}, unauthorizedError()
	}
	now := store.now()
	record := &store.data.Devices[index]
	if !now.Before(record.ExpiresAt) {
		expiredID := record.ID
		store.data.Devices = append(store.data.Devices[:index], store.data.Devices[index+1:]...)
		_ = store.saveLocked()
		store.mu.Unlock()
		store.notifyInvalidated([]string{expiredID})
		return DeviceView{}, unauthorizedError()
	}
	record.LastActiveAt = now
	record.ExpiresAt = now.Add(store.sessionTTL)
	if now.Sub(store.lastPersist) >= lastActivePersistInterval {
		_ = store.saveLocked()
	}
	view := deviceViewFromRecord(*record)
	store.mu.Unlock()
	return view, nil
}

// ListDevices 返回所有已登录设备，按最近活跃时间倒序排列。
func (store *Store) ListDevices() []DeviceView {
	store.mu.Lock()
	views := make([]DeviceView, 0, len(store.data.Devices))
	for _, record := range store.data.Devices {
		views = append(views, deviceViewFromRecord(record))
	}
	store.mu.Unlock()
	sort.SliceStable(views, func(left, right int) bool {
		return views[left].LastActiveAt.After(views[right].LastActiveAt)
	})
	return views
}

// DeviceLabel 返回设备显示名称，找不到时返回空字符串。
func (store *Store) DeviceLabel(deviceID string) string {
	store.mu.Lock()
	defer store.mu.Unlock()
	for _, record := range store.data.Devices {
		if record.ID == deviceID {
			return record.Name
		}
	}
	return ""
}

// RevokeDevice 注销一台设备，使其会话立即失效并触发会话清理。
func (store *Store) RevokeDevice(deviceID string) error {
	store.mu.Lock()
	index := -1
	for i := range store.data.Devices {
		if store.data.Devices[i].ID == deviceID {
			index = i
			break
		}
	}
	if index < 0 {
		store.mu.Unlock()
		return NewError(404, "device_not_found", "设备不存在")
	}
	store.data.Devices = append(store.data.Devices[:index], store.data.Devices[index+1:]...)
	err := store.saveLocked()
	store.mu.Unlock()
	if err != nil {
		return err
	}
	store.notifyInvalidated([]string{deviceID})
	return nil
}

// RevokeAllDevices 注销全部远程设备并触发会话清理；没有设备时不写入文件。
func (store *Store) RevokeAllDevices() error {
	store.mu.Lock()
	if len(store.data.Devices) == 0 {
		store.mu.Unlock()
		return nil
	}
	invalidated := store.revokeAllLocked()
	err := store.saveLocked()
	store.mu.Unlock()
	if err != nil {
		return err
	}
	store.notifyInvalidated(invalidated)
	return nil
}

// RecordAudit 记录一条有界审计日志。
func (store *Store) RecordAudit(event, ip, device, result string) error {
	store.mu.Lock()
	defer store.mu.Unlock()
	store.data.Audit = append(store.data.Audit, AuditEntry{
		Time:   store.now(),
		Event:  event,
		IP:     ip,
		Device: device,
		Result: result,
	})
	maxEntries := store.maxAudit
	if maxEntries <= 0 {
		maxEntries = defaultMaxAuditEntries
	}
	if len(store.data.Audit) > maxEntries {
		store.data.Audit = append([]AuditEntry(nil), store.data.Audit[len(store.data.Audit)-maxEntries:]...)
	}
	return store.saveLocked()
}

// ListAudit 返回最近的审计记录副本。
func (store *Store) ListAudit() []AuditEntry {
	store.mu.Lock()
	defer store.mu.Unlock()
	entries := make([]AuditEntry, len(store.data.Audit))
	copy(entries, store.data.Audit)
	return entries
}

// saveLocked 以临时文件加改名的方式原子保存鉴权数据，并限制文件权限。
func (store *Store) saveLocked() error {
	contents, err := json.MarshalIndent(store.data, "", "  ")
	if err != nil {
		return fmt.Errorf("编码远程鉴权数据失败: %w", err)
	}
	contents = append(contents, '\n')
	directory := filepath.Dir(store.path)
	if err := os.MkdirAll(directory, 0o700); err != nil {
		return fmt.Errorf("创建远程鉴权数据目录失败: %w", err)
	}
	temporary, err := os.CreateTemp(directory, ".remote-auth-*.json")
	if err != nil {
		return fmt.Errorf("创建远程鉴权临时文件失败: %w", err)
	}
	temporaryPath := temporary.Name()
	defer os.Remove(temporaryPath)
	if err := temporary.Chmod(authFilePermission); err != nil {
		temporary.Close()
		return fmt.Errorf("设置远程鉴权临时文件权限失败: %w", err)
	}
	if _, err := temporary.Write(contents); err != nil {
		temporary.Close()
		return fmt.Errorf("写入远程鉴权数据失败: %w", err)
	}
	if err := temporary.Close(); err != nil {
		return fmt.Errorf("关闭远程鉴权临时文件失败: %w", err)
	}
	if err := os.Rename(temporaryPath, store.path); err != nil {
		return fmt.Errorf("替换远程鉴权数据失败: %w", err)
	}
	_ = os.Chmod(store.path, authFilePermission)
	store.lastPersist = store.now()
	return nil
}

// revokeAllLocked 清空设备列表并返回被注销的设备 ID，调用方需持有锁。
func (store *Store) revokeAllLocked() []string {
	ids := make([]string, 0, len(store.data.Devices))
	for _, record := range store.data.Devices {
		ids = append(ids, record.ID)
	}
	store.data.Devices = []DeviceRecord{}
	return ids
}

// notifyInvalidated 在释放锁后逐个通知会话失效清理。
func (store *Store) notifyInvalidated(deviceIDs []string) {
	store.mu.Lock()
	callback := store.onInvalidate
	store.mu.Unlock()
	if callback == nil {
		return
	}
	for _, deviceID := range deviceIDs {
		if deviceID != "" {
			callback(deviceID)
		}
	}
}

// hashToken 返回会话凭证的 SHA-256 十六进制摘要。
func hashToken(token string) string {
	sum := sha256.Sum256([]byte(token))
	return hex.EncodeToString(sum[:])
}

// normalizeDeviceName 清理设备名称并限制长度，空名称使用默认值。
func normalizeDeviceName(name string) (string, error) {
	cleaned := strings.Map(func(value rune) rune {
		if unicode.IsControl(value) {
			return -1
		}
		return value
	}, strings.TrimSpace(name))
	if cleaned == "" {
		return "远程设备", nil
	}
	if utf8.RuneCountInString(cleaned) > maxDeviceNameLength {
		return "", Errorf(400, "invalid_device_name", "设备名称不能超过 %d 个字符", maxDeviceNameLength)
	}
	return cleaned, nil
}

// deviceViewFromRecord 把内部设备记录转换为不包含摘要的视图。
func deviceViewFromRecord(record DeviceRecord) DeviceView {
	return DeviceView{
		ID:           record.ID,
		Name:         record.Name,
		CreatedAt:    record.CreatedAt,
		LastActiveAt: record.LastActiveAt,
		ExpiresAt:    record.ExpiresAt,
		LastIP:       record.LastIP,
	}
}

// unauthorizedError 返回统一的未登录错误。
func unauthorizedError() *Error {
	return NewError(401, "unauthorized", "请先登录")
}
