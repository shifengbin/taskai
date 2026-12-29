package agent

import "sync"

// flightGroup 合并同一时刻的重复并发请求，避免重复解析原生历史或构建大详情。
type flightGroup struct {
	mu    sync.Mutex
	calls map[string]*flightCall
}

type flightCall struct {
	wg  sync.WaitGroup
	val any
	err error
}

func (group *flightGroup) Do(key string, fn func() (any, error)) (any, error) {
	group.mu.Lock()
	if group.calls == nil {
		group.calls = make(map[string]*flightCall)
	}
	if call, found := group.calls[key]; found {
		group.mu.Unlock()
		call.wg.Wait()
		return call.val, call.err
	}
	call := &flightCall{}
	call.wg.Add(1)
	group.calls[key] = call
	group.mu.Unlock()

	call.val, call.err = fn()
	call.wg.Done()

	group.mu.Lock()
	delete(group.calls, key)
	group.mu.Unlock()
	return call.val, call.err
}
