package com.taskai.remote.cpolar

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class ChannelParserTest {
    @Test
    fun parsesChineseStatusTableAndDeduplicatesHttps() {
        val html = """
            <html><body>
            <table>
              <thead><tr><th>名称</th><th>协议</th><th>公网地址</th><th>本地地址</th><th>状态</th></tr></thead>
              <tbody>
                <tr><td>taskai</td><td>http</td><td>http://taskai.cpolar.cn</td><td>http://127.0.0.1:18766</td><td>在线</td></tr>
                <tr><td>taskai</td><td>https</td><td>https://taskai.cpolar.cn</td><td>http://127.0.0.1:18766</td><td>在线</td></tr>
                <tr><td>ssh</td><td>tcp</td><td>tcp://1.tcp.cpolar.cn:12345</td><td>127.0.0.1:22</td><td>在线</td></tr>
              </tbody>
            </table>
            </body></html>
        """.trimIndent()

        val channels = ChannelParser.parse(html)

        assertEquals(2, channels.size)
        val taskai = channels.first { it.name == "taskai" }
        assertEquals(ChannelProtocol.HTTPS, taskai.protocol)
        assertEquals("https://taskai.cpolar.cn", taskai.publicUrl)
        assertEquals("https://taskai.cpolar.cn", taskai.connectableUrl)
        assertEquals("http://127.0.0.1:18766", taskai.localAddress)
        assertEquals(ChannelStatus.ONLINE, taskai.status)
        val ssh = channels.first { it.name == "ssh" }
        assertEquals(ChannelProtocol.TCP, ssh.protocol)
        assertEquals("tcp://1.tcp.cpolar.cn:12345", ssh.publicUrl)
        assertEquals(null, ssh.connectableUrl)
    }

    @Test
    fun parsesEnglishHeadersAndFallbackLinks() {
        val tableHtml = """
            <table>
              <tr><th>Name</th><th>Protocol</th><th>Public URL</th><th>Local</th><th>Status</th></tr>
              <tr><td>web</td><td>HTTP</td><td>http://web.cpolar.top</td><td>localhost:8080</td><td>online</td></tr>
            </table>
        """.trimIndent()
        val tableChannels = ChannelParser.parse(tableHtml)
        assertEquals(1, tableChannels.size)
        assertEquals(ChannelProtocol.HTTP, tableChannels[0].protocol)
        assertEquals("https://web.cpolar.top", tableChannels[0].connectableUrl)

        val fallbackChannels = ChannelParser.parse("""<div><a href="https://abc.cpolar.cn">打开隧道</a></div>""")
        assertEquals(1, fallbackChannels.size)
        assertTrue(fallbackChannels[0].publicUrl == "https://abc.cpolar.cn")
    }

    @Test
    fun blankHtmlReturnsEmptyList() {
        assertTrue(ChannelParser.parse("").isEmpty())
    }
}
