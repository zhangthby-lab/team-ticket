// Package httpapi 负责接收 HTTP 请求、校验参数和返回 JSON。
package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"

	"team-ticket/go-service/internal/cache"
	"team-ticket/go-service/internal/github"
	"team-ticket/go-service/internal/store"
)

// api 保存处理请求时要用的东西。
// 【语法】*store.Store 是 store 包里的 Store 的指针；[]byte 是一串字节。
type api struct {
	store     *store.Store
	github    *github.Client
	cache     *cache.Cache
	jwtSecret []byte
	logger    *slog.Logger
}

// New 注册所有路由，返回处理请求的对象。
func New(s *store.Store, gh *github.Client, c *cache.Cache, jwtSecret []byte, logger *slog.Logger) http.Handler {
	a := &api{store: s, github: gh, cache: c, jwtSecret: jwtSecret, logger: logger}

	// ServeMux 是 Go 自带的路由器。"GET /teams" 是“方法 路径”，{teamID} 是路径参数，类似 /teams/:teamID。
	// 【语法】a.listTeams 后面没有括号，表示把函数本身传进去，不是现在调用。
	private := http.NewServeMux()
	private.HandleFunc("GET /teams", a.listTeams)
	private.HandleFunc("POST /teams", a.createTeam)
	private.HandleFunc("GET /teams/{teamID}", a.getTeam)
	private.HandleFunc("GET /teams/{teamID}/members", a.listMembers)
	private.HandleFunc("POST /teams/{teamID}/members", a.addMember)
	private.HandleFunc("PATCH /teams/{teamID}/members/{userID}", a.updateMemberRole)
	private.HandleFunc("DELETE /teams/{teamID}/members/{userID}", a.removeMember)
	private.HandleFunc("GET /teams/{teamID}/github-users", a.searchGithubUsers)
	private.HandleFunc("GET /teams/{teamID}/contacts", a.listContacts)
	private.HandleFunc("POST /teams/{teamID}/contacts", a.addContact)
	private.HandleFunc("DELETE /teams/{teamID}/contacts/{contactID}", a.removeContact)
	private.HandleFunc("GET /teams/{teamID}/tickets", a.listTickets)
	private.HandleFunc("POST /teams/{teamID}/tickets", a.createTicket)
	private.HandleFunc("PATCH /teams/{teamID}/tickets/{ticketID}", a.updateTicket)
	private.HandleFunc("POST /teams/{teamID}/tickets/{ticketID}/claim", a.claimTicket)
	private.HandleFunc("POST /teams/{teamID}/tickets/{ticketID}/close", a.closeTicket)
	private.HandleFunc("GET /notifications", a.listNotifications)
	private.HandleFunc("POST /notifications/read", a.readNotifications)

	// /healthz 不需要登录，给负载均衡检查用；其他路径都要先过 requireUser。
	root := http.NewServeMux()
	root.HandleFunc("GET /healthz", a.health)
	root.Handle("/", a.requireUser(private))
	return withTimeout(root, 5*time.Second)
}

// withTimeout 给每个请求设总时限。超时或调用方断开后，数据库查询也会跟着取消。
func withTimeout(next http.Handler, d time.Duration) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// 【语法】WithTimeout 返回新的 ctx 和取消函数。用完要调用 cancel 释放资源，所以下一句写 defer cancel()。
		ctx, cancel := context.WithTimeout(r.Context(), d)
		defer cancel()
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}

