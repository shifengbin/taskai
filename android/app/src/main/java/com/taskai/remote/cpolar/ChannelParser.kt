package com.taskai.remote.cpolar

import org.jsoup.Jsoup
import org.jsoup.nodes.Document
import org.jsoup.nodes.Element
import java.util.Locale

/**
 * cpolar 状态页解析器。
 * 依次尝试表头映射、单元格内容识别以及全页地址兜底，兼容中英文状态页。
 */
object ChannelParser {
    private enum class Field { NAME, PROTOCOL, PUBLIC, LOCAL, STATUS }

    private data class Endpoint(
        val host: String,
        val port: Int?,
        val protocol: ChannelProtocol?,
    )

    private val URL_REGEX =
        Regex("""(?i)\b(tcp|https?)://([a-z0-9._-]+)(?::(\d{1,5}))?""")
    private val CPOLAR_HOST_REGEX =
        Regex("""(?i)\b((?:[a-z0-9-]+\.)+cpolar\.(?:cn|top|io|com))(?::(\d{1,5}))?""")
    private val LOCAL_ADDRESS_REGEX =
        Regex("""(?i)\b((?:localhost|127\.0\.0\.1|0\.0\.0\.0|(?:[a-z0-9-]+\.)*[a-z0-9-]+)):(\d{1,5})\b""")

    fun parse(html: String): List<Channel> {
        if (html.isBlank()) return emptyList()
        val doc = Jsoup.parse(html)
        val channels = LinkedHashMap<String, Channel>()
        doc.select("table").forEach { table -> parseTable(table, channels) }
        if (channels.isEmpty()) {
            parseFallback(doc, channels)
        }
        return deduplicateHttpHttps(channels.values.toList())
    }

    /** 同一公网地址同时存在 HTTP/HTTPS 时只保留 HTTPS。 */
    private fun deduplicateHttpHttps(channels: List<Channel>): List<Channel> {
        val result = mutableListOf<Channel>()
        val webIndex = mutableMapOf<String, Int>()
        for (channel in channels) {
            if (!channel.protocol.isHttp || channel.publicHost.isNullOrBlank()) {
                result.add(channel)
                continue
            }
            val key = httpAddressKey(channel)
            val index = webIndex[key]
            if (index == null) {
                webIndex[key] = result.size
                result.add(channel)
            } else {
                val existing = result[index]
                if (channel.protocol == ChannelProtocol.HTTPS && existing.protocol != ChannelProtocol.HTTPS) {
                    result[index] = channel
                }
            }
        }
        return result
    }

    private fun httpAddressKey(channel: Channel): String {
        val host = channel.publicHost.orEmpty().lowercase(Locale.ROOT)
        val port = channel.publicPort
        val portKey = if (port == null || port == 80 || port == 443) "" else ":$port"
        return host + portKey
    }

    private fun parseTable(table: Element, out: MutableMap<String, Channel>) {
        val allRows = table.select("tr")
        if (allRows.isEmpty()) return
        val headerRow = table.selectFirst("thead tr") ?: allRows.first()
        val headers = headerRow.select("th, td").map { it.text() }
        val headerMap = buildHeaderMap(headers)
        allRows.forEach { row ->
            if (row === headerRow && headerMap.isNotEmpty()) return@forEach
            val cells = row.select("th, td").map { it.text() }
            if (cells.isEmpty()) return@forEach
            buildChannel(cells, headerMap)?.let { addChannel(out, it) }
        }
    }

    private fun buildHeaderMap(headers: List<String>): Map<Field, Int> {
        if (headers.isEmpty()) return emptyMap()
        val map = mutableMapOf<Field, Int>()
        headers.forEachIndexed { index, text ->
            fieldOf(text)?.let { field ->
                if (!map.containsKey(field)) map[field] = index
            }
        }
        return if (map.size >= 2) map else emptyMap()
    }

    private fun fieldOf(text: String): Field? {
        val normalized = text.lowercase().replace(Regex("\\s+"), "")
        return when {
            normalized.contains("名称") || normalized.contains("name") ||
                normalized.contains("隧道") || normalized.contains("tunnel") -> Field.NAME
            normalized.contains("协议") || normalized.contains("protocol") ||
                normalized.contains("proto") || normalized.contains("类型") || normalized == "type" -> Field.PROTOCOL
            normalized.contains("公网") || normalized.contains("public") ||
                normalized.contains("remote") || normalized.contains("外网") ||
                normalized.contains("url") -> Field.PUBLIC
            normalized.contains("本地") || normalized.contains("local") ||
                normalized.contains("内网") || normalized.contains("target") -> Field.LOCAL
            normalized.contains("状态") || normalized.contains("status") -> Field.STATUS
            else -> null
        }
    }

    private fun buildChannel(cells: List<String>, headerMap: Map<Field, Int>): Channel? {
        fun cell(field: Field): String = headerMap[field]?.let { cells.getOrNull(it) }?.trim().orEmpty()
        val allText = cells.joinToString(" ")
        val protocolCell = cell(Field.PROTOCOL)
        val publicCell = cell(Field.PUBLIC)
        val localCell = cell(Field.LOCAL)
        val statusCell = cell(Field.STATUS)
        val nameCell = cell(Field.NAME)
        val endpoint = findEndpoint(listOf(publicCell, allText).firstOrNull { it.isNotBlank() }.orEmpty())
            ?: findEndpoint(allText) ?: return null
        val protocol = detectProtocol(protocolCell)
            ?: endpoint.protocol
            ?: detectProtocol(allText)
            ?: ChannelProtocol.UNKNOWN
        val name = nameCell.ifBlank {
            findName(cells, endpoint.host, protocolCell, statusCell, localCell)
        }.ifBlank {
            buildString {
                append(endpoint.host)
                endpoint.port?.let { append(":").append(it) }
            }
        }
        val localAddress = localCell.ifBlank {
            findLocalAddress(allText, endpoint.host)
        }.takeIf { it.isNotBlank() }
        return Channel(
            name = name.take(80),
            protocol = protocol,
            publicHost = endpoint.host,
            publicPort = endpoint.port,
            publicUrl = buildPublicUrl(protocol, endpoint),
            localAddress = localAddress,
            status = ChannelStatus.ONLINE,
            rawStatus = statusCell.takeIf { it.isNotBlank() }?.take(40),
        )
    }

