package httpapi

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"team-ticket/go-service/internal/store"
)

// fakeGithub 是假的 GitHub，测试不访问真实网络，还能模拟限流、出错和变慢。
type fakeGithub struct {
	*httptest.Server
	// 【语法】atomic.Int64 是可以被多个 goroutine 同时安全加减的计数器。
	calls atomic.Int64
}

func newFakeGithub(t *testing.T) *fakeGithub {
	t.Helper()
	f := &fakeGithub{}
	const octocat = `{"id":583231,"login":"octocat","name":"The Octocat","avatar_url":"https://example.com/a.png"}`
	f.Server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		f.calls.Add(1)
		q := r.URL.Query().Get("q")
		switch {
		case strings.HasPrefix(q, "limited"):
			w.Header().Set("X-RateLimit-Remaining", "0")
			w.WriteHeader(http.StatusForbidden)
		case strings.HasPrefix(q, "broken"):
			w.WriteHeader(http.StatusBadGateway)
		case strings.HasPrefix(q, "slow"):
			// 一直等到对方放弃
			<-r.Context().Done()
		case r.URL.Path == "/search/users":
			fmt.Fprintf(w, `{"items":[%s]}`, octocat)
		case r.URL.Path == "/users/octocat":
			fmt.Fprint(w, octocat)
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	t.Cleanup(f.Close)
	return f
}

func TestContacts(t *testing.T) {
	gh := newFakeGithub(t)
	h, _ := newTestServerWith(t, gh.URL)
	soon := time.Now().Add(time.Minute)
	wang, li := token(t, "wang", soon, testSecret), token(t, "li", soon, testSecret)
	team := newTeam(t, h, wang)
	search, contacts := team+"/github-users?q=", team+"/contacts"

	steps := []struct {
		name, tok, method, path, body string
		want                          int
		contains                      string
	}{
		{"外人不能搜索", li, "GET", search + "octocat", "", 404, ""},
		{"外人不能添加", li, "POST", contacts, `{"login":"octocat"}`, 404, ""},
		{"关键词不能为空", wang, "GET", search, "", 400, ""},
		{"搜索", wang, "GET", search + "octocat", "", 200, `"githubId":583231`},
		{"GitHub 限流", wang, "GET", search + "limited", "", 503, "太频繁"},
		{"GitHub 出错", wang, "GET", search + "broken", "", 503, "暂时无法访问"},
		{"用户名格式不对", wang, "POST", contacts, `{"login":"../admin"}`, 400, ""},
		{"用户名不存在", wang, "POST", contacts, `{"login":"nobody"}`, 404, "GitHub"},
		{"添加", wang, "POST", contacts, `{"login":"octocat"}`, 201, "The Octocat"},
		{"不能重复添加", wang, "POST", contacts, `{"login":"octocat"}`, 409, ""},
		{"列表里有", wang, "GET", contacts, "", 200, "octocat"},
		{"外人看不到联系人", li, "GET", contacts, "", 404, ""},
		{"GitHub 出错时，工单照常能用", wang, "GET", team + "/tickets", "", 200, "[]"},
	}
	for _, s := range steps {
		w := call(h, s.tok, s.method, s.path, s.body)
		if w.Code != s.want || !strings.Contains(w.Body.String(), s.contains) {
			t.Fatalf("%s：得到 %d %s，期望 %d 且包含 %q", s.name, w.Code, w.Body, s.want, s.contains)
		}
	}

	var list []store.Contact
	if err := json.Unmarshal(call(h, wang, "GET", contacts, "").Body.Bytes(), &list); err != nil {
		t.Fatal(err)
	}
	one := contacts + "/" + list[0].ID
	if w := call(h, li, "DELETE", one, ""); w.Code != 404 {
		t.Errorf("外人删除得到 %d，期望 404", w.Code)
	}
	if w := call(h, wang, "DELETE", one, ""); w.Code != 200 {
		t.Errorf("删除得到 %d %s", w.Code, w.Body)
	}
	if w := call(h, wang, "DELETE", one, ""); w.Code != 404 {
		t.Errorf("再删一次得到 %d，期望 404", w.Code)
	}
}

// TestSearchCache 检查相同的关键词只请求一次 GitHub，失败的结果不缓存。
func TestSearchCache(t *testing.T) {
	gh := newFakeGithub(t)
	h, _ := newTestServerWith(t, gh.URL)
	wang := token(t, "wang", time.Now().Add(time.Minute), testSecret)
	search := newTeam(t, h, wang) + "/github-users?q="
	for _, q := range []string{"octocat", "octocat", "OctoCat"} {
		if w := call(h, wang, "GET", search+q, ""); w.Code != 200 {
			t.Fatalf("搜索 %s 得到 %d", q, w.Code)
		}
	}
	if n := gh.calls.Load(); n != 1 {
		t.Errorf("相同关键词搜 3 次，应该只请求 1 次 GitHub，实际 %d 次", n)
	}
	call(h, wang, "GET", search+"broken", "")
	call(h, wang, "GET", search+"broken", "")
	if n := gh.calls.Load(); n != 3 {
		t.Errorf("失败的结果不应该缓存，应该共请求 3 次，实际 %d 次", n)
	}
}

// TestGithubTimeout 检查 GitHub 一直不响应时，大约 3 秒就返回提示，不会一直等。
func TestGithubTimeout(t *testing.T) {
	gh := newFakeGithub(t)
	h, _ := newTestServerWith(t, gh.URL)
	wang := token(t, "wang", time.Now().Add(time.Minute), testSecret)
	search := newTeam(t, h, wang) + "/github-users?q=slow"
	begin := time.Now()
	w := call(h, wang, "GET", search, "")
	if used := time.Since(begin); w.Code != 503 || used > 4*time.Second {
		t.Errorf("得到 %d，用了 %v，期望约 3 秒后返回 503", w.Code, used)
	}
}
