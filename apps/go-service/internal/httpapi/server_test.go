// 【语法】文件名以 _test.go 结尾就是测试文件，用 go test 运行，不会打进正式程序。

package httpapi

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"

	"team-ticket/go-service/internal/cache"
	"team-ticket/go-service/internal/github"
	"team-ticket/go-service/internal/store"
)

// 【语法】const 是常量，编译时就确定，之后不能改。
const testDB = "team_ticket_test"

var testSecret = []byte("test-secret-test-secret-test-secret")

// newTestServer 用在不需要 GitHub 的测试。地址故意连不上，保证测试不会访问真实网络。
func newTestServer(t *testing.T) (http.Handler, *pgxpool.Pool) {
	t.Helper()
	return newTestServerWith(t, "http://127.0.0.1:1")
}

// 测试用 Redis 的 1 号库，开发用的是 0 号库，互不影响。
const testRedisURL = "redis://localhost:6379/1"

func newTestCache(t *testing.T, redisURL string) *cache.Cache {
	t.Helper()
	c, err := cache.New(redisURL, slog.New(slog.NewTextHandler(io.Discard, nil)))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { c.Close() })
	return c
}

// newTestServerWith 每次重建独立的测试库，不碰开发数据。
//
// 【语法】t *testing.T 是测试工具对象：t.Fatal 立刻结束这个测试，t.Errorf 记录失败但继续跑。
func newTestServerWith(t *testing.T, githubURL string) (http.Handler, *pgxpool.Pool) {
	// 标记为辅助函数，报错时显示调用它的那一行。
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
	// 【语法】for ... range 遍历切片，每次得到“下标, 值”，_ 表示不要下标。Go 只有 for，没有 while。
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
	// 测试结束后自动关闭连接池。
	t.Cleanup(pool.Close)

	files, err := filepath.Glob("../../../../packages/db/src/migrations/*/migration.sql")
	if err != nil || len(files) == 0 {
		t.Fatalf("找不到迁移文件: %v", err)
	}
	sort.Strings(files)
	// 【语法】append 往切片末尾加元素，返回新切片，要重新赋值。这里加的空字符串代表最后一步：插入测试用户。
	files = append(files, "")
	for _, f := range files {
		sql := `INSERT INTO "user" (id, name, email) VALUES ('wang','小王','w@test.dev'),('li','小李','l@test.dev')`
		if f != "" {
			b, err := os.ReadFile(f)
			if err != nil {
				t.Fatal(err)
			}
			sql = string(b)
		}
		if _, err := pool.Exec(ctx, sql, pgx.QueryExecModeSimpleProtocol); err != nil {
			t.Fatalf("执行 %q: %v", f, err)
		}
	}
	options, err := redis.ParseURL(testRedisURL)
	if err != nil {
		t.Fatal(err)
	}
	rdb := redis.NewClient(options)
	defer rdb.Close()
	if err := rdb.FlushDB(ctx).Err(); err != nil {
		t.Fatalf("连接测试 Redis 失败，请先运行 pnpm db:start: %v", err)
	}
	c := newTestCache(t, testRedisURL)
	return New(store.New(pool), github.New(githubURL, "", c), c, testSecret, slog.New(slog.NewTextHandler(io.Discard, nil))), pool
}

// token 生成一个测试用的内部令牌。
func token(t *testing.T, user string, expires time.Time, secret []byte) string {
	t.Helper()
	s, err := jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.RegisteredClaims{
		Subject: user, Issuer: "node-api", Audience: jwt.ClaimStrings{"go-service"},
		ExpiresAt: jwt.NewNumericDate(expires),
	}).SignedString(secret)
	if err != nil {
		t.Fatal(err)
	}
	return s
}

// call 不走真实网络，直接把请求交给处理器，返回记录下来的响应。
func call(h http.Handler, tok, method, path, body string) *httptest.ResponseRecorder {
	r := httptest.NewRequest(method, path, strings.NewReader(body))
	if tok != "" {
		r.Header.Set("Authorization", "Bearer "+tok)
	}
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	return w
}

