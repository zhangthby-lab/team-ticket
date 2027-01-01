// 【语法】Go 小抄（标了【语法】的注释都是讲 Go 写法的，看熟了可以删）
//   :=            声明新变量并赋值，类型自动推断，类似 JS 的 let x = ...
//   =             给已经存在的变量重新赋值
//   nil           空值，类似 null
//   *T            指针类型：保存“T 在内存里的地址”
//   &x            取 x 的地址，得到一个指针
//   []T           T 的切片，类似 TS 的 T[]
//   大写开头的名字  别的包可以用，类似 export；小写开头只能在本包里用
// Go 没有 try/catch：函数把错误当成普通返回值交回来，所以到处是 if err != nil。

// Package store 负责所有数据库读写。
// 【语法】每个文件开头都要写包名。同一个文件夹是同一个包，里面的文件互相用不需要 import。
package store

// 【语法】导入别的包。上面一组是 Go 自带的，下面一组是第三方的。导入了却不用会编译报错。
import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// ErrNotFound 表示数据不存在，或当前用户无权看到它。
// 两种情况故意不区分，避免别人试探出哪些团队存在。
// 【语法】var 声明变量，可以写在函数外面，:= 只能写在函数里面。
var ErrNotFound = errors.New("不存在或无权访问")

// ErrClaimed 表示工单已经被接走，或已经关闭，不能再抢。
var ErrClaimed = errors.New("工单已被接走或已关闭")

// ErrVersionConflict 表示用户打开编辑后，内容已经被别人改过。
var ErrVersionConflict = errors.New("工单内容已被别人修改")

// ErrTicketClosed 表示工单已关闭，不能再修改。
var ErrTicketClosed = errors.New("工单已关闭")

// 【语法】type 名字 struct 定义一种数据结构，类似 TS 的 interface。每行是“字段名 类型”，类型写在后面。
// 反引号里的叫标签（tag）：json 决定转成 JSON 时的字段名，db 决定对应数据库的哪一列。
type Team struct {
	ID        string    `json:"id" db:"id"`
	Name      string    `json:"name" db:"name"`
	Role      string    `json:"role" db:"role"`
	CreatedAt time.Time `json:"createdAt" db:"created_at"`
}

type Ticket struct {
	ID          string `json:"id" db:"id"`
	Title       string `json:"title" db:"title"`
	Description string `json:"description" db:"description"`
	Status      string `json:"status" db:"status"`
	Priority    string `json:"priority" db:"priority"`
	Version     int    `json:"version" db:"version"`
	// 【语法】*string 是字符串指针，可以是 nil，类似 string | null。普通 string 不能为空值，默认是 ""。
	AssigneeID   *string   `json:"assigneeId" db:"assignee_id"`
	AssigneeName *string   `json:"assigneeName" db:"assignee_name"`
	CreatedAt    time.Time `json:"createdAt" db:"created_at"`
}

// Store 负责读写数据库。
// 【语法】字段小写开头，所以别的包碰不到，类似 private。
type Store struct {
	pool *pgxpool.Pool
	// 有新消息要发送时，往里放一个信号，见 notification.go
	events chan struct{}
}

// 【语法】func 函数名(参数名 类型) 返回类型。Go 没有 class 和 constructor，习惯写一个 New 函数来创建对象。
// &Store{...} 表示创建一个 Store，并返回它的指针。make(chan struct{}, 1) 创建能存 1 个信号的通道。
func New(pool *pgxpool.Pool) *Store { return &Store{pool: pool, events: make(chan struct{}, 1)} }

