package com.taskai.remote.ui

import okhttp3.HttpUrl.Companion.toHttpUrlOrNull

/** 安卓 HTML 预览的地址策略：只读取当前预览目录资源、映射根路径资源并阻断其他接口。 */
object AgentFileWebPolicy {
    private const val AGENT_FILES_PREFIX = "/api/v1/agent-files/"
    private const val API_PREFIX = "/api/"

    fun resolvePreviewUrl(previewUrl: String, baseUrl: String): okhttp3.HttpUrl? {
        val base = baseUrl.trim().trimEnd('/').toHttpUrlOrNull() ?: return null
        val target = if (previewUrl.startsWith("http://", ignoreCase = true) || previewUrl.startsWith("https://", ignoreCase = true)) {
            previewUrl.toHttpUrlOrNull()
        } else {
            base.resolve(previewUrl)
        } ?: return null
        if (!sameOrigin(base, target)) return null
        if (!target.encodedPath.startsWith(AGENT_FILES_PREFIX)) return null
        return target
    }

    private fun previewDirectoryPath(preview: okhttp3.HttpUrl): String {
        val path = preview.encodedPath
        val slash = path.lastIndexOf('/')
        return if (slash >= 0) path.substring(0, slash + 1) else "/"
    }

    private fun sameOrigin(base: okhttp3.HttpUrl, target: okhttp3.HttpUrl): Boolean =
        base.scheme == target.scheme && base.host == target.host && base.port == target.port

    private fun hasTraversal(url: okhttp3.HttpUrl): Boolean =
        url.pathSegments.any { it == ".." } || url.encodedPath.contains("%2e%2e", ignoreCase = true)

    /** 判断是否为允许 WebView 直接访问的外部 HTTP(S) 资源（不附带 TaskAI 登录信息）。 */
    fun isExternalResourceRequest(requestUrl: String, baseUrl: String): Boolean {
        val base = baseUrl.trim().trimEnd('/').toHttpUrlOrNull() ?: return false
        val request = requestUrl.toHttpUrlOrNull() ?: return false
        if (request.scheme != "http" && request.scheme != "https") return false
        return !sameOrigin(base, request)
    }

    /**
     * 把 WebView 发出的资源请求转换为实际要读取的地址；
     * 返回 null 表示应阻断（TaskAI 其他接口、目录外任务文件或外部地址）。
     */
    fun mapResourceRequest(previewUrl: String, requestUrl: String, baseUrl: String): String? {
        val preview = resolvePreviewUrl(previewUrl, baseUrl) ?: return null
        val request = requestUrl.toHttpUrlOrNull() ?: return null
        if (!sameOrigin(preview, request) || hasTraversal(request)) return null
        val directory = previewDirectoryPath(preview)
        val path = request.encodedPath
        if (path.startsWith(AGENT_FILES_PREFIX)) {
            if (!path.startsWith(directory)) return null
            return request.toString()
        }
        if (path.startsWith(API_PREFIX)) return null
        // 根路径资源交给桌面端根据预览 HTML 所在目录向上查找站点根目录，避免子目录页面找不到上级静态资源。
        val builder = preview.newBuilder()
            .encodedPath(preview.encodedPath)
            .query(null)
            .addQueryParameter("root", path)
        for (name in request.queryParameterNames) {
            if (name == "root") continue
            for (value in request.queryParameterValues(name)) {
                builder.addQueryParameter(name, value)
            }
        }
        return builder.build().toString()
    }

    /** 主页面导航只允许停留在当前预览地址。 */
    fun isAllowedNavigation(previewUrl: String, requestUrl: String, baseUrl: String): Boolean {
        val preview = resolvePreviewUrl(previewUrl, baseUrl) ?: return false
        val request = requestUrl.toHttpUrlOrNull() ?: return false
        if (!sameOrigin(preview, request) || hasTraversal(request)) return false
        return request.encodedPath == preview.encodedPath && request.encodedQuery == preview.encodedQuery
    }
}
