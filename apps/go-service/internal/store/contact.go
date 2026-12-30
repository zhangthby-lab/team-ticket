package store

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"

	"team-ticket/go-service/internal/github"
)

var (
	// ErrAlreadyContact 表示这个 GitHub 用户已经是团队联系人。
	ErrAlreadyContact = errors.New("已经是联系人")
	// ErrContactNotFound 表示联系人不存在。
	ErrContactNotFound = errors.New("联系人不存在")
)

type Contact struct {
	ID          string    `json:"id" db:"id"`
	GithubID    int64     `json:"githubId" db:"github_id"`
	GithubLogin string    `json:"login" db:"github_login"`
	Name        *string   `json:"name" db:"name"`
	AvatarURL   *string   `json:"avatarUrl" db:"avatar_url"`
	CreatedAt   time.Time `json:"createdAt" db:"created_at"`
}

// ListContacts 返回团队最近添加的 100 个联系人。
func (s *Store) ListContacts(ctx context.Context, userID, teamID string) ([]Contact, error) {
	if _, err := s.GetTeam(ctx, userID, teamID); err != nil {
		return nil, err
	}
	rows, err := s.pool.Query(ctx, `
		SELECT id, github_id, github_login, name, avatar_url, created_at
		FROM contact
		WHERE team_id = $1
		ORDER BY created_at DESC, id
		LIMIT 100`, teamID)
	if err != nil {
		return nil, fmt.Errorf("查询联系人: %w", err)
	}
	return pgx.CollectRows(rows, pgx.RowToStructByName[Contact])
}

// AddContact 把 GitHub 用户加为团队联系人。
// 是不是成员写在 SELECT 里检查；有没有重复，由（team_id, github_id）的唯一约束检查。
func (s *Store) AddContact(ctx context.Context, userID, teamID string, user github.User) (Contact, error) {
	rows, err := s.pool.Query(ctx, `
		INSERT INTO contact (team_id, github_id, github_login, name, avatar_url, created_by)
		SELECT m.team_id, $3, $4, $5, $6, m.user_id
		FROM team_member m
		WHERE m.user_id = $1 AND m.team_id = $2
		ON CONFLICT (team_id, github_id) DO NOTHING
		RETURNING id, github_id, github_login, name, avatar_url, created_at`,
		userID, teamID, user.ID, user.Login, user.Name, user.AvatarURL)
	if err != nil {
		return Contact{}, fmt.Errorf("添加联系人: %w", err)
	}
	contact, err := pgx.CollectExactlyOneRow(rows, pgx.RowToStructByName[Contact])
	if err == nil {
		return contact, nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return Contact{}, fmt.Errorf("添加联系人: %w", err)
	}
	// 0 行：不是成员，或者已经是联系人。
	if _, err := s.GetTeam(ctx, userID, teamID); err != nil {
		return Contact{}, err
	}
	return Contact{}, ErrAlreadyContact
}

// RemoveContact 删除联系人，团队成员都可以操作。
func (s *Store) RemoveContact(ctx context.Context, userID, teamID, contactID string) error {
	tag, err := s.pool.Exec(ctx, `
		DELETE FROM contact
		WHERE id = $2
		  AND team_id = $3
		  AND EXISTS (SELECT 1 FROM team_member WHERE user_id = $1 AND team_id = $3)`,
		userID, contactID, teamID)
	if err != nil {
		return fmt.Errorf("删除联系人: %w", err)
	}
	if tag.RowsAffected() == 1 {
		return nil
	}
	if _, err := s.GetTeam(ctx, userID, teamID); err != nil {
		return err
	}
	return ErrContactNotFound
}
