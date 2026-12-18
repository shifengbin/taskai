package desktopapi

import (
	"io/fs"
	"net/http"
	"path"
	"strings"
)

// NewFrontendAssetsHandler 托管编译后的前端资源，并在远程页面注入远程模式标记。
func NewFrontendAssetsHandler(assets fs.FS) http.Handler {
	fileServer := http.FileServer(http.FS(assets))
	indexContents, _ := fs.ReadFile(assets, "index.html")
	const remoteMarkerPath = "/__taskai_remote__.js"
	injectedIndex := strings.Replace(
		string(indexContents),
		"</head>",
		"<script src=\""+remoteMarkerPath+"\"></script></head>",
		1,
	)
	return http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		if request.URL.Path == remoteMarkerPath {
			writer.Header().Set("Content-Type", "application/javascript; charset=utf-8")
			_, _ = writer.Write([]byte("window.__TASKAI_REMOTE__=true;"))
			return
		}
		cleaned := path.Clean("/" + request.URL.Path)
		serveIndex := cleaned == "/"
		if !serveIndex {
			if file, err := assets.Open(strings.TrimPrefix(cleaned, "/")); err == nil {
				_ = file.Close()
			} else {
				serveIndex = true
			}
		}
		if serveIndex {
			if len(indexContents) == 0 {
				http.NotFound(writer, request)
				return
			}
			writer.Header().Set("Content-Type", "text/html; charset=utf-8")
			_, _ = writer.Write([]byte(injectedIndex))
			return
		}
		fileServer.ServeHTTP(writer, request)
	})
}
