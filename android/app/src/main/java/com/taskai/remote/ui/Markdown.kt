package com.taskai.remote.ui

import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp

sealed class MarkdownBlock {
    data class Heading(val level: Int, val text: String) : MarkdownBlock()
    data class Paragraph(val text: String) : MarkdownBlock()
    data class ListItem(val marker: String, val text: String) : MarkdownBlock()
    data class CodeBlock(val language: String, val code: String) : MarkdownBlock()
}

/** 精简 Markdown 解析：标题、段落、列表和围栏代码块。 */
fun parseMarkdownBlocks(source: String): List<MarkdownBlock> {
    val blocks = mutableListOf<MarkdownBlock>()
    val lines = source.replace("\r\n", "\n").split('\n')
    val paragraph = StringBuilder()
    var codeFence: String? = null
    val code = StringBuilder()

    fun flushParagraph() {
        if (paragraph.isNotEmpty()) {
            blocks.add(MarkdownBlock.Paragraph(paragraph.toString().trim()))
            paragraph.setLength(0)
        }
    }

    for (line in lines) {
        val trimmedStart = line.trimStart()
        if (codeFence != null) {
            if (trimmedStart.startsWith("```")) {
                blocks.add(MarkdownBlock.CodeBlock(codeFence, code.toString().trimEnd('\n')))
                code.setLength(0)
                codeFence = null
            } else {
                code.append(line).append('\n')
            }
            continue
        }
        if (trimmedStart.startsWith("```")) {
            flushParagraph()
            codeFence = trimmedStart.removePrefix("```").trim()
            continue
        }
        if (line.isBlank()) {
            flushParagraph()
            continue
        }
        val heading = Regex("^(#{1,6})\\s+(.*)$").matchEntire(line)
        if (heading != null) {
            flushParagraph()
            blocks.add(MarkdownBlock.Heading(heading.groupValues[1].length, heading.groupValues[2].trim()))
            continue
        }
        val listItem = Regex("^(\\s*)([-*+]|\\d+\\.)\\s+(.*)$").matchEntire(line)
        if (listItem != null) {
            flushParagraph()
            blocks.add(MarkdownBlock.ListItem(listItem.groupValues[2], listItem.groupValues[3]))
            continue
        }
        if (paragraph.isNotEmpty()) {
            paragraph.append('\n')
        }
        paragraph.append(line)
    }
    if (codeFence != null) {
        blocks.add(MarkdownBlock.CodeBlock(codeFence, code.toString().trimEnd('\n')))
    }
    flushParagraph()
    return blocks
}

/** 解析行内粗体、斜体、行内代码和链接。 */
fun buildInlineMarkdown(text: String): AnnotatedString {
    return buildAnnotatedString {
        appendInline(this, text, bold = false, italic = false)
    }
}

