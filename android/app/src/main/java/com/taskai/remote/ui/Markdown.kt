package com.taskai.remote.ui

import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.LocalTextStyle
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import com.taskai.remote.state.isLocalAgentFileTarget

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

/** Markdown 行内片段：保留样式，并携带链接或图片目标。 */
data class MarkdownInlineToken(
    val text: String,
    val bold: Boolean = false,
    val italic: Boolean = false,
    val code: Boolean = false,
    val target: String? = null,
    val isImage: Boolean = false,
)

/** 把行内 Markdown 拆分为带样式和链接信息的片段。 */
fun parseMarkdownInlineTokens(text: String): List<MarkdownInlineToken> {
    val tokens = mutableListOf<MarkdownInlineToken>()
    appendInlineTokens(text, bold = false, italic = false, code = false, target = null, image = false, out = tokens)
    return tokens
}

private fun appendInlineTokens(
    text: String,
    bold: Boolean,
    italic: Boolean,
    code: Boolean,
    target: String?,
    image: Boolean,
    out: MutableList<MarkdownInlineToken>,
) {
    if (code) {
        appendInlineToken(out, MarkdownInlineToken(text, bold, italic, code = true, target = target, isImage = image))
        return
    }
    var index = 0
    while (index < text.length) {
        val remaining = text.substring(index)
        when {
            remaining.startsWith("**") || remaining.startsWith("__") -> {
                val marker = remaining.substring(0, 2)
                val end = text.indexOf(marker, index + 2)
                if (end > index + 2) {
                    appendInlineTokens(text.substring(index + 2, end), true, italic, false, target, image, out)
                    index = end + 2
                    continue
                }
            }
            remaining.startsWith("`") -> {
                val end = text.indexOf('`', index + 1)
                if (end > index + 1) {
                    appendInlineToken(out, MarkdownInlineToken(text.substring(index + 1, end), bold, italic, code = true, target = target, isImage = image))
                    index = end + 1
                    continue
                }
            }
            remaining.startsWith("![") || remaining.startsWith("[") -> {
                val isImage = remaining.startsWith("![")
                val labelStart = index + if (isImage) 2 else 1
                val closeLabel = text.indexOf("](", labelStart)
                if (closeLabel > 0) {
                    val parsed = parseLinkTarget(text, closeLabel + 2)
                    if (parsed != null) {
                        val label = text.substring(labelStart, closeLabel)
                        appendInlineTokens(label, bold, italic, false, parsed.first, isImage, out)
                        index = parsed.second
                        continue
                    }
                }
            }
            (remaining.startsWith("*") && !remaining.startsWith("**")) || remaining.startsWith("_") -> {
                val marker = remaining.substring(0, 1)
                val end = text.indexOf(marker, index + 1)
                if (end > index + 1) {
                    appendInlineTokens(text.substring(index + 1, end), bold, true, false, target, image, out)
                    index = end + 1
                    continue
                }
            }
        }
        appendInlineToken(out, MarkdownInlineToken(text[index].toString(), bold, italic, target = target, isImage = image))
        index += 1
    }
}

/** 解析链接目标，支持尖括号包裹带空格的路径；返回目标文本和结束位置。 */
private fun parseLinkTarget(text: String, start: Int): Pair<String, Int>? {
    if (start >= text.length) return null
    if (text[start] == '<') {
        val closeAngle = text.indexOf('>', start + 1)
        if (closeAngle <= start + 1) return null
        val closeParen = closeAngle + 1
        if (closeParen >= text.length || text[closeParen] != ')') return null
        return text.substring(start + 1, closeAngle).trim() to (closeParen + 1)
    }
    val closeParen = text.indexOf(')', start)
    if (closeParen <= start) return null
    return text.substring(start, closeParen).trim() to (closeParen + 1)
}

private fun appendInlineToken(out: MutableList<MarkdownInlineToken>, token: MarkdownInlineToken) {
    if (token.text.isEmpty() && token.target == null) return
    val previous = out.lastOrNull()
    if (previous != null && previous.copy(text = "") == token.copy(text = "")) {
        out[out.lastIndex] = previous.copy(text = previous.text + token.text)
    } else {
        out.add(token)
    }
}