// CreateTeam 创建团队，并把创建者设为管理员。
// 两次写入放在同一个事务里：要么都成功，要么都不生效。
//
// 【语法】函数名前面的 (s *Store) 叫接收者，表示这是 Store 的方法，s 相当于 JS 的 this。
// ctx 用来传递“取消”和“超时”信号，类似 AbortSignal，按惯例放在第一个参数。
// 【语法】userID, name string 是简写，两个参数都是 string。
// (Team, error) 表示一次返回两个值：结果和错误。
func (s *Store) CreateTeam(ctx context.Context, userID, name string) (Team, error) {
	// 【语法】创建一个 Team。没写的字段自动是零值：字符串是 ""，数字是 0，指针是 nil。
	team := Team{Name: name, Role: "admin"}
	// 【语法】把一个匿名函数当参数传进去，类似 JS 的回调。tx 就是这个事务。
	// 回调返回 nil 就提交（COMMIT），返回错误就全部撤销（ROLLBACK）。
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		// $1、$2 是占位符，依次对应后面的 name、userID。参数和 SQL 分开传，可以防 SQL 注入。
		err := tx.QueryRow(ctx,
			`INSERT INTO team (name, created_by) VALUES ($1, $2) RETURNING id, created_at`,
			name, userID,
		// 【语法】Scan 把查到的列依次填进变量。传 &（地址）它才能改到原来的变量，不传地址只会改到副本。
		).Scan(&team.ID, &team.CreatedAt)
		if err != nil {
			// 【语法】%w 把原始错误包在新错误里，外层以后还能用 errors.Is 认出它。
			return fmt.Errorf("写入团队: %w", err)
		}
		// 【语法】Exec 用来执行不需要读取结果行的 SQL。它返回两个值，_ 表示第一个不要。
		// 这里用 = 而不是 :=，因为 err 前面已经声明过。
		_, err = tx.Exec(ctx,
			`INSERT INTO team_member (user_id, team_id, role) VALUES ($1, $2, 'admin')`,
			userID, team.ID,
		)
		if err != nil {
			return fmt.Errorf("写入团队成员: %w", err)
		}
		return nil
	})
	// 【语法】同时返回两个值。调用方这样接：team, err := s.CreateTeam(...)
	return team, err
}

// ListTeams 返回用户加入的所有团队。
// 【语法】[]Team 是 Team 的切片，类似 TS 的 Team[]。
func (s *Store) ListTeams(ctx context.Context, userID string) ([]Team, error) {
	// 【语法】反引号字符串可以换行，类似 JS 的模板字符串，但不能写 ${} 插值。
	rows, err := s.pool.Query(ctx, `
		SELECT t.id, t.name, m.role, t.created_at
		FROM team_member m
		JOIN team t ON t.id = m.team_id
		WHERE m.user_id = $1
		ORDER BY t.created_at DESC, t.id`, userID)
	if err != nil {
		return nil, fmt.Errorf("查询团队: %w", err)
	}
	// 【语法】[Team] 是泛型参数，类似 TS 的 <Team>。这句把每一行按 db 标签转成 Team，再收集成切片。
	return pgx.CollectRows(rows, pgx.RowToStructByName[Team])
}

