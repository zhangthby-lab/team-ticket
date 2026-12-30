package httpapi

import (
	"context"
	"net/http"
	"strings"

	"github.com/golang-jwt/jwt/v5"
)

// 【语法】struct{} 是没有字段的空结构体。这里专门定义一个类型当 key，避免和别的包存进 ctx 的 key 重名。
type userIDKey struct{}

// requireUser 校验 Node 签发的短期令牌，并取出用户 ID。
// 用户 ID 只能来自令牌，不能来自请求参数。
//
// 【语法】接收一个处理器，返回包了一层的新处理器，这就是中间件，和 Hono、Koa 的 next 是同一个思路。
// http.Handler 是接口：只要有 ServeHTTP 方法就算实现了，不用写 implements。
func (a *api) requireUser(next http.Handler) http.Handler {
	// 【语法】w 用来写响应，r 是请求，类似 Koa 的 ctx.res 和 ctx.req。HandlerFunc 把普通函数转成 http.Handler。
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// 去掉开头的 "Bearer "，剩下的是令牌。
		// 【语法】ok 是 bool，表示有没有这个前缀。“值, ok”是 Go 的常见写法。
		raw, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
		// 【语法】! 是取反。写完错误响应后一定要 return，否则会继续往下执行。
		if !ok {
			writeError(w, http.StatusUnauthorized, "缺少内部令牌")
			return
		}
		// 【语法】只声明不赋值，claims 先是零值，下一句再把解析结果填进去（所以传 &claims）。
		var claims jwt.RegisteredClaims
		_, err := jwt.ParseWithClaims(raw, &claims,
			// 【语法】参数不用时可以不写名字；any 表示任意类型。这个回调负责提供校验用的密钥。
			func(*jwt.Token) (any, error) { return a.jwtSecret, nil },
			// 下面几项依次检查：签名算法、谁签发的、发给谁的、必须有过期时间。
			jwt.WithValidMethods([]string{"HS256"}),
			jwt.WithIssuer("node-api"),
			jwt.WithAudience("go-service"),
			jwt.WithExpirationRequired(),
		)
		if err != nil || claims.Subject == "" {
			writeError(w, http.StatusUnauthorized, "内部令牌无效或已过期")
			return
		}
		// 把用户 ID 存进 ctx，后面的处理函数就能取到，类似 Hono 的 c.set。
		ctx := context.WithValue(r.Context(), userIDKey{}, claims.Subject)
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}

// userID 从 ctx 里取出 requireUser 存的用户 ID。
func userID(r *http.Request) string {
	// 【语法】.(string) 叫类型断言：Value 返回 any，这里说明它是 string。
	// _ 忽略了“是否成功”，失败时 id 是 ""。
	id, _ := r.Context().Value(userIDKey{}).(string)
	return id
}
