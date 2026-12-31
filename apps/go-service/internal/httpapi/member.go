package httpapi

import (
	"net/http"
	"strings"
)

func (a *api) listMembers(w http.ResponseWriter, r *http.Request) {
	teamID, ok := pathID(w, r, "teamID")
	if !ok {
		return
	}
	members, err := a.store.ListMembers(r.Context(), userID(r), teamID)
	a.respond(w, r, http.StatusOK, members, err)
}

func (a *api) addMember(w http.ResponseWriter, r *http.Request) {
	teamID, ok := pathID(w, r, "teamID")
	if !ok {
		return
	}
	var in struct {
		Email string `json:"email"`
	}
	if !readJSON(w, r, &in) {
		return
	}
	in.Email = strings.TrimSpace(in.Email)
	if !lengthBetween(in.Email, 3, 254) {
		writeError(w, http.StatusBadRequest, "请填写邮箱")
		return
	}
	err := a.store.AddMember(r.Context(), userID(r), teamID, in.Email)
	a.respond(w, r, http.StatusCreated, done, err)
}

func (a *api) updateMemberRole(w http.ResponseWriter, r *http.Request) {
	teamID, ok := pathID(w, r, "teamID")
	if !ok {
		return
	}
	var in struct {
		Role string `json:"role"`
	}
	if !readJSON(w, r, &in) {
		return
	}
	if in.Role != "admin" && in.Role != "member" {
		writeError(w, http.StatusBadRequest, "角色只能是 admin 或 member")
		return
	}
	// 网址里的 userID 是“要修改谁”，userID(r) 是“谁在操作”，两个不能混。
	// 用户 ID 不是 UUID，所以直接用 PathValue 取，不用 pathID 检查格式。
	err := a.store.UpdateMemberRole(r.Context(), userID(r), teamID, r.PathValue("userID"), in.Role)
	a.respond(w, r, http.StatusOK, done, err)
}

func (a *api) removeMember(w http.ResponseWriter, r *http.Request) {
	teamID, ok := pathID(w, r, "teamID")
	if !ok {
		return
	}
	err := a.store.RemoveMember(r.Context(), userID(r), teamID, r.PathValue("userID"))
	a.respond(w, r, http.StatusOK, done, err)
}

// done 用在只需要告诉对方“成功了”，没有数据要返回的接口。
var done = map[string]bool{"ok": true}
