package httpapi

import (
	"fmt"
	"math"
	"net/http"
	"regexp"
	"strings"
	"time"
)

// 【语法】regexp.MustCompile 编译正则。写在函数外面，只在启动时编译一次。
var githubLogin = regexp.MustCompile(`^[A-Za-z0-9_-]{1,39}$`)

// 每个用户在最近 1 分钟内，最多查 10 次 GitHub（搜索和添加联系人合起来算）。
const (
	githubLimit  = 10
	githubWindow = time.Minute
)

// allowGithub 检查当前用户有没有查得太频繁。返回 false 时已经写好了 429 响应。
func (a *api) allowGithub(w http.ResponseWriter, r *http.Request) bool {
	wait := a.cache.Allow(r.Context(), "ratelimit:github:"+userID(r), githubLimit, githubWindow)
	if wait <= 0 {
		return true
	}
	// 429 表示这个用户的请求太多。向上取整，避免提示“请 0 秒后再试”。
	seconds := int(math.Ceil(wait.Seconds()))
	// 【语法】Sprintf 按格式拼字符串，%d 会换成后面的数字。
	writeError(w, http.StatusTooManyRequests, fmt.Sprintf("操作太频繁，请 %d 秒后再试", seconds))
	return false
}

// searchGithubUsers 搜索 GitHub 用户，网址是 /teams/{teamID}/github-users?q=关键词
func (a *api) searchGithubUsers(w http.ResponseWriter, r *http.Request) {
	teamID, ok := pathID(w, r, "teamID")
	if !ok {
		return
	}
	// 【语法】r.URL.Query().Get("q") 取问号后面的参数，没有时得到 ""。
	keyword := strings.TrimSpace(r.URL.Query().Get("q"))
	if !lengthBetween(keyword, 1, 50) {
		writeError(w, http.StatusBadRequest, "关键词需要 1～50 个字")
		return
	}
	// 先确认是团队成员，再请求 GitHub，避免外人消耗我们的调用次数。
	if _, err := a.store.GetTeam(r.Context(), userID(r), teamID); err != nil {
		a.respond(w, r, http.StatusOK, nil, err)
		return
	}
	if !a.allowGithub(w, r) {
		return
	}
	users, err := a.github.Search(r.Context(), keyword)
	a.respond(w, r, http.StatusOK, users, err)
}

func (a *api) listContacts(w http.ResponseWriter, r *http.Request) {
	teamID, ok := pathID(w, r, "teamID")
	if !ok {
		return
	}
	contacts, err := a.store.ListContacts(r.Context(), userID(r), teamID)
	a.respond(w, r, http.StatusOK, contacts, err)
}

// addContact 只接收用户名，头像、姓名这些由后端去 GitHub 查。
// 如果让前端直接传，别人就能写入假的资料。
func (a *api) addContact(w http.ResponseWriter, r *http.Request) {
	teamID, ok := pathID(w, r, "teamID")
	if !ok {
		return
	}
	var in struct {
		Login string `json:"login"`
	}
	if !readJSON(w, r, &in) {
		return
	}
	if !githubLogin.MatchString(in.Login) {
		writeError(w, http.StatusBadRequest, "GitHub 用户名格式不正确")
		return
	}
	if _, err := a.store.GetTeam(r.Context(), userID(r), teamID); err != nil {
		a.respond(w, r, http.StatusCreated, nil, err)
		return
	}
	if !a.allowGithub(w, r) {
		return
	}
	// 先查 GitHub，查完再写数据库。不能在事务里等外部接口，否则会一直占着连接。
	user, err := a.github.GetUser(r.Context(), in.Login)
	if err != nil {
		a.respond(w, r, http.StatusCreated, nil, err)
		return
	}
	contact, err := a.store.AddContact(r.Context(), userID(r), teamID, user)
	a.respond(w, r, http.StatusCreated, contact, err)
}

func (a *api) removeContact(w http.ResponseWriter, r *http.Request) {
	teamID, ok := pathID(w, r, "teamID")
	if !ok {
		return
	}
	contactID, ok := pathID(w, r, "contactID")
	if !ok {
		return
	}
	err := a.store.RemoveContact(r.Context(), userID(r), teamID, contactID)
	a.respond(w, r, http.StatusOK, done, err)
}
