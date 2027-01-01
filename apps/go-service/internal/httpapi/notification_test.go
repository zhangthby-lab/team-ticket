package httpapi

import (
	"context"
	"encoding/json"
	"net/http"
	"testing"
	"time"

	"team-ticket/go-service/internal/store"
)

// TestNotifications 检查通知接口：只能看到自己的，标记已读不影响后来的。
func TestNotifications(t *testing.T) {
	h, pool := newTestServer(t)
	ctx := context.Background()
	soon := time.Now().Add(time.Minute)
	wang, li := token(t, "wang", soon, testSecret), token(t, "li", soon, testSecret)
	team := newTeam(t, h, wang)
	if w := call(h, wang, "POST", team+"/members", `{"email":"l@test.dev"}`); w.Code != 201 {
		t.Fatal(w.Code)
	}
	var ticket store.Ticket
	if err := json.Unmarshal(call(h, wang, "POST", team+"/tickets", `{"title":"打印机坏了"}`).Body.Bytes(), &ticket); err != nil {
		t.Fatal(err)
	}
	claim := team + "/tickets/" + ticket.ID + "/claim"

	outbox := func(want int) {
		t.Helper()
		var n int
		if err := pool.QueryRow(ctx, `SELECT count(*) FROM outbox`).Scan(&n); err != nil || n != want {
			t.Fatalf("outbox 应该有 %d 条，实际 %d 条 %v", want, n, err)
		}
	}
	// 抢单失败时不能有消息；重复点击也只能有一条。
	zhang := token(t, "zhang", soon, testSecret)
	call(h, zhang, "POST", claim, "")
	outbox(0)
	for range 2 {
		if w := call(h, li, "POST", claim, ""); w.Code != 200 {
			t.Fatal(w.Code, w.Body)
		}
	}
	outbox(1)

	if _, err := pool.Exec(ctx, `
		INSERT INTO notification (id, user_id, ticket_id, actor_id, kind, created_at) VALUES
		(gen_random_uuid(), 'wang', $1, 'li', 'ticket_claimed', '2027-01-01T08:00:00.123456Z'),
		(gen_random_uuid(), 'wang', $1, NULL, 'ticket_claimed', '2027-01-01T08:00:01Z')`, ticket.ID); err != nil {
		t.Fatal(err)
	}
	list := func(tok string) (out struct {
		Items  []store.Notification `json:"items"`
		Unread int                  `json:"unread"`
	}) {
		t.Helper()
		w := call(h, tok, "GET", "/notifications", "")
		if err := json.Unmarshal(w.Body.Bytes(), &out); err != nil || w.Code != 200 {
			t.Fatal(w.Code, w.Body, err)
		}
		return out
	}
	if got := list(li); got.Unread != 0 || got.Items == nil || len(got.Items) != 0 {
		t.Errorf("小李不该看到小王的通知: %+v", got)
	}
	if got := list(wang); got.Unread != 2 || len(got.Items) != 2 || got.Items[0].ActorName != nil {
		t.Fatalf("小王应该有 2 条未读，最新的在前: %+v", got)
	}

	read := func(tok, body string, want int) {
		t.Helper()
		if w := call(h, tok, "POST", "/notifications/read", body); w.Code != want {
			t.Errorf("%s: %d，应该是 %d", body, w.Code, want)
		}
	}
	read(wang, `{}`, http.StatusBadRequest)
	read(wang, `{"before":"昨天"}`, http.StatusBadRequest)
	read(li, `{"before":"2030-01-01T00:00:00Z"}`, 200)
	if got := list(wang); got.Unread != 2 {
		t.Errorf("别人标记已读，影响了小王: %+v", got)
	}
	// 用接口返回的时间标记，微秒不能丢，否则刚好这一条标不上。
	before, _ := json.Marshal(list(wang).Items[1].CreatedAt)
	read(wang, `{"before":`+string(before)+`}`, 200)
	if got := list(wang); got.Unread != 1 || got.Items[0].ReadAt != nil {
		t.Errorf("只应该标记较早的那条: %+v", got)
	}

	if _, err := pool.Exec(ctx, `DELETE FROM team_member WHERE user_id = 'wang'`); err != nil {
		t.Fatal(err)
	}
	if got := list(wang); got.Unread != 0 || len(got.Items) != 0 {
		t.Errorf("离开团队后不该看到通知: %+v", got)
	}
}
