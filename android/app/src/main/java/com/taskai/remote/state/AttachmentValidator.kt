package com.taskai.remote.state

/** Agent 附件上传前的大小和媒体类型校验，与服务端 20MB 限制保持一致。 */
object AttachmentValidator {
    const val MAX_ATTACHMENT_SIZE: Long = 20L * 1024 * 1024

    fun errorForSize(name: String, size: Long): String? {
        if (size <= MAX_ATTACHMENT_SIZE) return null
        return "附件 ${name.ifBlank { "文件" }} 超过 20MB 上限"
    }

    fun mediaTypeOrFallback(type: String?): String =
        type?.takeIf { it.isNotBlank() } ?: "application/octet-stream"
}
