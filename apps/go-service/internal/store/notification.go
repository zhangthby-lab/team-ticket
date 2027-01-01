package store

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
)

// KindTicketClaimed 表示“有人接手了你建的工单”。
const KindTicketClaimed = "ticket_claimed"

// Event 是放进消息队列的内容。只放 id，不放标题和名字，处理时再查最新的。
type Event struct {
	ID       string `json:"id"`
	Kind     string `json:"kind"`
	TicketID string `json:"ticketId"`
	ActorID  string `json:"actorId"`
}

// Notification 是页面上的一条通知。
type Notification struct {
	ID          string     `json:"id" db:"id"`
	Kind        string     `json:"kind" db:"kind"`
	TeamID      string     `json:"teamId" db:"team_id"`
	TicketID    string     `json:"ticketId" db:"ticket_id"`
	TicketTitle string     `json:"ticketTitle" db:"ticket_title"`
	ActorName   *string    `json:"actorName" db:"actor_name"`
	ReadAt      *time.Time `json:"readAt" db:"read_at"`
	CreatedAt   time.Time  `json:"createdAt" db:"created_at"`
}

// addEvent 把消息写进 outbox 表。必须传入业务操作的事务 tx，两边才会一起成功或一起撤销。
func addEvent(ctx context.Context, tx pgx.Tx, kind, ticketID, actorID string) error {
	// id 由数据库生成，jsonb_build_object 把几个值拼成 JSON。$1::text 是告诉数据库参数的类型。
	_, err := tx.Exec(ctx, `
		INSERT INTO outbox (payload)
		VALUES (jsonb_build_object('kind', $1::text, 'ticketId', $2::text, 'actorId', $3::text))`,
		kind, ticketID, actorID)
	if err != nil {
		return fmt.Errorf("写入待发送消息: %w", err)
	}
	return nil
}

// Events 返回一个通道：有新消息要发送时，能从里面收到信号。
//
// 不用“每秒查一次数据库”的办法，因为那样 Aurora 永远不会空闲，也就不会自动暂停。
//
// 【语法】<-chan 表示只能从这个通道接收。struct{} 是空结构体，不占内存，只用来表示“来信号了”。
func (s *Store) Events() <-chan struct{} { return s.events }

// signalEvents 发出信号。通道里已经有信号时直接跳过，不等待。
func (s *Store) signalEvents() {
	// 【语法】select 带 default：能放进去就放，放不进去就走 default，不会卡住。
	// struct{}{} 是创建一个空结构体的值。
	select {
	case s.events <- struct{}{}:
	default:
	}
}

// SendPending 取出最多 limit 条待发送的消息，交给 send 发送，再删掉发送成功的。
// send 返回发送成功的消息 id。返回值是成功的条数。
//
// 如果发送成功，但删除前程序崩了，下次会再发一遍。所以消息可能重复，接收方必须能处理重复。
func (s *Store) SendPending(ctx context.Context, limit int, send func(context.Context, []Event) ([]string, error)) (int, error) {
	sentCount := 0
	// 【语法】sendErr 声明在外面，回调里给它赋值，回调结束后还能用。
	var sendErr error
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		// FOR UPDATE 锁住取到的行，SKIP LOCKED 跳过别人锁住的行。
		// 这样两个容器同时发送时，各取各的，不会重复，也不用互相等。
		rows, err := tx.Query(ctx, `
			SELECT id::text, payload
			FROM outbox
			ORDER BY created_at
			LIMIT $1
			FOR UPDATE SKIP LOCKED`, limit)
		if err != nil {
			return fmt.Errorf("查询待发送消息: %w", err)
		}
		// 【语法】CollectRows 对每一行调用一次后面的函数，把返回值收集成切片。
		events, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (Event, error) {
			var id string
			var payload []byte
			if err := row.Scan(&id, &payload); err != nil {
				return Event{}, err
			}
			var event Event
			if err := json.Unmarshal(payload, &event); err != nil {
				return Event{}, err
			}
			event.ID = id
			return event, nil
		})
		if err != nil {
			return fmt.Errorf("读取待发送消息: %w", err)
		}
		if len(events) == 0 {
			return nil
		}

		// 先不返回 sendErr：一批里可能有的成功有的失败，成功的要先删掉。
		var sent []string
		sent, sendErr = send(ctx, events)
		if len(sent) == 0 {
			return nil
		}
		if _, err := tx.Exec(ctx, `DELETE FROM outbox WHERE id = ANY($1::uuid[])`, sent); err != nil {
			return fmt.Errorf("删除已发送消息: %w", err)
		}
		sentCount = len(sent)
		return nil
	})
	// 【语法】errors.Join 把两个错误合成一个；两个都是 nil 时结果也是 nil。
	return sentCount, errors.Join(err, sendErr)
}

