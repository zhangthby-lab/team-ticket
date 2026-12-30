package httpapi

import (
	"context"
	"io"
	"log/slog"
	"net/http"
	"strings"
	"sync"
	"testing"
	"time"

	"team-ticket/go-service/internal/github"
	"team-ticket/go-service/internal/store"
)

// TestGithubLimit 模拟 2 个 Go 实例，同一个人同时发 100 个搜索请求，只能放行 10 个。
func TestGithubLimit(t *testing.T) {
	const requests = 100
	gh := newFakeGithub(t)
	h1, pool := newTestServerWith(t, gh.URL)
	c2 := newTestCache(t, testRedisURL)
	h2 := New(store.New(pool), github.New(gh.URL, "", c2), c2, testSecret, slog.New(slog.NewTextHandler(io.Discard, nil)))
	instances := []http.Handler{h1, h2}

	soon := time.Now().Add(time.Minute)
	wang, li := token(t, "wang", soon, testSecret), token(t, "li", soon, testSecret)
	search := newTeam(t, h1, wang) + "/github-users?q=octocat"

	var wg sync.WaitGroup
	start := make(chan struct{})
	codes := make([]int, requests)
	for i := range requests {
		wg.Go(func() {
			<-start
			// 【语法】i%2 是除以 2 的余数，只会是 0 或 1，让请求轮流发给两个实例。
			codes[i] = call(instances[i%2], wang, "GET", search, "").Code
		})
	}
	close(start)
	wg.Wait()

	count := map[int]int{}
	for _, code := range codes {
		count[code]++
	}
	t.Logf("2 个实例，同时 %d 个请求，各状态码的次数：%v", requests, count)
	if count[200] != githubLimit || count[429] != requests-githubLimit {
		t.Errorf("应该放行 %d 个，其余返回 429，实际 %v", githubLimit, count)
	}
	if w := call(h1, wang, "GET", search, ""); !strings.Contains(w.Body.String(), "秒后再试") {
		t.Errorf("被限流时应该提示还要等多久，得到 %s", w.Body)
	}

	// 小王被限流，不影响小李。
	if w := call(h1, li, "GET", newTeam(t, h1, li)+"/github-users?q=octocat", ""); w.Code != 200 {
		t.Errorf("小李搜索得到 %d，期望 200", w.Code)
	}
}

// TestSlidingWindow 用 1 秒的窗口检查：窗口是跟着时间滑动的，不会在整点一下子清零。
func TestSlidingWindow(t *testing.T) {
	newTestServer(t) // 只为了清空测试 Redis
	c := newTestCache(t, testRedisURL)
	allow := func() bool { return c.Allow(context.Background(), "test", 2, time.Second) == 0 }

	first := allow() // 第 0 秒
	time.Sleep(600 * time.Millisecond)
	second := allow() // 第 0.6 秒
	third := allow()  // 最近 1 秒内已经有 2 次
	time.Sleep(600 * time.Millisecond)
	fourth := allow() // 第 1.2 秒：第 1 次过期了，空出 1 个
	fifth := allow()  // 第 0.6 秒那次还没过期，又满了

	got := []bool{first, second, third, fourth, fifth}
	want := []bool{true, true, false, true, false}
	for i := range want {
		if got[i] != want[i] {
			t.Fatalf("依次放行的结果应该是 %v，得到 %v", want, got)
		}
	}
}

// TestRedisDown 检查 Redis 挂了以后，搜索照常能用，而且不会变得很慢。
func TestRedisDown(t *testing.T) {
	gh := newFakeGithub(t)
	_, pool := newTestServerWith(t, gh.URL)
	down := newTestCache(t, "redis://127.0.0.1:1")
	h := New(store.New(pool), github.New(gh.URL, "", down), down, testSecret, slog.New(slog.NewTextHandler(io.Discard, nil)))
	wang := token(t, "wang", time.Now().Add(time.Minute), testSecret)
	search := newTeam(t, h, wang) + "/github-users?q=octocat"
	begin := time.Now()
	w := call(h, wang, "GET", search, "")
	if used := time.Since(begin); w.Code != 200 || used > 2*time.Second {
		t.Errorf("得到 %d，用了 %v，期望很快返回 200", w.Code, used)
	}
}
