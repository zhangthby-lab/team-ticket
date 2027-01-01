package queue

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"os"
	"path/filepath"
	"sort"
	"sync"
	"testing"
	"time"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/service/sqs"
	"github.com/aws/aws-sdk-go-v2/service/sqs/types"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"team-ticket/go-service/internal/store"
)

// go test 会同时运行不同的包，所以不能和 httpapi 的测试用同一个库。
const testDB = "team_ticket_queue_test"

// env 是一个测试要用的全部东西：数据库、两个队列，以及 wang 建好的一张工单（li 也在团队里）。
type env struct {
	pool             *pgxpool.Pool
	store            *store.Store
	queue            *Queue
	url, dlqURL      string
	teamID, ticketID string
}

func newEnv(t *testing.T) env {
	t.Helper()
	ctx := context.Background()
	adminURL := os.Getenv("TEST_ADMIN_DATABASE_URL")
	if adminURL == "" {
		adminURL = "postgresql://postgres:password@localhost:5433/postgres"
	}
	admin, err := pgx.Connect(ctx, adminURL)
	if err != nil {
		t.Fatalf("连接测试数据库失败，请先运行 pnpm db:start: %v", err)
	}
	defer admin.Close(ctx)
	for _, q := range []string{"DROP DATABASE IF EXISTS " + testDB + " WITH (FORCE)", "CREATE DATABASE " + testDB} {
		if _, err := admin.Exec(ctx, q); err != nil {
			t.Fatal(err)
		}
	}
	cfg, err := pgxpool.ParseConfig(adminURL)
	if err != nil {
		t.Fatal(err)
	}
	cfg.ConnConfig.Database = testDB
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	files, err := filepath.Glob("../../../../packages/db/src/migrations/*/migration.sql")
	if err != nil || len(files) == 0 {
		t.Fatalf("找不到迁移文件: %v", err)
	}
	sort.Strings(files)
	for _, f := range files {
		b, err := os.ReadFile(f)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := pool.Exec(ctx, string(b), pgx.QueryExecModeSimpleProtocol); err != nil {
			t.Fatalf("执行 %s: %v", f, err)
		}
	}
	if _, err := pool.Exec(ctx, `INSERT INTO "user" (id, name, email) VALUES ('wang','小王','w@test.dev'),('li','小李','l@test.dev')`); err != nil {
		t.Fatal(err)
	}

	// t.Setenv 只在这个测试里生效。固定指向本地模拟器，保证测试不会碰到真的 AWS。
	t.Setenv("AWS_ENDPOINT_URL_SQS", "http://localhost:9324")
	t.Setenv("AWS_REGION", "ap-southeast-2")
	t.Setenv("AWS_ACCESS_KEY_ID", "local")
	t.Setenv("AWS_SECRET_ACCESS_KEY", "local")
	s := store.New(pool)
	q, err := New(ctx, "", s, slog.New(slog.NewTextHandler(io.Discard, nil)))
	if err != nil {
		t.Fatal(err)
	}

	e := env{pool: pool, store: s, queue: q}
	name := fmt.Sprintf("test-%d", time.Now().UnixNano())
	e.dlqURL = createQueue(t, q.client, name+"-dlq", nil)
	attrs, err := q.client.GetQueueAttributes(ctx, &sqs.GetQueueAttributesInput{
		QueueUrl: aws.String(e.dlqURL), AttributeNames: []types.QueueAttributeName{types.QueueAttributeNameQueueArn},
	})
	if err != nil {
		t.Fatal(err)
	}
	// 可见性超时设成 1 秒，失败后很快就能再收到，测试不用等 30 秒。
	e.url = createQueue(t, q.client, name, map[string]string{
		"VisibilityTimeout": "1",
		"RedrivePolicy":     fmt.Sprintf(`{"deadLetterTargetArn":%q,"maxReceiveCount":"2"}`, attrs.Attributes["QueueArn"]),
	})
	q.url = e.url

	team, err := s.CreateTeam(ctx, "wang", "A 团队")
	if err != nil {
		t.Fatal(err)
	}
	if err := s.AddMember(ctx, "wang", team.ID, "l@test.dev"); err != nil {
		t.Fatal(err)
	}
	e.teamID = team.ID
	e.ticketID = e.newTicket(t)
	return e
}

