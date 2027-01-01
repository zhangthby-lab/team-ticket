// Package queue 负责把消息发到 SQS，再从 SQS 取出来处理。
//
// 整个过程：
//
//	抢单的事务里写 outbox 表 → Publish 发到 SQS → Consume 取出来写通知表
//
// SQS 保证消息至少送到一次，但可能重复，所以处理要做成幂等：重复处理不会多出通知。
package queue

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"time"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/config"
	"github.com/aws/aws-sdk-go-v2/service/sqs"
	"github.com/aws/aws-sdk-go-v2/service/sqs/types"

	"team-ticket/go-service/internal/store"
)

// SQS 规定一批最多 10 条。
const batchSize = 10

// Queue 保存收发消息要用的东西。
type Queue struct {
	client *sqs.Client
	url    string
	store  *store.Store
	logger *slog.Logger
}

// New 创建 SQS 客户端。权限从环境里自动找：本地用环境变量，ECS 上用任务角色，代码里不写密钥。
func New(ctx context.Context, url string, s *store.Store, logger *slog.Logger) (*Queue, error) {
	cfg, err := config.LoadDefaultConfig(ctx)
	if err != nil {
		return nil, fmt.Errorf("读取 AWS 配置: %w", err)
	}
	return &Queue{client: sqs.NewFromConfig(cfg), url: url, store: s, logger: logger}, nil
}

// Publish 一直运行：启动时先发一遍积压的消息，之后每次收到信号就发送。ctx 取消后结束。
func (q *Queue) Publish(ctx context.Context) {
	backoff := time.Second
	for {
		// 【语法】var 声明一个通道但不赋值，它是 nil。从 nil 通道接收会一直等，等于关掉这个 case。
		var retry <-chan time.Time
		if err := q.Flush(ctx); err != nil {
			if ctx.Err() != nil {
				return
			}
			q.logger.Error("发送消息失败，稍后重试", "error", err, "retryIn", backoff.String())
			// 【语法】time.After 返回一个通道，过了这段时间会收到一个值，类似 setTimeout。
			retry = time.After(backoff)
			// 失败一次就把等待时间翻倍，最多 1 分钟，避免对方出故障时还一直猛发。
			backoff = min(backoff*2, time.Minute)
		} else {
			backoff = time.Second
		}

		select {
		case <-ctx.Done():
			return
		case <-q.store.Events():
		case <-retry:
		}
	}
}

// Flush 把现在积压的消息全部发完。程序退出前也会调用一次。
func (q *Queue) Flush(ctx context.Context) error {
	for {
		// 【语法】q.send 后面没有括号，是把方法当参数传进去。
		sent, err := q.store.SendPending(ctx, batchSize, q.send)
		if err != nil {
			return err
		}
		// 不满一批，说明已经没有积压了。
		if sent < batchSize {
			return nil
		}
	}
}

// send 发送一批消息，返回发送成功的消息 id。
func (q *Queue) send(ctx context.Context, events []store.Event) ([]string, error) {
	// 发送期间数据库的行是锁住的，所以最多等 5 秒。
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()

	// 【语法】make([]T, 0, n) 创建长度 0、预留 n 个位置的切片，后面用 append 往里加。
	entries := make([]types.SendMessageBatchRequestEntry, 0, len(events))
	for _, event := range events {
		body, err := json.Marshal(event)
		if err != nil {
			return nil, fmt.Errorf("生成消息: %w", err)
		}
		// 【语法】aws.String 把 string 变成 *string，AWS 的参数大多要指针，用 nil 表示没填。
		entries = append(entries, types.SendMessageBatchRequestEntry{
			Id:          aws.String(event.ID),
			MessageBody: aws.String(string(body)),
		})
	}
	out, err := q.client.SendMessageBatch(ctx, &sqs.SendMessageBatchInput{QueueUrl: aws.String(q.url), Entries: entries})
	if err != nil {
		return nil, fmt.Errorf("发送到 SQS: %w", err)
	}

	// 请求成功不代表每条都成功，要分开看。
	sent := make([]string, 0, len(out.Successful))
	for _, entry := range out.Successful {
		sent = append(sent, aws.ToString(entry.Id))
	}
	if len(out.Failed) > 0 {
		return sent, fmt.Errorf("有 %d 条没发出去，第一条的原因: %s", len(out.Failed), aws.ToString(out.Failed[0].Message))
	}
	return sent, nil
}

// Consume 一直从 SQS 取消息来处理。ctx 取消后，会先处理完手上的这一批再结束。
func (q *Queue) Consume(ctx context.Context) {
	for ctx.Err() == nil {
		out, err := q.client.ReceiveMessage(ctx, &sqs.ReceiveMessageInput{
			QueueUrl:            aws.String(q.url),
			MaxNumberOfMessages: batchSize,
			// 长轮询：没有消息时最多等 20 秒再返回。请求次数少，省钱，来了消息也能马上收到。
			WaitTimeSeconds: 20,
		})
		if err != nil {
			if ctx.Err() != nil {
				return
			}
			q.logger.Error("接收消息失败，5 秒后重试", "error", err)
			select {
			case <-ctx.Done():
			case <-time.After(5 * time.Second):
			}
			continue
		}
		for _, message := range out.Messages {
			// 【语法】WithoutCancel：程序开始退出时，正在处理的这条不会被打断。
			q.process(context.WithoutCancel(ctx), message)
		}
	}
}

// process 处理一条消息。成功才删除；失败就不管它，过一会儿 SQS 会再给一次，
// 失败次数到了上限，SQS 自动把它移到死信队列（DLQ）。次数在 AWS 上设置。
func (q *Queue) process(ctx context.Context, message types.Message) {
	// 一批 10 条，每条最多 2 秒，合计要小于队列的可见性超时（30 秒），否则还没处理完就会被再发一次。
	ctx, cancel := context.WithTimeout(ctx, 2*time.Second)
	defer cancel()

	if err := q.handle(ctx, aws.ToString(message.Body)); err != nil {
		q.logger.Error("处理消息失败", "messageId", aws.ToString(message.MessageId), "error", err)
		return
	}
	_, err := q.client.DeleteMessage(ctx, &sqs.DeleteMessageInput{QueueUrl: aws.String(q.url), ReceiptHandle: message.ReceiptHandle})
	if err != nil {
		// 没删掉也没关系，再收到一次时，通知表的主键会挡住重复。
		q.logger.Warn("删除消息失败", "messageId", aws.ToString(message.MessageId), "error", err)
	}
}

// handle 解析消息，按类型处理。
func (q *Queue) handle(ctx context.Context, body string) error {
	var event store.Event
	if err := json.Unmarshal([]byte(body), &event); err != nil {
		return fmt.Errorf("消息格式不对: %w", err)
	}
	// 【语法】Go 的 switch 每个 case 自动结束，不用写 break。
	switch event.Kind {
	case store.KindTicketClaimed:
		return q.store.SaveNotification(ctx, event)
	default:
		return errors.New("不认识的消息类型: " + event.Kind)
	}
}