// health 只回答“这个进程还能处理请求吗”，故意不查数据库。
// 如果查数据库，它一出问题，所有容器会同时被判为不健康而重启，但重启修不好数据库。
func (a *api) health(w http.ResponseWriter, r *http.Request) {
	// 【语法】map[string]string 是键和值都是字符串的映射，类似 TS 的 Record<string, string>。
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (a *api) listTeams(w http.ResponseWriter, r *http.Request) {
	// 这里不判断 err，统一交给下面的 respond 处理。
	teams, err := a.store.ListTeams(r.Context(), userID(r))
	a.respond(w, r, http.StatusOK, teams, err)
}

func (a *api) createTeam(w http.ResponseWriter, r *http.Request) {
	// 【语法】临时定义一个只在这里用的结构体，不用另外起类型名。in 用来接收请求体。
	var in struct {
		Name string `json:"name"`
	}
	// 【语法】传 &in（地址），readJSON 才能把数据填进 in。
	if !readJSON(w, r, &in) {
		return
	}
	in.Name = strings.TrimSpace(in.Name)
	if !lengthBetween(in.Name, 1, 50) {
		writeError(w, http.StatusBadRequest, "团队名称需要 1～50 个字")
		return
	}
	team, err := a.store.CreateTeam(r.Context(), userID(r), in.Name)
	a.respond(w, r, http.StatusCreated, team, err)
}

func (a *api) getTeam(w http.ResponseWriter, r *http.Request) {
	teamID, ok := pathID(w, r, "teamID")
	if !ok {
		return
	}
	team, err := a.store.GetTeam(r.Context(), userID(r), teamID)
	a.respond(w, r, http.StatusOK, team, err)
}

func (a *api) listTickets(w http.ResponseWriter, r *http.Request) {
	teamID, ok := pathID(w, r, "teamID")
	if !ok {
		return
	}
	tickets, err := a.store.ListTickets(r.Context(), userID(r), teamID)
	a.respond(w, r, http.StatusOK, tickets, err)
}

func (a *api) createTicket(w http.ResponseWriter, r *http.Request) {
	teamID, ok := pathID(w, r, "teamID")
	if !ok {
		return
	}
	var in struct {
		Title       string `json:"title"`
		Description string `json:"description"`
		Priority    string `json:"priority"`
	}
	if !readJSON(w, r, &in) {
		return
	}
	in.Title = strings.TrimSpace(in.Title)
	if !validTicket(w, in.Title, in.Description, in.Priority) {
		return
	}
	// 发布期间，还没更新的 Node 和旧页面不会传优先级，当作普通。
	if in.Priority == "" {
		in.Priority = "normal"
	}
	ticket, err := a.store.CreateTicket(r.Context(), userID(r), teamID, in.Title, in.Description, in.Priority)
	a.respond(w, r, http.StatusCreated, ticket, err)
}

// claimTicket 处理抢单请求。抢单的人只能是当前用户，所以不需要请求体。
func (a *api) claimTicket(w http.ResponseWriter, r *http.Request) {
	teamID, ok := pathID(w, r, "teamID")
	if !ok {
		return
	}
	// 【语法】ok 上面已经声明过，但 ticketID 是新变量，所以仍然可以用 :=
	ticketID, ok := pathID(w, r, "ticketID")
	if !ok {
		return
	}
	ticket, err := a.store.ClaimTicket(r.Context(), userID(r), teamID, ticketID)
	a.respond(w, r, http.StatusOK, ticket, err)
}

// updateTicket 修改标题、描述和优先级，必须带上打开编辑时看到的版本号。没传优先级就保持原来的。
func (a *api) updateTicket(w http.ResponseWriter, r *http.Request) {
	teamID, ok := pathID(w, r, "teamID")
	if !ok {
		return
	}
	ticketID, ok := pathID(w, r, "ticketID")
	if !ok {
		return
	}
	var in struct {
		Title       string `json:"title"`
		Description string `json:"description"`
		Priority    string `json:"priority"`
		Version     int    `json:"version"`
	}
	if !readJSON(w, r, &in) {
		return
	}
	in.Title = strings.TrimSpace(in.Title)
	if !validTicket(w, in.Title, in.Description, in.Priority) {
		return
	}
	// 【语法】没传 version 时，int 的零值是 0，而版本号从 1 开始，所以小于 1 就是没传或传错。
	if in.Version < 1 {
		writeError(w, http.StatusBadRequest, "缺少版本号")
		return
	}
	ticket, err := a.store.UpdateTicket(r.Context(), userID(r), teamID, ticketID, in.Title, in.Description, in.Priority, in.Version)
	a.respond(w, r, http.StatusOK, ticket, err)
}

// closeTicket 关闭工单。
func (a *api) closeTicket(w http.ResponseWriter, r *http.Request) {
	teamID, ok := pathID(w, r, "teamID")
	if !ok {
		return
	}
	ticketID, ok := pathID(w, r, "ticketID")
	if !ok {
		return
	}
	ticket, err := a.store.CloseTicket(r.Context(), userID(r), teamID, ticketID)
	a.respond(w, r, http.StatusOK, ticket, err)
}

// validTicket 检查标题、描述的长度和优先级，新建和修改共用。
func validTicket(w http.ResponseWriter, title, description, priority string) bool {
	if !lengthBetween(title, 1, 200) || !lengthBetween(description, 0, 5000) {
		writeError(w, http.StatusBadRequest, "标题需要 1～200 个字，描述最多 5000 个字")
		return false
	}
	// 【语法】一个 case 可以写多个值，用逗号隔开，匹配任意一个就算。"" 表示没传。
	switch priority {
	case "", "low", "normal", "high":
		return true
	}
	writeError(w, http.StatusBadRequest, "优先级只能是 low、normal 或 high")
	return false
}

// pathID 从网址里取指定名字的 ID，并检查是不是合法的 UUID。
// 【语法】返回 (string, bool)：第二个值告诉调用方有没有成功。
func pathID(w http.ResponseWriter, r *http.Request, name string) (string, bool) {
	id, err := uuid.Parse(r.PathValue(name))
	if err != nil {
		writeError(w, http.StatusBadRequest, "ID 格式不正确")
		return "", false
	}
	return id.String(), true
}

// lengthBetween 检查字数是否在范围内。
func lengthBetween(s string, min, max int) bool {
	// 【语法】len(s) 数的是字节，一个汉字通常占 3 个字节；RuneCountInString 数的才是字符。
	n := utf8.RuneCountInString(s)
	return n >= min && n <= max
}

// readJSON 把请求体解析到 dst 里。
// 【语法】dst any 可以接收任意类型，调用时传的是指针。
func readJSON(w http.ResponseWriter, r *http.Request, dst any) bool {
	// 【语法】1<<20 是 2 的 20 次方，也就是 1 MB，这里限制请求体的大小。
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20))
	// 请求里有没定义过的字段就报错。
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(dst); err != nil {
		writeError(w, http.StatusBadRequest, "请求内容不是有效的 JSON")
		return false
	}
	return true
}

