package com.taskai.remote.state

import com.taskai.remote.model.AgentFileLink
import kotlinx.coroutines.CompletableDeferred
import java.net.URLDecoder
import java.util.concurrent.ConcurrentHashMap

private val dangerousFileProtocol = Regex("^\\s*(javascript|data|vbscript):", RegexOption.IGNORE_CASE)
private val externalFileProtocol = Regex("^\\s*(https?:|mailto:)", RegexOption.IGNORE_CASE)
private val anyFileProtocol = Regex("^\\s*[a-z][a-z0-9+.-]*:", RegexOption.IGNORE_CASE)
private val windowsFilePath = Regex("^/?[a-z]:[\\\\/]", RegexOption.IGNORE_CASE)

/** 去掉 Markdown 链接目标两侧的尖括号包装。 */
fun stripAngleTarget(target: String): String {
    val trimmed = target.trim()
    return if (trimmed.length >= 2 && trimmed.startsWith("<") && trimmed.endsWith(">")) {
        trimmed.substring(1, trimmed.length - 1).trim()
    } else {
        trimmed
    }
}

private fun decodeFileTarget(value: String): String {
    if (!value.contains('%')) return value
    return try {
        URLDecoder.decode(value.replace("+", "%2B"), Charsets.UTF_8.name())
    } catch (_: Exception) {
        value
    }
}

/** 把 Markdown 解析器规范化过的目标还原为可交给远程解析接口的路径。 */
fun normalizeAgentFileTarget(target: String): String = decodeFileTarget(stripAngleTarget(target))

/** 判断 Markdown 链接目标是否属于需要远程解析的本地任务文件。 */
fun isLocalAgentFileTarget(target: String): Boolean {
    val value = stripAngleTarget(target)
    if (value.isEmpty()) return false
    val decoded = decodeFileTarget(value)
    if (dangerousFileProtocol.containsMatchIn(value) || dangerousFileProtocol.containsMatchIn(decoded)) return false
    if (externalFileProtocol.containsMatchIn(value) || externalFileProtocol.containsMatchIn(decoded)) return false
    if (value.startsWith("//") || value.startsWith("#")) return false
    if (value.startsWith("file:", ignoreCase = true) || decoded.startsWith("file:", ignoreCase = true)) return true
    if (windowsFilePath.containsMatchIn(decoded)) return true
    if (anyFileProtocol.containsMatchIn(value) || anyFileProtocol.containsMatchIn(decoded)) return false
    return true
}

/** 缓存本地文件解析结果和图片字节，并合并同一目标的并发请求。 */
class AgentFileCache {
    private val links = ConcurrentHashMap<String, AgentFileLink>()
    private val linkRequests = ConcurrentHashMap<String, CompletableDeferred<AgentFileLink>>()
    private val images = ConcurrentHashMap<String, ByteArray>()
    private val imageRequests = ConcurrentHashMap<String, CompletableDeferred<ByteArray>>()

    fun cachedLink(taskId: String, target: String): AgentFileLink? = links[cacheKey(taskId, target)]

    fun cachedImage(url: String): ByteArray? = images[url]

    suspend fun resolve(taskId: String, target: String, loader: suspend (String) -> AgentFileLink): AgentFileLink {
        val normalized = normalizeAgentFileTarget(target)
        val key = cacheKey(taskId, normalized)
        links[key]?.let { return it }
        val deferred = CompletableDeferred<AgentFileLink>()
        val existing = linkRequests.putIfAbsent(key, deferred)
        if (existing != null) return existing.await()
        try {
            val link = loader(normalized)
            links[key] = link
            deferred.complete(link)
            return link
        } catch (error: Throwable) {
            deferred.completeExceptionally(error)
            throw error
        } finally {
            linkRequests.remove(key, deferred)
        }
    }

    suspend fun image(url: String, loader: suspend () -> ByteArray): ByteArray {
        images[url]?.let { return it }
        val deferred = CompletableDeferred<ByteArray>()
        val existing = imageRequests.putIfAbsent(url, deferred)
        if (existing != null) return existing.await()
        try {
            val bytes = loader()
            images[url] = bytes
            deferred.complete(bytes)
            return bytes
        } catch (error: Throwable) {
            deferred.completeExceptionally(error)
            throw error
        } finally {
            imageRequests.remove(url, deferred)
        }
    }

    fun clear() {
        links.clear()
        images.clear()
    }

    private fun cacheKey(taskId: String, target: String): String = "$taskId\u0000${normalizeAgentFileTarget(target)}"
}

/** 去掉路径分隔符并清理可能导致下载失败的字符。 */
fun sanitizeDownloadFileName(name: String): String {
    val base = name.trim().substringAfterLast('/').substringAfterLast('\\')
    val cleaned = base.map { ch ->
        if (ch.code < 32 || ch in "\\/:*?\"<>|") '_' else ch
    }.joinToString("").trim().trim('.')
    return cleaned.ifEmpty { "download" }
}

/** 生成不覆盖已有文件的下载文件名：重名时追加 (1)、(2) 序号。 */
fun uniqueDownloadFileName(name: String, existing: Set<String>): String {
    val safe = sanitizeDownloadFileName(name)
    if (safe !in existing) return safe
    val dot = safe.lastIndexOf('.')
    val stem = if (dot > 0) safe.substring(0, dot) else safe
    val extension = if (dot > 0) safe.substring(dot) else ""
    var index = 1
    while (true) {
        val candidate = "$stem ($index)$extension"
        if (candidate !in existing) return candidate
        index += 1
    }
}

/** 根据文件名扩展名推断下载和预览使用的 MIME 类型。 */
fun agentFileMimeType(name: String): String = when (name.substringAfterLast('.', "").lowercase()) {
    "png" -> "image/png"
    "jpg", "jpeg" -> "image/jpeg"
    "gif" -> "image/gif"
    "webp" -> "image/webp"
    "bmp" -> "image/bmp"
    "html", "htm" -> "text/html"
    "css" -> "text/css"
    "js" -> "application/javascript"
    "json" -> "application/json"
    "svg" -> "image/svg+xml"
    "txt", "md", "log" -> "text/plain"
    "pdf" -> "application/pdf"
    else -> "application/octet-stream"
}
