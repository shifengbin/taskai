package remote

import (
	"sync"
	"time"
)

const (
	defaultMaxLoginFailures = 5
	defaultLoginLockPeriod  = 5 * time.Minute
	defaultLoginDelay       = 300 * time.Millisecond
)

type loginAttempt struct {
	failures    int
	lockedUntil time.Time
}

// loginLimiter 按来源 IP 统计连续登录失败次数并实施临时锁定。
type loginLimiter struct {
	mu           sync.Mutex
	attempts     map[string]*loginAttempt
	maxFailures  int
	lockPeriod   time.Duration
	failureDelay time.Duration
	now          func() time.Time
	sleep        func(time.Duration)
}

// newLoginLimiter 创建默认限流器。
func newLoginLimiter() *loginLimiter {
	return &loginLimiter{
		attempts:     make(map[string]*loginAttempt),
		maxFailures:  defaultMaxLoginFailures,
		lockPeriod:   defaultLoginLockPeriod,
		failureDelay: defaultLoginDelay,
		now:          time.Now,
		sleep:        time.Sleep,
	}
}

// locked 返回来源 IP 是否处于锁定期以及剩余等待时间。
func (limiter *loginLimiter) locked(ip string) (bool, time.Duration) {
	limiter.mu.Lock()
	defer limiter.mu.Unlock()
	attempt := limiter.attempts[ip]
	if attempt == nil || attempt.lockedUntil.IsZero() {
		return false, 0
	}
	now := limiter.now()
	if !now.Before(attempt.lockedUntil) {
		delete(limiter.attempts, ip)
		return false, 0
	}
	return true, attempt.lockedUntil.Sub(now)
}

// recordFailure 记录一次登录失败，达到阈值后开始锁定并返回剩余锁定时长。
func (limiter *loginLimiter) recordFailure(ip string) (bool, time.Duration) {
	limiter.mu.Lock()
	defer limiter.mu.Unlock()
	now := limiter.now()
	attempt := limiter.attempts[ip]
	if attempt == nil || (!attempt.lockedUntil.IsZero() && !now.Before(attempt.lockedUntil)) {
		attempt = &loginAttempt{}
		limiter.attempts[ip] = attempt
	}
	attempt.failures++
	if attempt.failures >= limiter.maxFailures {
		attempt.lockedUntil = now.Add(limiter.lockPeriod)
		return true, limiter.lockPeriod
	}
	return false, 0
}

// recordSuccess 清零来源 IP 的连续失败计数。
func (limiter *loginLimiter) recordSuccess(ip string) {
	limiter.mu.Lock()
	delete(limiter.attempts, ip)
	limiter.mu.Unlock()
}

// delay 返回一次失败需要增加的响应延迟。
func (limiter *loginLimiter) delay() time.Duration {
	if limiter.failureDelay <= 0 {
		return 0
	}
	return limiter.failureDelay
}

// sleepDelay 按配置延迟失败响应。
func (limiter *loginLimiter) sleepDelay() {
	delay := limiter.delay()
	if delay > 0 {
		limiter.sleep(delay)
	}
}
