FROM golang:1.24-alpine AS builder
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/classflow ./cmd/classflow

FROM alpine:3.21
RUN apk add --no-cache ca-certificates tzdata
ENV TZ=Asia/Shanghai PORT=3000 CLASSFLOW_DB=/data/attendance.sqlite
WORKDIR /app
COPY --from=builder /out/classflow /usr/local/bin/classflow
VOLUME ["/data"]
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s CMD wget -q --spider http://127.0.0.1:3000/classflow-alive || exit 1
ENTRYPOINT ["classflow"]
