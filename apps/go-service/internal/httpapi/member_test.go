package httpapi

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"sync"
	"testing"
	"time"

	"team-ticket/go-service/internal/store"
)

// newTeam 创建一个团队，返回团队的网址。
func newTeam(t *testing.T, h http.Handler, tok string) string {
	t.Helper()
	w := call(h, tok, "POST", "/teams", `{"name":"A 团队"}`)
	var team store.Team
	if err := json.Unmarshal(w.Body.Bytes(), &team); err != nil || w.Code != 201 {
		t.Fatalf("创建团队: %d %v", w.Code, err)
	}
	return "/teams/" + team.ID
}

// TestMembers 检查管理员和普通成员各自能做什么。
func TestMembers(t *testing.T) {
	h, pool := newTestServer(t)
	soon := time.Now().Add(time.Minute)
	if _, err := pool.Exec(context.Background(), `INSERT INTO "user" (id, name, email) VALUES ('zhang','小张','z@test.dev')`); err != nil {
		t.Fatal(err)
	}
	wang, li, zhang := token(t, "wang", soon, testSecret), token(t, "li", soon, testSecret), token(t, "zhang", soon, testSecret)
	team := newTeam(t, h, wang)
	members, tickets := team+"/members", team+"/tickets"

	var ticket store.Ticket
	if err := json.Unmarshal(call(h, wang, "POST", tickets, `{"title":"打印机坏了","description":""}`).Body.Bytes(), &ticket); err != nil {
		t.Fatal(err)
	}
	claim := tickets + "/" + ticket.ID + "/claim"

	steps := []struct {
		name, tok, method, path, body string
		want                          int
		contains                      string
	}{
		{"外人看不到成员", li, "GET", members, "", 404, ""},
		{"外人不能加人", li, "POST", members, `{"email":"l@test.dev"}`, 404, ""},
		{"没有这个用户", wang, "POST", members, `{"email":"no@test.dev"}`, 404, "邮箱"},
		{"管理员加人，邮箱大小写不影响", wang, "POST", members, `{"email":"L@test.dev"}`, 201, ""},
		{"不能重复加", wang, "POST", members, `{"email":"l@test.dev"}`, 409, ""},
		{"成员能看成员", li, "GET", members, "", 200, "小王"},
		{"普通成员不能加人", li, "POST", members, `{"email":"z@test.dev"}`, 403, ""},
		{"普通成员不能给自己升级", li, "PATCH", members + "/li", `{"role":"admin"}`, 403, ""},
		{"普通成员不能移除别人", li, "DELETE", members + "/wang", "", 403, ""},
		{"角色不能乱填", wang, "PATCH", members + "/li", `{"role":"boss"}`, 400, ""},
		{"不在团队里的人不能改角色", wang, "PATCH", members + "/zhang", `{"role":"admin"}`, 404, ""},
		{"唯一的管理员不能降级", wang, "PATCH", members + "/wang", `{"role":"member"}`, 409, "管理员"},
		{"唯一的管理员不能退出", wang, "DELETE", members + "/wang", "", 409, "管理员"},
		{"小李接单", li, "POST", claim, "", 200, "in_progress"},
		{"小李自己退出", li, "DELETE", members + "/li", "", 200, ""},
		{"退出后看不到团队", li, "GET", team, "", 404, ""},
		{"小李的工单放回待处理", wang, "GET", tickets, "", 200, `"status":"open"`},
		{"加小张", wang, "POST", members, `{"email":"z@test.dev"}`, 201, ""},
		{"小张升为管理员", wang, "PATCH", members + "/zhang", `{"role":"admin"}`, 200, ""},
		{"有两个管理员时可以退出", wang, "DELETE", members + "/wang", "", 200, ""},
		{"小张还是管理员", zhang, "GET", team, "", 200, "admin"},
	}
	for _, s := range steps {
		w := call(h, s.tok, s.method, s.path, s.body)
		if w.Code != s.want || !strings.Contains(w.Body.String(), s.contains) {
			t.Fatalf("%s：得到 %d %s，期望 %d 且包含 %q", s.name, w.Code, w.Body, s.want, s.contains)
		}
	}
}

// TestLastAdmin 让仅有的两个管理员同时退出，重复 50 次，每次都必须留下一个管理员。
func TestLastAdmin(t *testing.T) {
	const rounds = 50
	h, pool := newTestServer(t)
	ctx := context.Background()
	soon := time.Now().Add(time.Minute)
	tokens := map[string]string{
		"wang": token(t, "wang", soon, testSecret),
		"li":   token(t, "li", soon, testSecret),
	}
	noAdmin := 0
	for range rounds {
		team := newTeam(t, h, tokens["wang"])
		teamID := strings.TrimPrefix(team, "/teams/")
		if _, err := pool.Exec(ctx, `INSERT INTO team_member (user_id, team_id, role) VALUES ('li', $1, 'admin')`, teamID); err != nil {
			t.Fatal(err)
		}
		var wg sync.WaitGroup
		start := make(chan struct{})
		for id, tok := range tokens {
			wg.Go(func() {
				<-start
				if w := call(h, tok, "DELETE", team+"/members/"+id, ""); w.Code != 200 && w.Code != 409 {
					t.Errorf("退出得到 %d %s", w.Code, w.Body)
				}
			})
		}
		close(start)
		wg.Wait()
		var admins int
		if err := pool.QueryRow(ctx, `SELECT count(*) FROM team_member WHERE team_id = $1 AND role = 'admin'`, teamID).Scan(&admins); err != nil {
			t.Fatal(err)
		}
		if admins == 0 {
			noAdmin++
		}
	}
	t.Logf("两个管理员同时退出 %d 次，没有管理员的团队：%d 个", rounds, noAdmin)
	if noAdmin > 0 {
		t.Errorf("有 %d 个团队没有管理员了", noAdmin)
	}
}
