package httpapi

import (
	"net/http"
	"time"

	"team-ticket/go-service/internal/store"
)

// listNotifications 返回当前用户的通知。只按登录的用户查，所以看不到别人的。
func (a *api) listNotifications(w http.ResponseWriter, r *http.Request) {
	items, unread, err := a.store.ListNotifications(r.Context(), userID(r))
	// 【语法】临时结构体后面跟 {items, unread}，表示按顺序给字段赋值。
	a.respond(w, r, http.StatusOK, struct {
		Items  []store.Notification `json:"items"`
		Unread int                  `json:"unread"`
	}{items, unread}, err)
}

func (a *api) readNotifications(w http.ResponseWriter, r *http.Request) {
	var in struct {
		// time.Time 会自动解析 2027-01-01T08:00:00Z 这种格式，格式不对时 readJSON 返回 400。
		Before time.Time `json:"before"`
	}
	if !readJSON(w, r, &in) {
		return
	}
	// 【语法】IsZero 判断是不是零值，也就是没有传。
	if in.Before.IsZero() {
		writeError(w, http.StatusBadRequest, "缺少 before")
		return
	}
	err := a.store.ReadNotifications(r.Context(), userID(r), in.Before)
	a.respond(w, r, http.StatusOK, map[string]bool{"ok": true}, err)
}
