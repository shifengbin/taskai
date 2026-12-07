# 代理聊天菜单项图标 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在任务右键菜单和“任务操作”下拉菜单中，为 `agent-chat`（代理聊天）菜单项显示 Bot 图标。

**Architecture:** 复用 `TaskTree.tsx` 里现有的“按 `item.kind` 渲染图标”分支，补一个 `agent-chat` 分支即可；`Bot` 图标已由 `lucide-react` 提供且该文件已经 import，不新增依赖。测试扩展现有代理聊天菜单用例，断言两个入口的菜单项都包含图标，且可访问名称仍为纯文本。

**Tech Stack:** React 18、TypeScript、Tailwind CSS、lucide-react、Vitest、Testing Library

**Spec:** 本次会话中已确认的设计（2026-12-07）：统一使用 `Bot` 图标，尺寸 `h-4 w-4`，只改前端渲染层，不改后端、设置结构和点击逻辑。

## Global Constraints

- 图标固定使用 `lucide-react` 的 `Bot`，不新增依赖、不引入品牌资源。
- 图标尺寸固定为 `h-4 w-4`，与同一菜单中的其它图标一致。
- 不改变菜单点击行为、菜单项过滤规则、可用性判断和菜单项的可访问名称。
- 不修改后端、设置持久化、OpenSpec 规格和终端相关代码。
- 用户未要求提交代码，执行过程中不运行 `git commit`。

## Review Focus

- “任务操作”下拉菜单中的代理聊天项可能漏加图标：Task 1 的测试断言下拉菜单项包含 `svg`。
- 右键菜单可能漏加图标：Task 1 的测试断言右键菜单项包含 `svg`。
- 图标可能改变菜单项的可访问名称，导致现有 `getByRole('menuitem', {name: 'codex'})` 定位失效：Task 1 在加图标后继续用该方式定位并点击。
- 自建代理聊天项（带 `command`）与自动项走同一个 `kind` 分支，风险相同，由同一测试分支覆盖。

---

### Task 1: 为代理聊天菜单项渲染 Bot 图标

**Files:**
- Modify: `frontend/src/components/TaskTree.tsx:807-811`（菜单项图标渲染分支）
- Test: `frontend/src/components/TaskTree.test.tsx:1349-1395`（现有用例“显示代理聊天会话并支持选择和关闭”）

**Interfaces:**
- Consumes: `TaskMenuItem` 的 `kind: 'agent-chat'` 字段（`frontend/src/types.ts`），以及已导入的 `Bot`（`lucide-react`）。
- Produces: 无新增导出；仅改变菜单项的渲染结果。

- [x] **Step 1: 在现有用例中补失败断言**

在 `frontend/src/components/TaskTree.test.tsx` 的“显示代理聊天会话并支持选择和关闭”用例中，把打开菜单后的代码改为：

```tsx
await user.click(screen.getByRole('button', {name: '任务操作'}))
const agentChatMenuItem = screen.getByRole('menuitem', {name: 'codex'})
expect(agentChatMenuItem.querySelector('svg')).toBeInTheDocument()
await user.click(agentChatMenuItem)
expect(onStartAgentChat).toHaveBeenCalledWith('task-1', 'codex', undefined)

fireEvent.contextMenu(screen.getByText('整理发布说明'))
const contextMenuItem = screen.getByRole('menuitem', {name: 'codex'})
expect(contextMenuItem.querySelector('svg')).toBeInTheDocument()
```

- [x] **Step 2: 运行测试确认失败**

Run: `cd frontend && npx vitest run src/components/TaskTree.test.tsx -t "显示代理聊天会话并支持选择和关闭"`

Expected: FAIL，断言报错 `expected null to be in the document`（`querySelector('svg')` 返回 `null`）。

- [x] **Step 3: 在菜单渲染中补 `agent-chat` 图标分支**

在 `frontend/src/components/TaskTree.tsx` 的菜单项渲染中，现有 `command` 分支之后新增：

```tsx
{item.kind === 'agent-chat' && <Bot className="h-4 w-4"/>}
```

- [x] **Step 4: 运行测试确认通过**

Run: `cd frontend && npx vitest run src/components/TaskTree.test.tsx -t "显示代理聊天会话并支持选择和关闭"`

Expected: PASS。

- [x] **Step 5: 运行前端回归与类型检查**

Run: `cd frontend && npm test && npm run build`

Expected: 全部测试通过，`tsc` 和 `vite build` 无错误。