func createQueue(t *testing.T, client *sqs.Client, name string, attrs map[string]string) string {
	t.Helper()
	out, err := client.CreateQueue(context.Background(), &sqs.CreateQueueInput{QueueName: aws.String(name), Attributes: attrs})
	if err != nil {
		t.Fatalf("创建测试队列失败，请先运行 pnpm db:start: %v", err)
	}
	t.Cleanup(func() {
		_, _ = client.DeleteQueue(context.Background(), &sqs.DeleteQueueInput{QueueUrl: out.QueueUrl})
	})
	return *out.QueueUrl
}

func (e env) newTicket(t *testing.T) string {
	t.Helper()
	ticket, err := e.store.CreateTicket(context.Background(), "wang", e.teamID, "打印机坏了", "", "normal")
	if err != nil {
		t.Fatal(err)
	}
	return ticket.ID
}

func (e env) claim(t *testing.T, user, ticketID string) {
	t.Helper()
	if _, err := e.store.ClaimTicket(context.Background(), user, e.teamID, ticketID); err != nil {
		t.Fatal(err)
	}
}

// start 在后台运行发送和接收，返回停止函数。停止函数会等两个都结束。
func (e env) start() (stop func()) {
	ctx, cancel := context.WithCancel(context.Background())
	var wg sync.WaitGroup
	wg.Go(func() { e.queue.Publish(ctx) })
	wg.Go(func() { e.queue.Consume(ctx) })
	return func() { cancel(); wg.Wait() }
}