private fun appendInline(
    builder: AnnotatedString.Builder,
    text: String,
    bold: Boolean,
    italic: Boolean,
) {
    val baseStyle = SpanStyle(
        fontWeight = if (bold) FontWeight.Bold else null,
        fontStyle = if (italic) FontStyle.Italic else null,
    )
    var index = 0
    while (index < text.length) {
        val remaining = text.substring(index)
        when {
            remaining.startsWith("**") || remaining.startsWith("__") -> {
                val marker = remaining.substring(0, 2)
                val end = text.indexOf(marker, index + 2)
                if (end > index + 2) {
                    val inner = text.substring(index + 2, end)
                    if (bold) {
                        appendStyled(builder, inner, baseStyle)
                    } else {
                        builder.withStyle(SpanStyle(fontWeight = FontWeight.Bold).merge(baseStyle)) {
                            appendInline(this, inner, bold = true, italic = italic)
                        }
                    }
                    index = end + 2
                    continue
                }
            }
            remaining.startsWith("`") -> {
                val end = text.indexOf('`', index + 1)
                if (end > index + 1) {
                    val inner = text.substring(index + 1, end)
                    builder.withStyle(
                        SpanStyle(fontFamily = FontFamily.Monospace).merge(baseStyle),
                    ) { append(inner) }
                    index = end + 1
                    continue
                }
            }
            remaining.startsWith("[") -> {
                val closeLabel = text.indexOf("](", index + 1)
                val closeUrl = if (closeLabel > 0) text.indexOf(')', closeLabel + 2) else -1
                if (closeLabel > 0 && closeUrl > closeLabel) {
                    val label = text.substring(index + 1, closeLabel)
                    val url = text.substring(closeLabel + 2, closeUrl)
                    // 链接仅做样式展示，外部链接由系统浏览器处理。
                    builder.withStyle(SpanStyle(color = MaterialThemeLinkColor, textDecoration = TextDecoration.Underline).merge(baseStyle)) {
                        appendInline(this, label, bold, italic)
                    }
                    index = closeUrl + 1
                    continue
                }
            }
            (remaining.startsWith("*") && !remaining.startsWith("**")) || remaining.startsWith("_") -> {
                val marker = remaining.substring(0, 1)
                val end = text.indexOf(marker, index + 1)
                if (end > index + 1) {
                    val inner = text.substring(index + 1, end)
                    if (italic) {
                        appendStyled(builder, inner, baseStyle)
                    } else {
                        builder.withStyle(SpanStyle(fontStyle = FontStyle.Italic).merge(baseStyle)) {
                            appendInline(this, inner, bold = bold, italic = true)
                        }
                    }
                    index = end + 1
                    continue
                }
            }
        }
        val ch = text[index]
        if (baseStyle.fontWeight != null || baseStyle.fontStyle != null) {
            builder.withStyle(baseStyle) { append(ch) }
        } else {
            builder.append(ch)
        }
        index += 1
    }
}

private fun appendStyled(builder: AnnotatedString.Builder, text: String, style: SpanStyle) {
    builder.withStyle(style) { append(text) }
}

private val MaterialThemeLinkColor = Color(0xFF2563EB)

@Composable
fun MarkdownText(text: String, modifier: Modifier = Modifier, fillWidth: Boolean = true) {
    val blocks = remember(text) { parseMarkdownBlocks(text) }
    val blockModifier = if (fillWidth) Modifier.fillMaxWidth() else Modifier
    SelectionContainer(modifier = modifier) {
        Column {
            blocks.forEach { block ->
                when (block) {
                    is MarkdownBlock.Heading -> {
                        val style = when (block.level) {
                            1 -> MaterialTheme.typography.titleLarge
                            2 -> MaterialTheme.typography.titleMedium
                            else -> MaterialTheme.typography.titleSmall
                        }
                        Text(
                            buildInlineMarkdown(block.text),
                            style = style,
                            fontWeight = FontWeight.Bold,
                            modifier = blockModifier.padding(2.dp),
                        )
                    }
                    is MarkdownBlock.Paragraph -> {
                        Text(
                            buildInlineMarkdown(block.text),
                            style = MaterialTheme.typography.bodyMedium,
                            modifier = blockModifier.padding(2.dp),
                        )
                    }
                    is MarkdownBlock.ListItem -> {
                        Row(modifier = blockModifier.padding(2.dp)) {
                            Text("${block.marker} ", style = MaterialTheme.typography.bodyMedium)
                            Text(
                                buildInlineMarkdown(block.text),
                                style = MaterialTheme.typography.bodyMedium,
                                modifier = Modifier.weight(1f),
                            )
                        }
                    }
                    is MarkdownBlock.CodeBlock -> {
                        Surface(
                            color = MaterialTheme.colorScheme.surfaceVariant,
                            shape = MaterialTheme.shapes.small,
                            modifier = blockModifier.padding(2.dp),
                        ) {
                            Text(
                                block.code,
                                fontFamily = FontFamily.Monospace,
                                style = MaterialTheme.typography.bodySmall,
                                modifier = Modifier
                                    .horizontalScroll(rememberScrollState())
                                    .padding(8.dp),
                            )
                        }
                    }
                }
            }
        }
    }
}