// TestTeamIsolation 检查外人看不到、也改不了别的团队的数据。
// 【语法】以 Test 开头、参数是 *testing.T 的函数会被 go test 自动运行。
func TestTeamIsolation(t *testing.T) {
	h, _ := newTestServer(t)
	soon := time.Now().Add(time.Minute)
	wang, li := token(t, "wang", soon, testSecret), token(t, "li", soon, testSecret)

	w := call(h, wang, "POST", "/teams", `{"name":"A 团队"}`)
	if w.Code != http.StatusCreated {
		t.Fatalf("创建团队: %d %s", w.Code, w.Body)
	}
	var team store.Team
	// 【语法】Unmarshal 把 JSON 字节转成结构体，类似 JSON.parse。
	if err := json.Unmarshal(w.Body.Bytes(), &team); err != nil {
		t.Fatal(err)
	}
	if team.Role != "admin" {
		t.Errorf("创建者应该是 admin，得到 %q", team.Role)
	}
	tickets := "/teams/" + team.ID + "/tickets"

	// 【语法】一个匿名结构体的切片，每行是一个用例，值按字段顺序填。这叫表格驱动测试，是 Go 的常见写法。
	cases := []struct {
		name, tok, method, path, body string
		want                          int
		contains                      string
	}{
		{"成员能建工单", wang, "POST", tickets, `{"title":"打印机坏了","description":""}`, 201, "open"},
		{"成员能看到工单", wang, "GET", tickets, "", 200, "打印机坏了"},
		{"外人看不到工单", li, "GET", tickets, "", 404, ""},
		{"外人不能建工单", li, "POST", tickets, `{"title":"x","description":""}`, 404, ""},
		{"外人看不到团队", li, "GET", "/teams/" + team.ID, "", 404, ""},
		{"外人的团队列表是空数组", li, "GET", "/teams", "", 200, "[]"},
		{"标题不能为空", wang, "POST", tickets, `{"title":"  ","description":""}`, 400, ""},
		{"ID 格式错误", wang, "GET", "/teams/abc/tickets", "", 400, ""},
	}
	for _, c := range cases {
		// t.Run 给每个用例单独起名，失败时能看出是哪一个。
		t.Run(c.name, func(t *testing.T) {
			w := call(h, c.tok, c.method, c.path, c.body)
			if w.Code != c.want || !strings.Contains(w.Body.String(), c.contains) {
				t.Errorf("得到 %d %s，期望 %d 且包含 %q", w.Code, w.Body, c.want, c.contains)
			}
		})
	}
}

// TestClaimTicket 让 100 个成员同时抢同一张工单，只能有 1 个人成功。
func TestClaimTicket(t *testing.T) {
	const people = 100
	h, pool := newTestServer(t)
	ctx := context.Background()
	soon := time.Now().Add(time.Minute)

	// mustDecode 发请求、检查状态码，并把响应解析到 dst。
	mustDecode := func(tok, path, body string, want int, dst any) {
		t.Helper()
		w := call(h, tok, "POST", path, body)
		if w.Code != want {
			t.Fatalf("POST %s 得到 %d %s，期望 %d", path, w.Code, w.Body, want)
		}
		if err := json.Unmarshal(w.Body.Bytes(), dst); err != nil {
			t.Fatal(err)
		}
	}
	wang := token(t, "wang", soon, testSecret)
	var team store.Team
	mustDecode(wang, "/teams", `{"name":"A 团队"}`, 201, &team)
	var ticket store.Ticket
	mustDecode(wang, "/teams/"+team.ID+"/tickets", `{"title":"打印机坏了","description":""}`, 201, &ticket)
	claim := "/teams/" + team.ID + "/tickets/" + ticket.ID + "/claim"

	if w := call(h, token(t, "li", soon, testSecret), "POST", claim, ""); w.Code != 404 {
		t.Errorf("外人抢单得到 %d，期望 404", w.Code)
	}

	// 【语法】[]string 切片，make 先准备好 100 个空位。
	tokens := make([]string, people)
	for i := range people {
		id := fmt.Sprintf("u%d", i)
		if _, err := pool.Exec(ctx, `INSERT INTO "user" (id, name, email) VALUES ($1, $1, $1 || '@test.dev')`, id); err != nil {
			t.Fatal(err)
		}
		if _, err := pool.Exec(ctx, `INSERT INTO team_member (user_id, team_id, role) VALUES ($1, $2, 'member')`, id, team.ID); err != nil {
			t.Fatal(err)
		}
		tokens[i] = token(t, id, soon, testSecret)
	}

	// 【语法】WaitGroup 用来等一组 goroutine 全部结束，类似 Promise.all。
	var wg sync.WaitGroup
	start := make(chan struct{})
	codes := make([]int, people)
	for i := range people {
		wg.Go(func() {
			<-start // 都停在这里等，保证尽量同时开始
			codes[i] = call(h, tokens[i], "POST", claim, "").Code
		})
	}
	// 【语法】close 关闭通道，所有在等它的 goroutine 会一起往下走。
	close(start)
	wg.Wait()

	// 【语法】map[int]int 统计每种状态码出现几次；没出现过的键，读出来是 0。
	count := map[int]int{}
	winner := -1
	for i, code := range codes {
		count[code]++
		if code == 200 {
			winner = i
		}
	}
	t.Logf("%d 人同时抢，各状态码的次数：%v", people, count)
	if count[200] != 1 || count[409] != people-1 {
		t.Fatalf("应该 1 人成功、%d 人得到 409，实际 %v", people-1, count)
	}

	// 抢到的人再点一次也算成功，而且数据库里的负责人就是他。
	var again store.Ticket
	mustDecode(tokens[winner], claim, "", 200, &again)
	if want := fmt.Sprintf("u%d", winner); again.AssigneeID == nil || *again.AssigneeID != want {
		t.Errorf("负责人应该是 %s，得到 %v", want, again.AssigneeID)
	}
}

