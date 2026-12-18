package remote

import (
	"encoding/json"
	"sync"
	"time"

	"github.com/gorilla/websocket"
)

const (
	wsWriteWait         = 10 * time.Second
	wsPongWait          = 60 * time.Second
	wsPingPeriod        = 45 * time.Second
	wsMaxMessageSize    = 4096
	defaultQueueSize    = 256
	defaultMaxClients   = 64
	defaultMaxPerClient = 4
)

// eventFrame 是 WebSocket 推送的事件帧。
type eventFrame struct {
	Event string `json:"event"`
	Data  any    `json:"data"`
}

type wsClient struct {
	connection *websocket.Conn
	deviceID   string
	send       chan []byte
	done       chan struct{}
	closeOnce  sync.Once
}

// newWSClient 创建一条已授权的 WebSocket 客户端连接。
func newWSClient(connection *websocket.Conn, deviceID string, queueSize int) *wsClient {
	if queueSize <= 0 {
		queueSize = defaultQueueSize
	}
	return &wsClient{
		connection: connection,
		deviceID:   deviceID,
		send:       make(chan []byte, queueSize),
		done:       make(chan struct{}),
	}
}

// close 关闭连接与写入协程，可重复调用。
func (client *wsClient) close() {
	client.closeOnce.Do(func() {
		close(client.done)
		if client.connection != nil {
			_ = client.connection.Close()
		}
	})
}

// writePump 串行向连接写入事件并定时发送 ping，队列满或写入失败时关闭连接。
func (client *wsClient) writePump() {
	ticker := time.NewTicker(wsPingPeriod)
	defer func() {
		ticker.Stop()
		client.close()
	}()
	for {
		select {
		case message := <-client.send:
			_ = client.connection.SetWriteDeadline(time.Now().Add(wsWriteWait))
			if err := client.connection.WriteMessage(websocket.TextMessage, message); err != nil {
				return
			}
		case <-ticker.C:
			_ = client.connection.SetWriteDeadline(time.Now().Add(wsWriteWait))
			if err := client.connection.WriteMessage(websocket.PingMessage, nil); err != nil {
				return
			}
		case <-client.done:
			return
		}
	}
}

// readPump 读取并丢弃客户端消息，用于检测断开和维持 pong 心跳。
func (client *wsClient) readPump() {
	defer client.close()
	client.connection.SetReadLimit(wsMaxMessageSize)
	_ = client.connection.SetReadDeadline(time.Now().Add(wsPongWait))
	client.connection.SetPongHandler(func(string) error {
		return client.connection.SetReadDeadline(time.Now().Add(wsPongWait))
	})
	for {
		if _, _, err := client.connection.ReadMessage(); err != nil {
			return
		}
	}
}

// Hub 管理所有远程 WebSocket 连接，按设备 ID 定向发送或广播事件。
type Hub struct {
	mu           sync.Mutex
	clients      map[string]map[*wsClient]struct{}
	total        int
	maxClients   int
	maxPerClient int
	queueSize    int
}

// newHub 创建具有连接数上限的事件推送中心。
func newHub() *Hub {
	return &Hub{
		clients:      make(map[string]map[*wsClient]struct{}),
		maxClients:   defaultMaxClients,
		maxPerClient: defaultMaxPerClient,
		queueSize:    defaultQueueSize,
	}
}

// register 注册连接；超过总数或单设备连接上限时返回 false。
func (hub *Hub) register(client *wsClient) bool {
	hub.mu.Lock()
	defer hub.mu.Unlock()
	if hub.maxClients > 0 && hub.total >= hub.maxClients {
		return false
	}
	byDevice := hub.clients[client.deviceID]
	if byDevice == nil {
		byDevice = make(map[*wsClient]struct{})
		hub.clients[client.deviceID] = byDevice
	}
	if hub.maxPerClient > 0 && len(byDevice) >= hub.maxPerClient {
		return false
	}
	byDevice[client] = struct{}{}
	hub.total++
	return true
}

// unregister 在连接断开后移除注册。
func (hub *Hub) unregister(client *wsClient) {
	hub.mu.Lock()
	byDevice := hub.clients[client.deviceID]
	if byDevice != nil {
		if _, exists := byDevice[client]; exists {
			delete(byDevice, client)
			hub.total--
		}
		if len(byDevice) == 0 {
			delete(hub.clients, client.deviceID)
		}
	}
	hub.mu.Unlock()
}

// enqueueLocked 投递消息，慢客户端队列满时移除并关闭连接，调用方需持有锁。
func (hub *Hub) enqueueLocked(client *wsClient, message []byte) {
	select {
	case client.send <- message:
	default:
		byDevice := hub.clients[client.deviceID]
		if byDevice != nil {
			delete(byDevice, client)
			if len(byDevice) == 0 {
				delete(hub.clients, client.deviceID)
			}
			hub.total--
		}
		client.close()
	}
}

// Broadcast 向所有已连接客户端广播事件。
func (hub *Hub) Broadcast(event string, data any) {
	message, err := marshalEventFrame(event, data)
	if err != nil {
		return
	}
	hub.mu.Lock()
	for _, byDevice := range hub.clients {
		for client := range byDevice {
			hub.enqueueLocked(client, message)
		}
	}
	hub.mu.Unlock()
}

// SendToClient 向指定设备的全部连接发送事件。
func (hub *Hub) SendToClient(deviceID, event string, data any) {
	if deviceID == "" {
		return
	}
	message, err := marshalEventFrame(event, data)
	if err != nil {
		return
	}
	hub.mu.Lock()
	for client := range hub.clients[deviceID] {
		hub.enqueueLocked(client, message)
	}
	hub.mu.Unlock()
}

// CloseClient 断开指定设备的全部连接。
func (hub *Hub) CloseClient(deviceID string) {
	hub.mu.Lock()
	byDevice := hub.clients[deviceID]
	clients := make([]*wsClient, 0, len(byDevice))
	for client := range byDevice {
		clients = append(clients, client)
		delete(byDevice, client)
		hub.total--
	}
	delete(hub.clients, deviceID)
	hub.mu.Unlock()
	for _, client := range clients {
		client.close()
	}
}

// CloseAll 断开所有远程连接。
func (hub *Hub) CloseAll() {
	hub.mu.Lock()
	var clients []*wsClient
	for deviceID, byDevice := range hub.clients {
		for client := range byDevice {
			clients = append(clients, client)
		}
		delete(hub.clients, deviceID)
	}
	hub.total = 0
	hub.mu.Unlock()
	for _, client := range clients {
		client.close()
	}
}

// marshalEventFrame 编码事件帧。
func marshalEventFrame(event string, data any) ([]byte, error) {
	return json.Marshal(eventFrame{Event: event, Data: data})
}