// GetTeam 返回团队和当前用户在其中的角色；不是成员时返回 ErrNotFound。
func (s *Store) GetTeam(ctx context.Context, userID, teamID string) (Team, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT t.id, t.name, m.role, t.created_at
		FROM team_member m
		JOIN team t ON t.id = m.team_id
		WHERE m.user_id = $1 AND m.team_id = $2`, userID, teamID)
	if err != nil {
		// 【语法】Team{} 是空的 Team。Team 不是指针，不能返回 nil，所以出错时用空值占位。
		return Team{}, fmt.Errorf("查询团队: %w", err)
	}
	team, err := pgx.CollectExactlyOneRow(rows, pgx.RowToStructByName[Team])
	// 【语法】errors.Is 判断是不是某种错误，被 %w 包过也认得出，所以不要用 == 比较。
	if errors.Is(err, pgx.ErrNoRows) {
		return Team{}, ErrNotFound
	}
	return team, err
}

// ListTickets 先确认用户是成员，再返回最新的 100 张工单。
func (s *Store) ListTickets(ctx context.Context, userID, teamID string) ([]Ticket, error) {
	// 【语法】if 里可以先执行一句再判断，用分号隔开。这里的 err 只在这个 if 里有效。
	if _, err := s.GetTeam(ctx, userID, teamID); err != nil {
		return nil, err
	}
	rows, err := s.pool.Query(ctx, `
		SELECT k.id, k.title, k.description, k.status, k.priority, k.version, k.assignee_id,
		       u.name AS assignee_name, k.created_at
		FROM ticket k
		LEFT JOIN "user" u ON u.id = k.assignee_id
		WHERE k.team_id = $1
		ORDER BY k.created_at DESC, k.id
		LIMIT 100`, teamID)
	if err != nil {
		return nil, fmt.Errorf("查询工单: %w", err)
	}
	return pgx.CollectRows(rows, pgx.RowToStructByName[Ticket])
}

// CreateTicket 把权限检查写进同一条 SQL：不是团队成员时查不到行，也就插不进去。
func (s *Store) CreateTicket(ctx context.Context, userID, teamID, title, description, priority string) (Ticket, error) {
	ticket := Ticket{Title: title, Description: description, Priority: priority}
	err := s.pool.QueryRow(ctx, `
		INSERT INTO ticket (team_id, title, description, priority, created_by)
		SELECT m.team_id, $3, $4, $5, m.user_id
		FROM team_member m
		WHERE m.user_id = $1 AND m.team_id = $2
		RETURNING id, status, version, created_at`,
		userID, teamID, title, description, priority,
	).Scan(&ticket.ID, &ticket.Status, &ticket.Version, &ticket.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return Ticket{}, ErrNotFound
	}
	if err != nil {
		return Ticket{}, fmt.Errorf("写入工单: %w", err)
	}
	return ticket, nil
}

// ClaimTicket 抢单：同一张工单只有一个人能抢到。
//
// “检查有没有人接”和“写上自己”是同一条 UPDATE，中间没有空档。
// 两个人同时抢时，数据库会锁住这一行，后到的人等前一个提交后重新检查条件，
// 这时 assignee_id 已经不是空的，所以改到 0 行。
//
// 抢单和“通知建单人”的消息写在同一个事务里：要么都成功，要么都不生效。
// 不在这里直接发 SQS，因为数据库和 SQS 不能放进同一个事务，中间崩了就会少发或多发。
func (s *Store) ClaimTicket(ctx context.Context, userID, teamID, ticketID string) (Ticket, error) {
	var ticket Ticket
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `
			UPDATE ticket
			SET assignee_id = $1, status = 'in_progress', updated_at = now()
			WHERE id = $2
			  AND team_id = $3
			  AND assignee_id IS NULL
			  AND status = 'open'
			  AND EXISTS (SELECT 1 FROM team_member WHERE user_id = $1 AND team_id = $3)
			RETURNING id, title, description, status, priority, version, assignee_id,
			          (SELECT name FROM "user" WHERE id = $1) AS assignee_name, created_at`,
			userID, ticketID, teamID)
		if err != nil {
			return err
		}
		// 【语法】这里用 =，给外面的 ticket 赋值；用 := 会新建一个只在回调里有效的变量。
		ticket, err = pgx.CollectExactlyOneRow(rows, pgx.RowToStructByName[Ticket])
		if err != nil {
			return err
		}
		return addEvent(ctx, tx, KindTicketClaimed, ticketID, userID)
	})
	if err == nil {
		// 事务提交以后才发信号，否则发送的那边还查不到这条消息。
		s.signalEvents()
		return ticket, nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return Ticket{}, fmt.Errorf("抢单: %w", err)
	}

	// 改到 0 行，再查一次原因：是看不到这张工单，还是已经被接走。
	ticket, err = s.getTicket(ctx, userID, teamID, ticketID)
	if err != nil {
		return Ticket{}, err
	}
	// 已经是自己的，说明是重复点击或超时后重试，也算成功（幂等）。
	// 【语法】AssigneeID 是指针，*ticket.AssigneeID 取出它指向的字符串。
	// 要先判断不是 nil，否则对 nil 取值，程序会崩溃（panic）。
	if ticket.AssigneeID != nil && *ticket.AssigneeID == userID && ticket.Status == "in_progress" {
		return ticket, nil
	}
	return Ticket{}, ErrClaimed
}

// UpdateTicket 修改标题、描述和优先级。priority 是空字符串时保持原来的值。version 是用户打开编辑时看到的版本号（乐观锁）。
//
// 只有版本没变时才能保存，并且把版本加 1。如果别人先保存过，版本已经变了，
// 就改到 0 行，这样不会悄悄覆盖别人的修改。
func (s *Store) UpdateTicket(ctx context.Context, userID, teamID, ticketID, title, description, priority string, version int) (Ticket, error) {
	rows, err := s.pool.Query(ctx, `
		UPDATE ticket
		SET title = $4, description = $5, priority = COALESCE(NULLIF($7, ''), priority),
		    version = version + 1, updated_at = now()
		WHERE id = $2
		  AND team_id = $3
		  AND version = $6
		  AND status <> 'closed'
		  AND EXISTS (SELECT 1 FROM team_member WHERE user_id = $1 AND team_id = $3)
		RETURNING id, title, description, status, priority, version, assignee_id,
		          (SELECT name FROM "user" WHERE id = ticket.assignee_id) AS assignee_name, created_at`,
		userID, ticketID, teamID, title, description, version, priority)
	if err != nil {
		return Ticket{}, fmt.Errorf("修改工单: %w", err)
	}
	ticket, err := pgx.CollectExactlyOneRow(rows, pgx.RowToStructByName[Ticket])
	if err == nil {
		return ticket, nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return Ticket{}, fmt.Errorf("修改工单: %w", err)
	}

	// 改到 0 行，再查一次原因，好给用户准确的提示。
	ticket, err = s.getTicket(ctx, userID, teamID, ticketID)
	if err != nil {
		return Ticket{}, err
	}
	if ticket.Status == "closed" {
		return Ticket{}, ErrTicketClosed
	}
	return Ticket{}, ErrVersionConflict
}

// CloseTicket 关闭工单。已经关闭的再关一次也算成功（幂等），所以不需要检查版本号。
func (s *Store) CloseTicket(ctx context.Context, userID, teamID, ticketID string) (Ticket, error) {
	_, err := s.pool.Exec(ctx, `
		UPDATE ticket
		SET status = 'closed', updated_at = now()
		WHERE id = $2
		  AND team_id = $3
		  AND status <> 'closed'
		  AND EXISTS (SELECT 1 FROM team_member WHERE user_id = $1 AND team_id = $3)`,
		userID, ticketID, teamID)
	if err != nil {
		return Ticket{}, fmt.Errorf("关闭工单: %w", err)
	}
	// 不是成员或工单不存在时，上面改到 0 行，这里会返回 ErrNotFound。
	return s.getTicket(ctx, userID, teamID, ticketID)
}

// getTicket 返回一张工单；工单不存在或用户不是团队成员时返回 ErrNotFound。
func (s *Store) getTicket(ctx context.Context, userID, teamID, ticketID string) (Ticket, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT k.id, k.title, k.description, k.status, k.priority, k.version, k.assignee_id,
		       u.name AS assignee_name, k.created_at
		FROM ticket k
		JOIN team_member m ON m.team_id = k.team_id AND m.user_id = $1
		LEFT JOIN "user" u ON u.id = k.assignee_id
		WHERE k.id = $2 AND k.team_id = $3`, userID, ticketID, teamID)
	if err != nil {
		return Ticket{}, fmt.Errorf("查询工单: %w", err)
	}
	ticket, err := pgx.CollectExactlyOneRow(rows, pgx.RowToStructByName[Ticket])
	if errors.Is(err, pgx.ErrNoRows) {
		return Ticket{}, ErrNotFound
	}
	return ticket, err
}
