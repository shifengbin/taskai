package com.taskai.remote.state

import android.app.Activity
import android.app.Instrumentation
import android.content.Intent
import android.os.Bundle
import android.view.accessibility.AccessibilityNodeInfo
import androidx.activity.compose.setContent
import androidx.compose.material3.Text
import androidx.compose.runtime.mutableStateOf
import com.taskai.remote.MainActivity
import com.taskai.remote.model.AgentTimelinePage
import com.taskai.remote.model.AgentTimelineTurn
import com.taskai.remote.net.RemoteException
import com.taskai.remote.ui.TimelineLoadStatus
import kotlinx.coroutines.runBlocking

/** 在模拟器使用实际加载组件验证网络中断、点击重试与空会话。 */
class TimelineTransferTest : Instrumentation() {
    override fun onCreate(arguments: Bundle?) {
        super.onCreate(arguments)
        start()
    }

    override fun onStart() {
        val result = runCatching {
            uiAutomation.waitForIdle(100, 3000)
            val intent = Intent(targetContext, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            val activity = startActivitySync(intent) as MainActivity
            for (view in listOf("compact", "detailed")) verifyRecovery(activity, view)
            runOnMainSync { activity.finish() }
        }
        finish(if (result.isSuccess) Activity.RESULT_OK else Activity.RESULT_CANCELED, Bundle().apply {
            putString("result", result.exceptionOrNull()?.stackTraceToString() ?: "通过精简和详细视图重试测试")
        })
    }

    private fun verifyRecovery(activity: MainActivity, view: String) {
        val state = mutableStateOf(createEmptyTimelineState(view).copy(loading = true))
        var clicks = 0
        runOnMainSync {
            activity.setContent {
                TimelineLoadStatus(state.value) {
                    clicks++
                    val page = AgentTimelinePage(turns = listOf(AgentTimelineTurn(id = "恢复成功")))
                    state.value = applyTimelinePage(state.value, page, view)
                }
                if (state.value.loaded) Text(state.value.turns.single().id)
            }
        }
        findText("正在加载聊天记录")
        var requests = 0
        val failure = runCatching {
            runBlocking {
                readTimelinePage {
                    requests++
                    throw RemoteException(0, "network_error", "网络中断")
                }
            }
        }.exceptionOrNull()!!
        check(requests == 2)
        runOnMainSync { state.value = state.value.loadFailed(failure.message.orEmpty()) }
        findText("网络中断")
        var button = findText("重新加载")
        while (!button.isClickable) button = checkNotNull(button.parent)
        check(button.performAction(AccessibilityNodeInfo.ACTION_CLICK))
        findText("恢复成功")
        check(clicks == 1)
    }

    private fun findText(text: String): AccessibilityNodeInfo {
        repeat(40) {
            waitForIdleSync()
            uiAutomation.rootInActiveWindow?.let { root ->
                findNode(root, text)?.let { return it }
            }
            android.os.SystemClock.sleep(100)
        }
        error("找不到控件 $text")
    }

    private fun findNode(node: AccessibilityNodeInfo, text: String): AccessibilityNodeInfo? {
        if (node.text?.contains(text) == true) return node
        for (index in 0 until node.childCount) {
            val child = node.getChild(index) ?: continue
            findNode(child, text)?.let { return it }
        }
        return null
    }
}
