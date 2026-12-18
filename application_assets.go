package main

import (
	"embed"
	"io/fs"
	"net/http"

	"taskai/internal/desktopapi"
)

// newFrontendAssetsHandler 把嵌入的前端构建产物提供给远程访问服务，
// 非接口路径找不到对应文件时回退到 index.html。
func newFrontendAssetsHandler(assets embed.FS) http.Handler {
	sub, err := fs.Sub(assets, "frontend/dist")
	if err != nil {
		return http.NotFoundHandler()
	}
	return desktopapi.NewFrontendAssetsHandler(sub)
}
