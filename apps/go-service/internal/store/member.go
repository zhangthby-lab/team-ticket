package store

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
)

// 【语法】多个 var 可以放在一个括号里一起声明。
var (
	// ErrForbidden 表示是团队成员，但角色权限不够。
	ErrForbidden = errors.New("只有管理员能操作")
	// ErrUserNotFound 表示没有用这个邮箱注册的用户。
	ErrUserNotFound = errors.New("用户不存在")
	// ErrAlreadyMember 表示这个人已经在团队里。
	ErrAlreadyMember = errors.New("已经是成员")
	// ErrMemberNotFound 表示要操作的人不在团队里。
	ErrMemberNotFound = errors.New("成员不存在")
	// ErrLastAdmin 表示操作后团队会没有管理员。
	ErrLastAdmin = errors.New("至少要有一个管理员")
)

type Member struct {
	UserID   string    `json:"userId" db:"user_id"`
	Name     string    `json:"name" db:"name"`
	Email    string    `json:"email" db:"email"`
	Role     string    `json:"role" db:"role"`
	JoinedAt time.Time `json:"joinedAt" db:"joined_at"`
}

// ListMembers 返回团队的所有成员，只有成员自己能看。
func (s *Store) ListMembers(ctx context.Context, userID, teamID string) ([]Member, error) {
	if _, err := s.GetTeam(ctx, userID, teamID); err != nil {
		return nil, err
	}
	rows, err := s.pool.Query(ctx, `
		SELECT m.user_id, u.name, u.email, m.role, m.created_at AS joined_at
		FROM team_member m
		JOIN "user" u ON u.id = m.user_id
		WHERE m.team_id = $1
		ORDER BY m.created_at, m.user_id`, teamID)
	if err != nil {
		return nil, fmt.Errorf("查询成员: %w", err)
	}
	return pgx.CollectRows(rows, pgx.RowToStructByName[Member])
}

// AddMember 用邮箱把已注册的用户加进团队，新成员都是普通成员。
//
// 从用户表查出这个人，再插入关联表；条件里检查操作的人是不是管理员。
// ON CONFLICT DO NOTHING：已经是成员时，联合主键会冲突，这时什么都不做，也就返回 0 行。
func (s *Store) AddMember(ctx context.Context, userID, teamID, email string) error {
	tag, err := s.pool.Exec(ctx, `
		INSERT INTO team_member (user_id, team_id, role)
		SELECT u.id, $2, 'member'
		FROM "user" u
		WHERE u.email = lower($3)
		  AND EXISTS (
		    SELECT 1 FROM team_member
		    WHERE user_id = $1 AND team_id = $2 AND role = 'admin'
		  )
		ON CONFLICT DO NOTHING`, userID, teamID, email)
	if err != nil {
		return fmt.Errorf("添加成员: %w", err)
	}
	// 【语法】tag 是执行情况，RowsAffected() 返回改动了几行。
	if tag.RowsAffected() == 1 {
		return nil
	}

	// 一行都没加，再查原因：不是成员、不是管理员、没有这个用户，或者已经是成员。
	team, err := s.GetTeam(ctx, userID, teamID)
	if err != nil {
		return err
	}
	if team.Role != "admin" {
		return ErrForbidden
	}
	var exists bool
	err = s.pool.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM "user" WHERE email = lower($1))`, email).Scan(&exists)
	if err != nil {
		return fmt.Errorf("查询用户: %w", err)
	}
	if !exists {
		return ErrUserNotFound
	}
	return ErrAlreadyMember
}

// UpdateMemberRole 修改成员的角色，只有管理员能操作。
func (s *Store) UpdateMemberRole(ctx context.Context, userID, teamID, targetID, role string) error {
	return s.changeMember(ctx, userID, teamID, func(tx pgx.Tx, myRole string) error {
		if myRole != "admin" {
			return ErrForbidden
		}
		tag, err := tx.Exec(ctx,
			`UPDATE team_member SET role = $3 WHERE user_id = $1 AND team_id = $2`,
			targetID, teamID, role)
		if err != nil {
			return fmt.Errorf("修改角色: %w", err)
		}
		if tag.RowsAffected() == 0 {
			return ErrMemberNotFound
		}
		return nil
	})
}

// RemoveMember 移除成员。管理员可以移除任何人，普通成员只能移除自己（退出团队）。
func (s *Store) RemoveMember(ctx context.Context, userID, teamID, targetID string) error {
	return s.changeMember(ctx, userID, teamID, func(tx pgx.Tx, myRole string) error {
		if myRole != "admin" && userID != targetID {
			return ErrForbidden
		}
		tag, err := tx.Exec(ctx,
			`DELETE FROM team_member WHERE user_id = $1 AND team_id = $2`, targetID, teamID)
		if err != nil {
			return fmt.Errorf("移除成员: %w", err)
		}
		if tag.RowsAffected() == 0 {
			return ErrMemberNotFound
		}
		// 他正在处理的工单放回“待处理”，让别人可以接着抢。
		_, err = tx.Exec(ctx, `
			UPDATE ticket
			SET assignee_id = NULL, status = 'open', updated_at = now()
			WHERE team_id = $1 AND assignee_id = $2 AND status = 'in_progress'`, teamID, targetID)
		if err != nil {
			return fmt.Errorf("放回工单: %w", err)
		}
		return nil
	})
}

// changeMember 在一个事务里修改成员，并保证改完后团队至少还有一个管理员。
//
// 如果不加锁：两个管理员同时退出时，各自都看到“还有另一个管理员”，
// 两个都成功，团队就没有管理员了。他们删的是不同的行，行锁帮不上忙，
// 所以先锁住同一行（团队这一行），让他们排队。
//
// 【语法】最后一个参数的类型是函数，调用方把“具体怎么改”传进来，类似 JS 的回调。
func (s *Store) changeMember(ctx context.Context, userID, teamID string, change func(tx pgx.Tx, myRole string) error) error {
	return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		// 第 1 步：锁住团队这一行。同一个团队的其他修改会在这里等，直到这个事务结束。
		if _, err := tx.Exec(ctx, `SELECT 1 FROM team WHERE id = $1 FOR UPDATE`, teamID); err != nil {
			return fmt.Errorf("锁定团队: %w", err)
		}

		// 第 2 步：拿到锁以后再查自己的角色，保证查到的是最新的。
		var myRole string
		err := tx.QueryRow(ctx,
			`SELECT role FROM team_member WHERE user_id = $1 AND team_id = $2`, userID, teamID).Scan(&myRole)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		if err != nil {
			return fmt.Errorf("查询角色: %w", err)
		}

		// 第 3 步：执行具体的修改。
		if err := change(tx, myRole); err != nil {
			return err
		}

		// 第 4 步：改完检查还有没有管理员。没有就返回错误，事务回滚，刚才的修改全部撤销。
		var hasAdmin bool
		err = tx.QueryRow(ctx,
			`SELECT EXISTS (SELECT 1 FROM team_member WHERE team_id = $1 AND role = 'admin')`, teamID).Scan(&hasAdmin)
		if err != nil {
			return fmt.Errorf("检查管理员: %w", err)
		}
		if !hasAdmin {
			return ErrLastAdmin
		}
		return nil
	})
}
