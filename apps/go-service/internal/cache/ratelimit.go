package cache

import (
	"context"
	"time"

	"github.com/google/uuid"
	"github.com/redis/go-redis/v9"
)

// slidingWindow 是滑动窗口限流：只看“最近一段时间”内有几次。
//
// 每个用户有一张清单（Redis 的有序集合），每次请求记一条，按时间排好序：
//  1. 删掉一分钟以前的记录
//  2. 数一数还剩几条
//  3. 没到上限：记下这一次，返回 0，表示放行
//  4. 到了上限：返回还要等多少毫秒，也就是最早那条记录过期的时间
//
// 这是一段 Lua 脚本，在 Redis 里运行。Redis 执行脚本时不会插入别的命令，
// 所以这 4 步中间没有空档，和“检查、写入放进同一条 SQL”是一个道理。
// 时间用 Redis 自己的，这样几个 Go 实例的时钟不一致也没关系。
//
// KEYS[1] 清单的名字；ARGV[1] 窗口长度（毫秒）；ARGV[2] 上限；ARGV[3] 这次请求的编号
var slidingWindow = redis.NewScript(`
local time = redis.call('TIME')
local now = time[1] * 1000 + math.floor(time[2] / 1000)
local window = tonumber(ARGV[1])

redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now - window)
if redis.call('ZCARD', KEYS[1]) < tonumber(ARGV[2]) then
  redis.call('ZADD', KEYS[1], now, ARGV[3])
  redis.call('PEXPIRE', KEYS[1], window)
  return 0
end
local oldest = redis.call('ZRANGE', KEYS[1], 0, 0, 'WITHSCORES')
return tonumber(oldest[2]) + window - now
`)

// Allow 检查 key 在最近 window 时间内有没有超过 limit 次。
// 返回 0 表示放行，大于 0 表示还要等多久。
//
// Redis 出错时选择放行：限流是为了保护系统，不应该因为它自己坏了，让所有人都用不了。
func (c *Cache) Allow(ctx context.Context, key string, limit int, window time.Duration) time.Duration {
	// 【语法】[]string{key} 创建只有一个元素的切片。
	wait, err := slidingWindow.Run(ctx, c.rdb, []string{key},
		window.Milliseconds(), limit, uuid.NewString()).Int64()
	if err != nil {
		c.logger.WarnContext(ctx, "限流检查失败，先放行", "key", key, "error", err)
		return 0
	}
	// 【语法】time.Duration(wait) 是类型转换，把数字变成时间类型，再乘以单位“毫秒”。
	return time.Duration(wait) * time.Millisecond
}
