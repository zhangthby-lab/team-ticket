package httpapi

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

// 没有数据库（store 是 nil）时，健康检查也要返回 200。
func TestHealthDoesNotNeedDatabase(t *testing.T) {
	recorder := httptest.NewRecorder()
	New(nil, nil, nil, nil, nil).ServeHTTP(recorder, httptest.NewRequest("GET", "/healthz", nil))
	if recorder.Code != http.StatusOK {
		t.Fatalf("状态码 = %d，期望 200", recorder.Code)
	}
}
