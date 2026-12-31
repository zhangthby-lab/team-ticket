# 第一步：用带 Go 工具的镜像编译
FROM golang:1.27-alpine AS build
WORKDIR /src
# 先只复制依赖清单。代码改了但依赖没变时，可以直接用缓存，不用重新下载
COPY go.mod go.sum ./
RUN go mod download
COPY cmd ./cmd
COPY internal ./internal
# CGO_ENABLED=0：不依赖系统库，编译出的文件可以单独运行
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /api ./cmd/api

# Aurora 的根证书，连数据库时用它确认对方是真的数据库（sslrootcert=/certs/rds.pem）
RUN mkdir /certs && wget -qO /certs/rds.pem https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem

# 第二步：只把编译结果放进很小的镜像，里面没有 shell，也不用 root 运行
# static 镜像自带访问 https 需要的根证书
FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=build /certs /certs
COPY --from=build /api /api
EXPOSE 8080
ENTRYPOINT ["/api"]