func (e env) count(t *testing.T, table string) int {
	t.Helper()
	var n int
	if err := e.pool.QueryRow(context.Background(), "SELECT count(*) FROM "+table).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

// eventually 每 50 毫秒检查一次，10 秒内条件成立就通过。
func eventually(t *testing.T, what string, ok func() bool) {
	t.Helper()
	for deadline := time.Now().Add(10 * time.Second); time.Now().Before(deadline); time.Sleep(50 * time.Millisecond) {
		if ok() {
			return
		}
	}
	t.Fatalf("等了 10 秒还没有：%s", what)
}

// TestClaimNotifiesCreator 走完整条路：抢单 → outbox → SQS → 通知。
func TestClaimNotifiesCreator(t *testing.T) {
	e := newEnv(t)
	// 启动前就有积压，检查启动时会补发。
	e.claim(t, "li", e.ticketID)
	stop := e.start()
	defer stop()
	eventually(t, "启动时补发积压的消息", func() bool { return e.count(t, "notification") == 1 })

	// 启动后再抢一张，检查信号能叫醒发送任务。
	e.claim(t, "li", e.newTicket(t))
	eventually(t, "新消息马上发送", func() bool { return e.count(t, "notification") == 2 })
	if n := e.count(t, "outbox"); n != 0 {
		t.Errorf("发送成功后 outbox 应该是空的，还有 %d 条", n)
	}

	items, unread, err := e.store.ListNotifications(context.Background(), "wang")
	if err != nil || unread != 2 || len(items) != 2 {
		t.Fatalf("通知: %+v 未读 %d %v", items, unread, err)
	}
	if items[0].ActorName == nil || *items[0].ActorName != "小李" || items[0].TicketTitle != "打印机坏了" {
		t.Errorf("通知内容不对: %+v", items[0])
	}
	if _, unread, _ := e.store.ListNotifications(context.Background(), "li"); unread != 0 {
		t.Errorf("抢单的人不该收到通知")
	}
}

// TestNoNotification 检查不该通知的几种情况，并且它们不会被当成失败。
func TestNoNotification(t *testing.T) {
	e := newEnv(t)
	ctx := context.Background()
	id := "11111111-1111-4111-8111-111111111111"
	for name, event := range map[string]store.Event{
		"自己抢自己的": {ID: id, TicketID: e.ticketID, ActorID: "wang"},
		"工单已删除":  {ID: id, TicketID: id, ActorID: "li"},
	} {
		event.Kind = store.KindTicketClaimed
		if err := e.store.SaveNotification(ctx, event); err != nil {
			t.Errorf("%s: %v", name, err)
		}
	}
	if _, err := e.pool.Exec(ctx, `DELETE FROM team_member WHERE user_id = 'wang'`); err != nil {
		t.Fatal(err)
	}
	if err := e.store.SaveNotification(ctx, store.Event{ID: id, Kind: store.KindTicketClaimed, TicketID: e.ticketID, ActorID: "li"}); err != nil {
		t.Errorf("建单人已离开: %v", err)
	}
	if n := e.count(t, "notification"); n != 0 {
		t.Errorf("不该有通知，却有 %d 条", n)
	}
}

// TestDuplicateMessage 同一条消息收到 3 次，只能有一条通知。
func TestDuplicateMessage(t *testing.T) {
	e := newEnv(t)
	body, _ := json.Marshal(store.Event{ID: "22222222-2222-4222-8222-222222222222", Kind: store.KindTicketClaimed, TicketID: e.ticketID, ActorID: "li"})
	for range 3 {
		if err := e.queue.handle(context.Background(), string(body)); err != nil {
			t.Fatal(err)
		}
	}
	if n := e.count(t, "notification"); n != 1 {
		t.Errorf("应该只有 1 条通知，却有 %d 条", n)
	}
}

// TestBadMessageGoesToDLQ 处理不了的消息重试后进死信队列，并且不影响后面的正常消息。
func TestBadMessageGoesToDLQ(t *testing.T) {
	e := newEnv(t)
	ctx := context.Background()
	if _, err := e.queue.client.SendMessage(ctx, &sqs.SendMessageInput{QueueUrl: aws.String(e.url), MessageBody: aws.String("不是 JSON")}); err != nil {
		t.Fatal(err)
	}
	stop := e.start()
	defer stop()
	e.claim(t, "li", e.ticketID)
	eventually(t, "正常消息照常处理", func() bool { return e.count(t, "notification") == 1 })
	eventually(t, "坏消息进死信队列", func() bool {
		out, err := e.queue.client.ReceiveMessage(ctx, &sqs.ReceiveMessageInput{QueueUrl: aws.String(e.dlqURL)})
		return err == nil && len(out.Messages) == 1 && *out.Messages[0].Body == "不是 JSON"
	})
}

// TestSendFailureKeepsMessages SQS 出故障时抢单照常成功，消息留着，恢复后补发。
func TestSendFailureKeepsMessages(t *testing.T) {
	e := newEnv(t)
	e.queue.url = e.url + "-不存在"
	e.claim(t, "li", e.ticketID)
	if err := e.queue.Flush(context.Background()); err == nil {
		t.Fatal("发到不存在的队列应该报错")
	}
	if n := e.count(t, "outbox"); n != 1 {
		t.Fatalf("发送失败后消息应该还在，实际 %d 条", n)
	}
	e.queue.url = e.url
	if err := e.queue.Flush(context.Background()); err != nil {
		t.Fatal(err)
	}
	if n := e.count(t, "outbox"); n != 0 {
		t.Errorf("恢复后应该发完，还剩 %d 条", n)
	}
}

// TestConcurrentSend 两个容器同时发送 25 条，每条只能发一次。
func TestConcurrentSend(t *testing.T) {
	e := newEnv(t)
	ctx := context.Background()
	if _, err := e.pool.Exec(ctx, `INSERT INTO outbox (payload) SELECT '{"kind":"test"}' FROM generate_series(1, 25)`); err != nil {
		t.Fatal(err)
	}
	// 【语法】Mutex 是互斥锁：Lock 和 Unlock 之间，同一时刻只有一个 goroutine 能执行。
	var mu sync.Mutex
	seen := map[string]int{}
	send := func(_ context.Context, events []store.Event) ([]string, error) {
		mu.Lock()
		defer mu.Unlock()
		var ids []string
		for _, event := range events {
			seen[event.ID]++
			ids = append(ids, event.ID)
		}
		return ids, nil
	}
	var wg sync.WaitGroup
	for range 2 {
		wg.Go(func() {
			for e.count(t, "outbox") > 0 {
				if _, err := e.store.SendPending(ctx, 10, send); err != nil {
					t.Error(err)
					return
				}
			}
		})
	}
	wg.Wait()
	if len(seen) != 25 {
		t.Errorf("应该发出 25 条，实际 %d 条", len(seen))
	}
	for id, n := range seen {
		if n != 1 {
			t.Errorf("%s 发了 %d 次", id, n)
		}
	}
}