// respond 根据 err 决定返回数据还是错误。
func (a *api) respond(w http.ResponseWriter, r *http.Request, status int, data any, err error) {
	// 【语法】switch 后面不写变量，就相当于一串 if / else if。每个 case 执行完自动结束，不用写 break。
	switch {
	case err == nil:
		writeJSON(w, status, data)
	case errors.Is(err, store.ErrNotFound):
		writeError(w, http.StatusNotFound, "团队或工单不存在，或你不是成员")
	case errors.Is(err, store.ErrClaimed):
		// 409 表示请求没问题，但和数据的当前状态冲突
		writeError(w, http.StatusConflict, "手慢了，工单已被接走或已关闭")
	case errors.Is(err, store.ErrVersionConflict):
		writeError(w, http.StatusConflict, "内容已被别人修改，请取消编辑，查看最新内容后再改")
	case errors.Is(err, store.ErrTicketClosed):
		writeError(w, http.StatusConflict, "工单已关闭，不能修改")
	case errors.Is(err, store.ErrForbidden):
		// 403 表示知道你是谁，但你的角色不能做这件事
		writeError(w, http.StatusForbidden, "只有管理员能做这个操作")
	case errors.Is(err, store.ErrUserNotFound):
		writeError(w, http.StatusNotFound, "没有用这个邮箱注册的用户")
	case errors.Is(err, store.ErrMemberNotFound):
		writeError(w, http.StatusNotFound, "这个人不在团队里")
	case errors.Is(err, store.ErrAlreadyMember):
		writeError(w, http.StatusConflict, "这个人已经在团队里了")
	case errors.Is(err, store.ErrLastAdmin):
		writeError(w, http.StatusConflict, "团队至少要有一个管理员")
	case errors.Is(err, store.ErrAlreadyContact):
		writeError(w, http.StatusConflict, "已经添加过这个联系人")
	case errors.Is(err, store.ErrContactNotFound):
		writeError(w, http.StatusNotFound, "联系人不存在，可能已被删除")
	case errors.Is(err, github.ErrNotFound):
		writeError(w, http.StatusNotFound, "GitHub 上没有这个用户")
	case errors.Is(err, github.ErrLimited):
		// 503 表示是我们依赖的服务暂时不可用，不是用户的请求有问题
		a.logger.WarnContext(r.Context(), "GitHub 限流", "path", r.URL.Path)
		writeError(w, http.StatusServiceUnavailable, "GitHub 查询太频繁，请过一分钟再试")
	case errors.Is(err, github.ErrUnavailable):
		a.logger.WarnContext(r.Context(), "GitHub 不可用", "path", r.URL.Path, "error", err)
		writeError(w, http.StatusServiceUnavailable, "GitHub 暂时无法访问，请稍后再试")
	default:
		// 详细错误只写日志，不返回给调用方
		a.logger.ErrorContext(r.Context(), "请求失败", "method", r.Method, "path", r.URL.Path, "error", err)
		writeError(w, http.StatusInternalServerError, "服务内部错误")
	}
}

// writeJSON 按顺序写响应头、状态码、响应体，顺序不能换。
func writeJSON(w http.ResponseWriter, status int, data any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	// 【语法】_ = 表示明确忽略返回的错误：状态码已经发出去了，这时没法再改。
	_ = json.NewEncoder(w).Encode(data)
}

func writeError(w http.ResponseWriter, status int, message string) {
	writeJSON(w, status, map[string]string{"message": message})
}