// TestUpdateTicket 检查两个人先后保存时，后保存的不会覆盖先保存的；关闭后不能再改。
func TestUpdateTicket(t *testing.T) {
	h, pool := newTestServer(t)
	soon := time.Now().Add(time.Minute)
	wang, li := token(t, "wang", soon, testSecret), token(t, "li", soon, testSecret)

	var team store.Team
	if err := json.Unmarshal(call(h, wang, "POST", "/teams", `{"name":"A 团队"}`).Body.Bytes(), &team); err != nil {
		t.Fatal(err)
	}
	var ticket store.Ticket
	w := call(h, wang, "POST", "/teams/"+team.ID+"/tickets", `{"title":"打印机坏了","description":""}`)
	if err := json.Unmarshal(w.Body.Bytes(), &ticket); err != nil {
		t.Fatal(err)
	}
	if ticket.Version != 1 {
		t.Fatalf("新工单的版本应该是 1，得到 %d", ticket.Version)
	}
	path := "/teams/" + team.ID + "/tickets/" + ticket.ID
	list := "/teams/" + team.ID + "/tickets"

	if w := call(h, li, "PATCH", path, `{"title":"x","description":"","version":1}`); w.Code != 404 {
		t.Errorf("外人修改得到 %d，期望 404", w.Code)
	}
	if w := call(h, li, "POST", path+"/close", ""); w.Code != 404 {
		t.Errorf("外人关闭得到 %d，期望 404", w.Code)
	}
	if _, err := pool.Exec(context.Background(), `INSERT INTO team_member (user_id, team_id, role) VALUES ('li', $1, 'member')`, team.ID); err != nil {
		t.Fatal(err)
	}

	// 下面的步骤有先后关系，按顺序执行。
	steps := []struct {
		name, tok, method, path, body string
		want                          int
		contains                      string
	}{
		{"没带版本号", wang, "PATCH", path, `{"title":"x","description":""}`, 400, ""},
		{"小王先保存", wang, "PATCH", path, `{"title":"3 楼打印机坏了","description":"","version":1}`, 200, `"version":2`},
		{"小李拿旧版本保存", li, "PATCH", path, `{"title":"打印机没墨了","description":"","version":1}`, 409, "已被别人修改"},
		{"小王的修改还在", li, "GET", list, "", 200, "3 楼打印机坏了"},
		{"小李看到新版本后保存", li, "PATCH", path, `{"title":"3 楼打印机没墨了","description":"","version":2}`, 200, `"version":3`},
		{"关闭", wang, "POST", path + "/close", "", 200, "closed"},
		{"重复关闭也成功", wang, "POST", path + "/close", "", 200, "closed"},
		{"关闭后不能改", wang, "PATCH", path, `{"title":"x","description":"","version":3}`, 409, "已关闭"},
		{"关闭后不能抢", li, "POST", path + "/claim", "", 409, ""},
	}
	for _, s := range steps {
		w := call(h, s.tok, s.method, s.path, s.body)
		if w.Code != s.want || !strings.Contains(w.Body.String(), s.contains) {
			t.Fatalf("%s：得到 %d %s，期望 %d 且包含 %q", s.name, w.Code, w.Body, s.want, s.contains)
		}
	}
}

