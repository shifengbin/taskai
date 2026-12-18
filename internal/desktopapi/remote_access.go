package desktopapi

import (
	"context"
	"fmt"
	"net/http"
	"strings"
	"time"

	"taskai/internal/publicorigin"
	"taskai/internal/remote"
	"taskai/internal/settings"
)

// RemoteAccessState 是 PC 远程访问设置页展示的状态。
type RemoteAccessState struct {
	Enabled            bool                `json:"enabled"`
	Port               int                 `json:"port"`
	PublicOrigin       string              `json:"publicOrigin"`
	PasswordConfigured bool                `json:"passwordConfigured"`
	TOTPBound          bool                `json:"totpBound"`
	Devices            []remote.DeviceView `json:"devices"`
	Audit              []remote.AuditEntry `json:"audit"`
}

// initRemoteAccess 初始化远程鉴权存储与 HTTP 服务，尚未开始监听端口。
func (app *App) initRemoteAccess(assets http.Handler) {
	store, err := remote.NewStore(remote.DefaultPath(app.dataDirectory))
	if err != nil {
		app.remoteInitErr = err
		return
	}
	app.remoteStore = store
	server := remote.NewServer(remote.ServerOptions{
		Store:        store,
		Invoke:       app.invokeRemoteRPC,
		Assets:       assets,
		MediaHandler: NewAgentChatBackgroundHandler(app.dataDirectory),
	})
	app.remoteServer = server
	store.SetOnInvalidate(func(deviceID string) {
		server.CloseClient(deviceID)
		app.closeSessionsOwnedBy(deviceID)
	})
}

// applyRemoteSettings 根据设置启动、重启或停止远程访问服务。
func (app *App) applyRemoteSettings(current settings.Settings) error {
	if !current.RemoteAccessEnabled {
		if app.remoteServer != nil {
			_ = app.remoteServer.Close()
		}
		if app.remoteStore != nil {
			return app.remoteStore.RevokeAllDevices()
		}
		return nil
	}
	if app.remoteInitErr != nil {
		return app.remoteInitErr
	}
	if app.remoteStore == nil || app.remoteServer == nil {
		return fmt.Errorf("远程访问服务未初始化")
	}
	if !app.remoteStore.PasswordConfigured() {
		return fmt.Errorf("请先设置远程访问登录密码")
	}
	if !app.remoteStore.TOTPBound() {
		return fmt.Errorf("请先绑定 TOTP 验证码")
	}
	if strings.TrimSpace(current.RemoteAccessPublicOrigin) == "" {
		return fmt.Errorf("请配置远程访问对外访问地址")
	}
	return app.remoteServer.Configure(current.RemoteAccessPort, current.RemoteAccessPublicOrigin)
}

// remoteStoreRequired 返回已初始化的远程鉴权存储。
func (app *App) remoteStoreRequired() (*remote.Store, error) {
	if app.remoteInitErr != nil {
		return nil, app.remoteInitErr
	}
	if app.remoteStore == nil {
		return nil, fmt.Errorf("远程访问服务未初始化")
	}
	return app.remoteStore, nil
}

// recordRemoteAudit 记录 PC 本地远程管理操作的审计日志。
func (app *App) recordRemoteAudit(store *remote.Store, event, device, result string) {
	if store != nil {
		_ = store.RecordAudit(event, "127.0.0.1", device, result)
	}
}

// GetRemoteAccessState 返回远程访问配置、设备与审计状态。
func (app *App) GetRemoteAccessState() (RemoteAccessState, error) {
	store, err := app.remoteStoreRequired()
	if err != nil {
		return RemoteAccessState{}, err
	}
	current, err := app.GetSettings()
	if err != nil {
		return RemoteAccessState{}, err
	}
	return RemoteAccessState{
		Enabled:            current.RemoteAccessEnabled,
		Port:               current.RemoteAccessPort,
		PublicOrigin:       current.RemoteAccessPublicOrigin,
		PasswordConfigured: store.PasswordConfigured(),
		TOTPBound:          store.TOTPBound(),
		Devices:            store.ListDevices(),
		Audit:              store.ListAudit(),
	}, nil
}

