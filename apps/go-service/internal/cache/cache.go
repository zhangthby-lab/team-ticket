// Package cache 负责读写 Redis：缓存和限流。
//
// Redis 是把数据放在内存里的数据库，很快，而且所有 Go 实例共用一份。
// 它在这里只是“锦上添花”：Redis 挂了，网站照常能用，只是没有缓存、暂时不限流。
package cache

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"time"

	"github.com/redis/go-redis/v9"
)

type Cache struct {
	rdb    *redis.Client
	logger *slog.Logger
}

// New 创建 Redis 客户端，它自带连接池。这里不会马上连接，第一次用时才连。
func New(redisURL string, logger *slog.Logger) (*Cache, error) {
	options, err := redis.ParseURL(redisURL)
	if err != nil {
		return nil, fmt.Errorf("REDIS_URL 格式不正确: %w", err)
	}
	// Redis 正常时不到 1 毫秒就返回。等 300 毫秒还没结果，就当它挂了，不要拖慢整个请求。
	options.DialTimeout = 300 * time.Millisecond
	options.ReadTimeout = 300 * time.Millisecond
	options.WriteTimeout = 300 * time.Millisecond
	options.PoolTimeout = 300 * time.Millisecond
	options.MaxRetries = -1   // -1 表示不自动重试
	options.DialerRetries = 1 // 连不上也只试 1 次，默认会反复重连
	return &Cache{rdb: redis.NewClient(options), logger: logger}, nil
}

func (c *Cache) Close() error { return c.rdb.Close() }

// Get 从缓存取出 key 对应的数据，放进 dst。返回 false 表示没有，或者 Redis 出错。
func (c *Cache) Get(ctx context.Context, key string, dst any) bool {
	data, err := c.rdb.Get(ctx, key).Bytes()
	// redis.Nil 表示没有这个键，是正常情况，不用写日志。
	if errors.Is(err, redis.Nil) {
		return false
	}
	if err == nil {
		err = json.Unmarshal(data, dst)
	}
	if err != nil {
		c.logger.WarnContext(ctx, "读取缓存失败", "key", key, "error", err)
		return false
	}
	return true
}

// Set 把数据转成 JSON 存进缓存，过了 ttl 会自动删除。
func (c *Cache) Set(ctx context.Context, key string, value any, ttl time.Duration) {
	data, err := json.Marshal(value)
	if err == nil {
		err = c.rdb.Set(ctx, key, data, ttl).Err()
	}
	if err != nil {
		c.logger.WarnContext(ctx, "写入缓存失败", "key", key, "error", err)
	}
}
