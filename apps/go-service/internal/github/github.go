// Package github 负责调用 GitHub 的接口。
//
// GitHub 是别人的服务，可能变慢、出错，也会限制调用次数，所以这里做了三件事：
// 超时、把错误分清楚、缓存搜索结果。
package github

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	"team-ticket/go-service/internal/cache"
)

var (
	// ErrNotFound 表示 GitHub 上没有这个用户。
	ErrNotFound = errors.New("GitHub 用户不存在")
	// ErrLimited 表示调用次数用完了，GitHub 暂时不让查。
	ErrLimited = errors.New("GitHub 调用次数用完")
	// ErrUnavailable 表示超时、网络断开或 GitHub 出错。
	ErrUnavailable = errors.New("GitHub 暂时无法访问")
)

const (
	// 必须比 Go 处理一个请求的 5 秒短，这样超时后还来得及返回提示。
	timeout = 3 * time.Second
	// 搜索结果缓存 5 分钟，相同的关键词不重复请求 GitHub。
	cacheTTL = 5 * time.Minute
)

type User struct {
	ID        int64   `json:"githubId"`
	Login     string  `json:"login"`
	Name      *string `json:"name"`
	AvatarURL string  `json:"avatarUrl"`
}

type Client struct {
	baseURL string
	token   string
	cache   *cache.Cache
}

// New 创建客户端。token 可以为空，只是每分钟能查的次数更少。
func New(baseURL, token string, c *cache.Cache) *Client {
	return &Client{baseURL: baseURL, token: token, cache: c}
}

// Search 按关键词搜索用户，最多返回 10 个。
func (c *Client) Search(ctx context.Context, keyword string) ([]User, error) {
	// 先查缓存，没有再请求 GitHub，然后存进缓存。这种做法叫 Cache-Aside（旁路缓存）。
	key := "github:search:" + strings.ToLower(keyword)
	var hit []User
	if c.cache.Get(ctx, key, &hit) {
		return hit, nil
	}

	// 【语法】可以在函数里定义只在这里用的结构体。GitHub 返回的字段很多，只写需要的，其余会被忽略。
	var body struct {
		Items []rawUser `json:"items"`
	}
	// url.Values 会处理空格、中文、& 这些特殊字符，不能自己拼字符串。
	query := url.Values{"q": {keyword + " type:user"}, "per_page": {"10"}}
	if err := c.get(ctx, "/search/users?"+query.Encode(), &body); err != nil {
		return nil, err
	}
	// 【语法】make([]User, 0, n) 创建长度为 0、预留 n 个位置的切片，append 往里面加。
	users := make([]User, 0, len(body.Items))
	for _, item := range body.Items {
		users = append(users, item.user())
	}
	c.cache.Set(ctx, key, users, cacheTTL)
	return users, nil
}

// GetUser 按用户名查一个用户的详细资料。
func (c *Client) GetUser(ctx context.Context, login string) (User, error) {
	var raw rawUser
	if err := c.get(ctx, "/users/"+url.PathEscape(login), &raw); err != nil {
		return User{}, err
	}
	return raw.user(), nil
}

// rawUser 是 GitHub 返回的格式，字段名和我们自己的不一样。
type rawUser struct {
	ID        int64   `json:"id"`
	Login     string  `json:"login"`
	Name      *string `json:"name"`
	AvatarURL string  `json:"avatar_url"`
}

func (r rawUser) user() User {
	return User{ID: r.ID, Login: r.Login, Name: r.Name, AvatarURL: r.AvatarURL}
}

// get 请求 GitHub，并把返回的 JSON 解析到 dst。
func (c *Client) get(ctx context.Context, path string, dst any) error {
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.baseURL+path, nil)
	if err != nil {
		return fmt.Errorf("创建请求: %w", err)
	}
	req.Header.Set("Accept", "application/vnd.github+json")
	req.Header.Set("X-GitHub-Api-Version", "2022-11-28")
	if c.token != "" {
		req.Header.Set("Authorization", "Bearer "+c.token)
	}

	res, err := http.DefaultClient.Do(req)
	if err != nil {
		// 【语法】可以同时包两个错误，errors.Is 两个都认得出。
		return fmt.Errorf("%w: %w", ErrUnavailable, err)
	}
	// 响应体用完必须关闭，否则网络连接不会归还，和数据库的连接泄漏是一回事。
	defer res.Body.Close()

	switch {
	case res.StatusCode == http.StatusOK:
	case res.StatusCode == http.StatusNotFound:
		return ErrNotFound
	case isLimited(res):
		return ErrLimited
	default:
		return fmt.Errorf("%w: 状态码 %d", ErrUnavailable, res.StatusCode)
	}
	// 最多读 1 MB，防止对方返回超大的内容占满内存。
	if err := json.NewDecoder(io.LimitReader(res.Body, 1<<20)).Decode(dst); err != nil {
		return fmt.Errorf("%w: 解析响应: %w", ErrUnavailable, err)
	}
	return nil
}

// isLimited 判断是不是被 GitHub 限流。GitHub 限流时可能返回 429，也可能返回 403。
func isLimited(res *http.Response) bool {
	return res.StatusCode == http.StatusTooManyRequests ||
		res.StatusCode == http.StatusForbidden &&
			(res.Header.Get("X-RateLimit-Remaining") == "0" || res.Header.Get("Retry-After") != "")
}