// SetRemoteAccessPassword 设置或修改管理员密码；PC 本机修改时不需要输入当前密码。
func (app *App) SetRemoteAccessPassword(newPassword string) error {
	store, err := app.remoteStoreRequired()
	if err != nil {
		return err
	}
	if err := store.SetPassword(newPassword); err != nil {
		return err
	}
	app.recordRemoteAudit(store, "password.changed", "PC", "成功")
	return nil
}

// BeginRemoteAccessTOTPBinding 生成待确认的 TOTP 密钥与二维码。
func (app *App) BeginRemoteAccessTOTPBinding() (remote.TOTPBinding, error) {
	store, err := app.remoteStoreRequired()
	if err != nil {
		return remote.TOTPBinding{}, err
	}
	return store.BeginTOTPBinding()
}

// ConfirmRemoteAccessTOTPBinding 确认验证码并保存 TOTP 绑定。
func (app *App) ConfirmRemoteAccessTOTPBinding(code string) error {
	store, err := app.remoteStoreRequired()
	if err != nil {
		return err
	}
	hadBinding := store.TOTPBound()
	if err := store.ConfirmTOTPBinding(code); err != nil {
		return err
	}
	event := "totp.bound"
	if hadBinding {
		event = "totp.rebound"
	}
	app.recordRemoteAudit(store, event, "PC", "成功")
	return nil
}

// DeleteRemoteAccessTOTPBinding 删除 TOTP 绑定；删除后自动关闭远程访问并注销全部远程设备。
func (app *App) DeleteRemoteAccessTOTPBinding() error {
	store, err := app.remoteStoreRequired()
	if err != nil {
		return err
	}
	current, err := app.loadSettings()
	if err != nil {
		return err
	}
	if err := store.DeleteTOTPBinding(); err != nil {
		return err
	}
	if current.RemoteAccessEnabled {
		current.RemoteAccessEnabled = false
		if _, err := app.SaveSettings(current); err != nil {
			return err
		}
	} else if app.remoteServer != nil {
		_ = app.remoteServer.Close()
	}
	app.recordRemoteAudit(store, "totp.deleted", "PC", "成功")
	return nil
}

// RevokeRemoteAccessDevice 注销一台已登录的远程设备。
func (app *App) RevokeRemoteAccessDevice(deviceID string) error {
	store, err := app.remoteStoreRequired()
	if err != nil {
		return err
	}
	label := store.DeviceLabel(deviceID)
	if err := store.RevokeDevice(deviceID); err != nil {
		return err
	}
	if label == "" {
		label = deviceID
	}
	app.recordRemoteAudit(store, "device.revoked", label, "成功")
	return nil
}

// RevokeAllRemoteAccessDevices 注销全部远程设备。
func (app *App) RevokeAllRemoteAccessDevices() error {
	store, err := app.remoteStoreRequired()
	if err != nil {
		return err
	}
	if err := store.RevokeAllDevices(); err != nil {
		return err
	}
	app.recordRemoteAudit(store, "devices.revoked_all", "PC", "成功")
	return nil
}

// TestRemoteAccessOrigin 校验对外访问地址格式并尝试连接一次。
func (app *App) TestRemoteAccessOrigin(origin string) error {
	normalized, err := remote.ValidatePublicOrigin(origin)
	if err != nil {
		return err
	}
	if normalized == "" {
		return fmt.Errorf("对外访问地址不能为空")
	}
	if publicorigin.IsWildcard(normalized) {
		return fmt.Errorf("通配符地址无法直接测试连接，请使用实际公网域名访问验证")
	}
	client := &http.Client{Timeout: 5 * time.Second}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, normalized+"/", nil)
	if err != nil {
		return fmt.Errorf("对外访问地址格式不正确: %w", err)
	}
	response, err := client.Do(request)
	if err != nil {
		return fmt.Errorf("无法连接对外访问地址: %w", err)
	}
	defer response.Body.Close()
	if response.StatusCode >= http.StatusInternalServerError {
		return fmt.Errorf("对外访问地址返回状态码 %d", response.StatusCode)
	}
	return nil
}
