package com.taskai.remote.ui

import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import com.taskai.remote.state.isLocalAgentFileTarget
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class MarkdownTest {
    @Test
    fun parseMarkdownBlocksHandlesHeadingsParagraphsListsAndCode() {
        val source = """
            # 标题
            段落一
            续行

            - 项目一
            1. 有序项

            ```kotlin
            val x = 1
            println(x)
            ```
        """.trimIndent()
        val blocks = parseMarkdownBlocks(source)
        assertEquals(5, blocks.size)
        assertEquals(MarkdownBlock.Heading(1, "标题"), blocks[0])
        assertEquals(MarkdownBlock.Paragraph("段落一\n续行"), blocks[1])
        assertEquals(MarkdownBlock.ListItem("-", "项目一"), blocks[2])
        assertEquals(MarkdownBlock.ListItem("1.", "有序项"), blocks[3])
        assertEquals(MarkdownBlock.CodeBlock("kotlin", "val x = 1\nprintln(x)"), blocks[4])
    }

    @Test
    fun parseMarkdownBlocksTreatsUnclosedCodeFenceAsCode() {
        val blocks = parseMarkdownBlocks("```json\n{\"a\":1}")
        assertEquals(1, blocks.size)
        assertEquals(MarkdownBlock.CodeBlock("json", "{\"a\":1}"), blocks.single())
    }

    @Test
    fun inlineMarkdownStripsMarkersAndAddsStyles() {
        val annotated = buildInlineMarkdown("这是 **粗体**、*斜体*、`代码` 和 [链接](https://example.com)")
        assertEquals("这是 粗体、斜体、代码 和 链接", annotated.text)
        val spans = annotated.spanStyles.map { it.item }
        assertTrue(spans.any { it.fontWeight == FontWeight.Bold })
        assertTrue(spans.any { it.fontStyle == androidx.compose.ui.text.font.FontStyle.Italic })
        assertTrue(spans.any { it.fontFamily == FontFamily.Monospace })
        assertTrue(spans.any { it.textDecoration == TextDecoration.Underline })
    }

    @Test
    fun inlineMarkdownLeavesPlainTextUnchanged() {
        val plain = "普通消息包含 * 和 [ 不完整符号"
        assertEquals(plain, buildInlineMarkdown(plain).text)
    }

    @Test
    fun parseInlineTokensRecognizesImagesLinksAndAnglePaths() {
        val tokens = parseMarkdownInlineTokens("看图 ![截图](<my file.png>) 和 [报告](report.pdf)")
        val image = tokens.first { it.isImage }
        assertEquals("截图", image.text)
        assertEquals("my file.png", image.target)
        val link = tokens.first { it.target == "report.pdf" }
        assertEquals("报告", link.text)
        assertFalse(link.isImage)
        assertTrue(isLocalAgentFileTarget(image.target!!))
        assertTrue(isLocalAgentFileTarget(link.target!!))
        assertTrue(isLocalAgentFileTarget("file:///tmp/demo.html"))
        assertTrue(isLocalAgentFileTarget("<C:\\tmp\\demo.png>"))
        assertFalse(isLocalAgentFileTarget("https://example.com/a.png"))
        assertFalse(isLocalAgentFileTarget("javascript:alert(1)"))
        assertFalse(isLocalAgentFileTarget("data:text/html,hi"))
    }

    @Test
    fun buildInlineMarkdownKeepsAltTextAndStylesForImageSyntax() {
        val annotated = buildInlineMarkdown("**粗体** ![图片](img.png) [说明](demo.html)")
        assertEquals("粗体 图片 说明", annotated.text)
        val spans = annotated.spanStyles.map { it.item }
        assertTrue(spans.any { it.fontWeight == FontWeight.Bold })
        assertTrue(spans.count { it.textDecoration == TextDecoration.Underline } >= 2)
    }

    @Test
    fun malformedMarkdownDoesNotCrash() {
        val samples = listOf("![未闭合](<a.png", "[空]()", "![图](", "[](", "![](<>)", "文本 [链接](no-close")
        samples.forEach { sample ->
            val tokens = parseMarkdownInlineTokens(sample)
            assertTrue(tokens.isNotEmpty())
            buildInlineMarkdown(sample)
        }
    }
}
