// 程序入口。
//
// 【语法】package main 加上 func main() 才能编译成可以运行的程序。
// 基础写法的说明在 internal/store/store.go 开头，先看那个文件。

package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"sync"
	"syscall"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"team-ticket/go-service/internal/cache"
	"team-ticket/go-service/internal/github"
	"team-ticket/go-service/internal/httpapi"
	"team-ticket/go-service/internal/queue"
	"team-ticket/go-service/internal/store"
)

func main() {
	// 创建日志对象，按 JSON 格式输出到终端。
	logger := slog.New(slog.NewJSONHandler(os.Stdout, nil))
	// 【语法】先调用 run，再判断有没有错误。真正的启动逻辑放在 run 里，这样它可以直接 return 错误。
	if err := run(logger); err != nil {
		logger.Error("服务退出", "error", err)
		os.Exit(1)
	}
}

// 【语法】*slog.Logger 是“包名.类型名”，前面的 * 表示传指针，不复制整个对象。只返回一个 error。
func run(logger *slog.Logger) error {
	// 读取环境变量，类似 process.env.DATABASE_URL；没有设置时得到 ""。
	databaseURL := os.Getenv("DATABASE_URL")
	jwtSecret := os.Getenv("INTERNAL_JWT_SECRET")
	redisURL := os.Getenv("REDIS_URL")
	if databaseURL == "" || redisURL == "" || len(jwtSecret) < 32 {
		return errors.New("缺少 DATABASE_URL 或 REDIS_URL，或 INTERNAL_JWT_SECRET 不足 32 位")
	}
	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}

	// 收到 Ctrl+C 或容器停止信号时，ctx 会被取消
	// context.Background() 是最初的空 ctx，其他 ctx 都从它派生。
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	// 【语法】defer 表示“等当前函数结束时再执行”，类似 finally，常用来收尾和关闭资源。
	defer stop()

	poolConfig, err := pgxpool.ParseConfig(databaseURL)
	if err != nil {
		return fmt.Errorf("读取数据库地址: %w", err)
	}
	// 只要还有连接开着，就算没人用，Aurora 也不会自动暂停。默认空闲 30 分钟才关，这里改成 1 分钟。
	poolConfig.MaxConnIdleTime = time.Minute
	pool, err := pgxpool.NewWithConfig(ctx, poolConfig)
	if err != nil {
		return fmt.Errorf("创建数据库连接池: %w", err)
	}
	defer pool.Close()

	redisCache, err := cache.New(redisURL, logger)
	if err != nil {
		return err
	}
	defer redisCache.Close()

	// GITHUB_TOKEN 可以不填，只是每分钟能查的次数更少。
	gh := github.New("https://api.github.com", os.Getenv("GITHUB_TOKEN"), redisCache)

	db := store.New(pool)

	// 没有填队列地址时，抢单照常可用，消息先留在 outbox 表里，等填了地址再发送。
	var q *queue.Queue
	if queueURL := os.Getenv("SQS_QUEUE_URL"); queueURL == "" {
		logger.Warn("没有设置 SQS_QUEUE_URL，暂时不发送通知")
	} else if q, err = queue.New(ctx, queueURL, db, logger); err != nil {
		return err
	}

	// httpapi.New 返回处理请求的对象；[]byte(jwtSecret) 把字符串转成字节。各种 Timeout 防止慢连接一直占着资源。
	// 【语法】5 * time.Second 就是 5 秒，Go 的时间带单位，不用自己换算毫秒。
	server := &http.Server{
		Addr:              ":" + port,
		Handler:           httpapi.New(db, gh, redisCache, []byte(jwtSecret), logger),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       10 * time.Second,
		WriteTimeout:      15 * time.Second,
		IdleTimeout:       60 * time.Second,
	}

	// 【语法】WaitGroup 用来等一组 goroutine 结束。workers.Go(f) 在后台运行 f，workers.Wait() 等它们全部结束。
	var workers sync.WaitGroup
	if q != nil {
		workers.Go(func() { q.Publish(ctx) })
		workers.Go(func() { q.Consume(ctx) })
	}

	// 【语法】chan 是通道，用来在并发任务之间传数据。make 创建它，1 表示可以先存 1 个值。
	serveErr := make(chan error, 1)
	// 【语法】go 开一个 goroutine（很轻量的并发任务），让后面的函数在后台运行，不会卡住下面的代码。
	// func() { ... }() 是定义匿名函数并马上调用。serveErr <- x 是把 x 放进通道。
	// ListenAndServe 会一直运行，所以要放到后台。
	go func() { serveErr <- server.ListenAndServe() }()
	logger.Info("Go 服务已启动", "port", port)

	// 【语法】select 同时等多个通道，哪个先有消息就走哪个 case。
	// <-serveErr 是从通道取值：启动失败时有值；ctx.Done() 在收到停止信号时触发。
	select {
	case err := <-serveErr:
		return fmt.Errorf("启动 HTTP 服务: %w", err)
	case <-ctx.Done():
	}

	// 优雅停机：不再接新请求，最多等 10 秒让进行中的请求完成
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	err = server.Shutdown(shutdownCtx)
	if q != nil {
		// 等手上的消息处理完，再把最后几个请求产生的消息发出去。
		workers.Wait()
		// 上面可能已经用掉大部分时间，所以单独给 5 秒。
		flushCtx, cancelFlush := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancelFlush()
		if flushErr := q.Flush(flushCtx); flushErr != nil {
			logger.Warn("退出前没发完，下次启动时会继续发", "error", flushErr)
		}
	}
	return err
}