// TestTicketPriority 检查优先级，以及没传优先级的旧版本页面和 Node 还能正常使用。
func TestTicketPriority(t *testing.T) {
	h, pool := newTestServer(t)
	wang := token(t, "wang", time.Now().Add(time.Minute), testSecret)
	var team store.Team
	if err := json.Unmarshal(call(h, wang, "POST", "/teams", `{"name":"A 团队"}`).Body.Bytes(), &team); err != nil {
		t.Fatal(err)
	}
	list := "/teams/" + team.ID + "/tickets"
	var ticket store.Ticket
	if err := json.Unmarshal(call(h, wang, "POST", list, `{"title":"网站打不开","description":"","priority":"high"}`).Body.Bytes(), &ticket); err != nil {
		t.Fatal(err)
	}
	path := list + "/" + ticket.ID

	steps := []struct {
		name, method, path, body string
		want                     int
		contains                 string
	}{
		{"新建时保存优先级", "GET", list, "", 200, `"priority":"high"`},
		{"旧版本新建，当作普通", "POST", list, `{"title":"x","description":""}`, 201, `"priority":"normal"`},
		{"新建时优先级不对", "POST", list, `{"title":"x","description":"","priority":"urgent"}`, 400, "优先级"},
		{"旧版本编辑，保持原来的", "PATCH", path, `{"title":"y","description":"","version":1}`, 200, `"priority":"high"`},
		{"修改优先级", "PATCH", path, `{"title":"y","description":"","priority":"low","version":2}`, 200, `"priority":"low"`},
		{"修改时优先级不对", "PATCH", path, `{"title":"y","description":"","priority":"urgent","version":3}`, 400, "优先级"},
		{"抢单后还在", "POST", path + "/claim", "", 200, `"priority":"low"`},
		{"关闭后还在", "POST", path + "/close", "", 200, `"priority":"low"`},
	}
	for _, s := range steps {
		w := call(h, wang, s.method, s.path, s.body)
		if w.Code != s.want || !strings.Contains(w.Body.String(), s.contains) {
			t.Fatalf("%s：得到 %d %s，期望 %d 且包含 %q", s.name, w.Code, w.Body, s.want, s.contains)
		}
	}

	// 迁移完、Go 还没更新时，线上还在运行的旧 SQL 不写 priority，也要能成功。
	var priority string
	err := pool.QueryRow(context.Background(),
		`INSERT INTO ticket (team_id, title, created_by) VALUES ($1, '旧代码', 'wang') RETURNING priority`, team.ID).Scan(&priority)
	if err != nil || priority != "normal" {
		t.Fatalf("旧 SQL 新建得到 %q %v，期望 normal", priority, err)
	}
}

// TestInternalToken 检查没有令牌、令牌过期、密钥不对时都返回 401。
func TestInternalToken(t *testing.T) {
	h := New(nil, nil, nil, testSecret, slog.New(slog.NewTextHandler(io.Discard, nil)))
	now := time.Now()
	// 【语法】遍历 map 时得到“键, 值”，顺序不固定。
	for name, tok := range map[string]string{
		"没有令牌": "",
		"已过期":  token(t, "wang", now.Add(-time.Minute), testSecret),
		"密钥不对": token(t, "wang", now.Add(time.Minute), []byte("wrong-secret-wrong-secret-wrong-secret")),
	} {
		t.Run(name, func(t *testing.T) {
			if w := call(h, tok, "GET", "/teams", ""); w.Code != http.StatusUnauthorized {
				t.Errorf("得到 %d，期望 401", w.Code)
			}
		})
	}
}