// SaveNotification 根据消息写入通知。同一条消息处理多少次，结果都一样（幂等）。
//
// 下面几种情况不写入，也不算错误：工单已经删除、建工单的人已经离开团队、自己抢了自己建的工单。
func (s *Store) SaveNotification(ctx context.Context, event Event) error {
	_, err := s.pool.Exec(ctx, `
		INSERT INTO notification (id, user_id, ticket_id, actor_id, kind)
		SELECT $1, k.created_by, k.id, (SELECT id FROM "user" WHERE id = $3), $4
		FROM ticket k
		JOIN team_member m ON m.user_id = k.created_by AND m.team_id = k.team_id
		WHERE k.id = $2 AND k.created_by <> $3
		ON CONFLICT (id) DO NOTHING`,
		event.ID, event.TicketID, event.ActorID, event.Kind)
	if err != nil {
		return fmt.Errorf("写入通知: %w", err)
	}
	return nil
}

// ListNotifications 返回用户最新的 20 条通知和未读总数。离开团队后，那个团队的通知就看不到了。
// 【语法】返回三个值：通知、未读数、错误。
func (s *Store) ListNotifications(ctx context.Context, userID string) ([]Notification, int, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT n.id, n.kind, k.team_id, n.ticket_id, k.title AS ticket_title,
		       u.name AS actor_name, n.read_at, n.created_at
		FROM notification n
		JOIN ticket k ON k.id = n.ticket_id
		JOIN team_member m ON m.user_id = n.user_id AND m.team_id = k.team_id
		LEFT JOIN "user" u ON u.id = n.actor_id
		WHERE n.user_id = $1
		ORDER BY n.created_at DESC, n.id
		LIMIT 20`, userID)
	if err != nil {
		return nil, 0, fmt.Errorf("查询通知: %w", err)
	}
	items, err := pgx.CollectRows(rows, pgx.RowToStructByName[Notification])
	if err != nil {
		return nil, 0, fmt.Errorf("读取通知: %w", err)
	}

	var unread int
	err = s.pool.QueryRow(ctx, `
		SELECT count(*)
		FROM notification n
		JOIN ticket k ON k.id = n.ticket_id
		JOIN team_member m ON m.user_id = n.user_id AND m.team_id = k.team_id
		WHERE n.user_id = $1 AND n.read_at IS NULL`, userID).Scan(&unread)
	if err != nil {
		return nil, 0, fmt.Errorf("统计未读通知: %w", err)
	}
	return items, unread, nil
}

// ReadNotifications 把 before 以及更早的通知标成已读。
// 传时间而不是“全部已读”，是因为用户点开列表后才到的新通知，他还没看到。
func (s *Store) ReadNotifications(ctx context.Context, userID string, before time.Time) error {
	_, err := s.pool.Exec(ctx, `
		UPDATE notification
		SET read_at = now()
		WHERE user_id = $1 AND created_at <= $2 AND read_at IS NULL`, userID, before)
	if err != nil {
		return fmt.Errorf("标记已读: %w", err)
	}
	return nil
}
