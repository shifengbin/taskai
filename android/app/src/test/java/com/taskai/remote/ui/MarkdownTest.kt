package com.taskai.remote.ui

import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import org.junit.Assert.assertEquals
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
}