private fun appendTokens(builder: AnnotatedString.Builder, tokens: List<MarkdownInlineToken>) {
    for (token in tokens) {
        val style = SpanStyle(
            fontWeight = if (token.bold) FontWeight.Bold else null,
            fontStyle = if (token.italic) FontStyle.Italic else null,
            fontFamily = if (token.code) FontFamily.Monospace else null,
            color = if (token.target != null) MaterialThemeLinkColor else Color.Unspecified,
            textDecoration = if (token.target != null) TextDecoration.Underline else null,
        )
        if (!token.bold && !token.italic && !token.code && token.target == null) {
            builder.append(token.text)
        } else {
            builder.withStyle(style) { append(token.text) }
        }
    }
}

internal fun buildAnnotatedFromTokens(tokens: List<MarkdownInlineToken>): AnnotatedString = buildAnnotatedString {
    appendTokens(this, tokens)
}

/** 解析行内粗体、斜体、行内代码和链接（含图片语法）。 */
fun buildInlineMarkdown(text: String): AnnotatedString =
    buildAnnotatedFromTokens(parseMarkdownInlineTokens(text))

private val MaterialThemeLinkColor = Color(0xFF2563EB)

private sealed interface InlineRenderPart {
    data class TextPart(val tokens: List<MarkdownInlineToken>) : InlineRenderPart
    data class LocalFilePart(val token: MarkdownInlineToken) : InlineRenderPart
}

private fun groupInlineRenderParts(tokens: List<MarkdownInlineToken>): List<InlineRenderPart> {
    val parts = mutableListOf<InlineRenderPart>()
    val pending = mutableListOf<MarkdownInlineToken>()
    fun flush() {
        if (pending.isNotEmpty()) {
            parts.add(InlineRenderPart.TextPart(pending.toList()))
            pending.clear()
        }
    }
    for (token in tokens) {
        val target = token.target
        if (target != null && isLocalAgentFileTarget(target)) {
            flush()
            parts.add(InlineRenderPart.LocalFilePart(token))
        } else {
            pending.add(token)
        }
    }
    flush()
    return parts
}

/** 渲染一段行内 Markdown；包含本地文件目标时拆分为文本和本地文件组件。 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun MarkdownInlineText(
    text: String,
    modifier: Modifier = Modifier,
    style: TextStyle = LocalTextStyle.current,
    streaming: Boolean = false,
) {
    val handler = LocalAgentFileHandler.current
    val tokens = remember(text) { parseMarkdownInlineTokens(text) }
    val hasLocalFile = handler != null && tokens.any { token -> token.target?.let(::isLocalAgentFileTarget) == true }
    if (!hasLocalFile) {
        Text(buildAnnotatedFromTokens(tokens), style = style, modifier = modifier)
        return
    }
    val parts = remember(tokens) { groupInlineRenderParts(tokens) }
    FlowRow(
        modifier = modifier,
        horizontalArrangement = Arrangement.Start,
        verticalArrangement = Arrangement.Center,
    ) {
        parts.forEach { part ->
            when (part) {
                is InlineRenderPart.TextPart -> Text(buildAnnotatedFromTokens(part.tokens), style = style)
                is InlineRenderPart.LocalFilePart -> AgentLocalFileToken(part.token, handler!!, streaming)
            }
        }
    }
}

@Composable
fun MarkdownText(text: String, modifier: Modifier = Modifier, fillWidth: Boolean = true, streaming: Boolean = false) {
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
                        MarkdownInlineText(
                            block.text,
                            style = style.copy(fontWeight = FontWeight.Bold),
                            modifier = blockModifier.padding(2.dp),
                            streaming = streaming,
                        )
                    }
                    is MarkdownBlock.Paragraph -> {
                        MarkdownInlineText(
                            block.text,
                            style = MaterialTheme.typography.bodyMedium,
                            modifier = blockModifier.padding(2.dp),
                            streaming = streaming,
                        )
                    }
                    is MarkdownBlock.ListItem -> {
                        Row(modifier = blockModifier.padding(2.dp)) {
                            Text("${block.marker} ", style = MaterialTheme.typography.bodyMedium)
                            MarkdownInlineText(
                                block.text,
                                style = MaterialTheme.typography.bodyMedium,
                                modifier = Modifier.weight(1f),
                                streaming = streaming,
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