    private fun findEndpoint(text: String): Endpoint? {
        URL_REGEX.find(text)?.let { match ->
            val scheme = match.groupValues[1].lowercase()
            val protocol = when (scheme) {
                "tcp" -> ChannelProtocol.TCP
                "https" -> ChannelProtocol.HTTPS
                "http" -> ChannelProtocol.HTTP
                else -> null
            }
            return Endpoint(match.groupValues[2], match.groupValues[3].toIntOrNull(), protocol)
        }
        CPOLAR_HOST_REGEX.find(text)?.let { match ->
            return Endpoint(match.groupValues[1], match.groupValues[2].toIntOrNull(), null)
        }
        return null
    }

    private fun detectProtocol(text: String): ChannelProtocol? {
        if (text.isBlank()) return null
        val lower = text.lowercase()
        return when {
            lower.contains("tcp") -> ChannelProtocol.TCP
            lower.contains("https") -> ChannelProtocol.HTTPS
            lower.contains("http") -> ChannelProtocol.HTTP
            else -> null
        }
    }

    private fun findName(
        cells: List<String>,
        host: String,
        protocolCell: String,
        statusCell: String,
        localCell: String,
    ): String {
        val skip = setOf(protocolCell, statusCell, localCell)
        return cells.asSequence()
            .map { it.trim() }
            .firstOrNull { text ->
                text.isNotBlank() &&
                    text !in skip &&
                    !text.contains(host, ignoreCase = true) &&
                    !text.contains("://") &&
                    detectProtocol(text) == null &&
                    detectStatus(text) == ChannelStatus.UNKNOWN
            }
            .orEmpty()
    }

    private fun findLocalAddress(text: String, publicHost: String): String {
        return LOCAL_ADDRESS_REGEX.findAll(text)
            .map { it.value }
            .firstOrNull { value ->
                val host = value.substringBeforeLast(':')
                host != publicHost && !host.contains("cpolar", ignoreCase = true)
            }
            .orEmpty()
    }

    private fun detectStatus(text: String): ChannelStatus {
        val lower = text.lowercase()
        return when {
            lower.contains("offline") || lower.contains("inactive") ||
                lower.contains("stopped") || lower.contains("离线") ||
                lower.contains("停止") -> ChannelStatus.OFFLINE
            lower.contains("online") || lower.contains("active") ||
                lower.contains("running") || lower.contains("在线") ||
                lower.contains("正常") -> ChannelStatus.ONLINE
            else -> ChannelStatus.UNKNOWN
        }
    }

    private fun buildPublicUrl(protocol: ChannelProtocol, endpoint: Endpoint): String? {
        val scheme = protocol.scheme.ifBlank { endpoint.protocol?.scheme.orEmpty() }
        if (scheme.isBlank()) return null
        return buildString {
            append(scheme).append("://").append(endpoint.host)
            endpoint.port?.let { append(":").append(it) }
        }
    }

    private fun parseFallback(doc: Document, out: MutableMap<String, Channel>) {
        doc.select("a[href], code, td, li, span").forEach { element ->
            val text = element.text().trim()
            val href = element.attr("href")
            val endpoint = findEndpoint("$text $href") ?: return@forEach
            val protocol = endpoint.protocol ?: detectProtocol(text) ?: ChannelProtocol.UNKNOWN
            val name = text.takeIf { it.isNotBlank() && !it.contains("://") && it.length <= 80 }
                ?: buildString {
                    append(endpoint.host)
                    endpoint.port?.let { append(":").append(it) }
                }
            val rowText = element.parent()?.text().orEmpty().ifBlank { text }
            addChannel(
                out,
                Channel(
                    name = name,
                    protocol = protocol,
                    publicHost = endpoint.host,
                    publicPort = endpoint.port,
                    publicUrl = buildPublicUrl(protocol, endpoint),
                    localAddress = findLocalAddress(rowText, endpoint.host).takeIf { it.isNotBlank() },
                    status = detectStatus(rowText),
                ),
            )
        }
    }

    private fun addChannel(out: MutableMap<String, Channel>, channel: Channel) {
        val key = channel.name.ifBlank { channel.endpoint ?: return }
        val existing = out[key]
        if (existing == null || preferCandidate(existing, channel)) {
            out[key] = channel
        }
    }

    private fun preferCandidate(existing: Channel, candidate: Channel): Boolean {
        val existingHttps = existing.protocol == ChannelProtocol.HTTPS ||
            existing.publicUrl?.startsWith("https://", ignoreCase = true) == true
        val candidateHttps = candidate.protocol == ChannelProtocol.HTTPS ||
            candidate.publicUrl?.startsWith("https://", ignoreCase = true) == true
        if (candidateHttps != existingHttps) return candidateHttps
        return score(candidate) > score(existing)
    }

    private fun score(channel: Channel): Int {
        var score = 0
        if (channel.publicUrl != null) score += 2
        if (channel.publicPort != null) score += 1
        if (channel.status != ChannelStatus.UNKNOWN) score += 1
        if (channel.localAddress != null) score += 1
        return score
    }
}
