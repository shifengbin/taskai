import {useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties} from 'react'
import {createPortal} from 'react-dom'
import {
	Archive,
	ArchiveRestore,
	Bot,
	ChevronDown,
	ChevronRight,
	ExternalLink,
	FolderOpen,
	GripVertical,
	MoreVertical,
	Pencil,
	Play,
	RotateCcw,
	CircleStop,
	Terminal,
	X,
} from 'lucide-react'

import {defaultTaskColor, defaultTaskMenuItems, realtimeStatusLabel, terminalRealtimeStatus, type AgentKind, type RealtimeStatus, type TaskMenuItem, type TaskRecord, type TaskStatus, type TerminalRecord} from '../types'
import type {AgentSessionRecord, AgentSessionStatus} from '../agent-chat'
import {agentKindLabel} from '../agent-chat'
import {agentColorToken} from '../agent-capabilities'
import type {SessionCatalogEntry} from '../remote-types'
import {canDeleteTaskRecord} from '../state'
import {AgentCompactAvatar, type AgentCompactAvatarMood} from './AgentCompactAvatar'
import {TerminalName} from './TerminalName'
import {Checkbox, IconButton, Tabs, TabsList, TabsTrigger, cn} from './ui'

interface TaskMenuState {
  taskID: string
  anchorEl?: HTMLElement
  position?: {
    top: number
    left: number
  }
}

interface TaskMenuPlacement {
  top: number
  left: number
  maxHeight: number
  maxWidth: number
}

type TaskDropPosition = 'before' | 'after'

interface TaskDropTarget {
  taskID: string
  position: TaskDropPosition
}

interface TaskPointerDrag {
  taskID: string
  pointerID: number
  startX: number
  startY: number
  active: boolean
  dropTarget?: TaskDropTarget
}

interface TaskDragPreviewPosition {
  x: number
  y: number
}

export interface TaskStartFeedback {
  taskID: string
  sequence: number
}

interface TaskTreeProps {
  tasks: TaskRecord[]
  terminals: TerminalRecord[]
  agentSessions?: AgentSessionRecord[]
  foreignSessions?: SessionCatalogEntry[]
  menuItems?: TaskMenuItem[]
	activeStatus: TaskStatus
	taskDeletionSelectionMode?: boolean
	selectedTaskIDs?: string[]
	expandedTasks?: Record<string, boolean>
  selectedTaskID?: string
  selectedTerminalId?: string
  selectedAgentSessionId?: string
  startedTaskFeedback?: TaskStartFeedback
	onChangeStatus(status: TaskStatus): void
	onToggleTaskDeletion?(taskID: string): void
  onToggleTaskExpanded?(taskID: string): void
  onSelectTask(task: TaskRecord): void
  onSelectTerminal(terminal: TerminalRecord): void
  onSelectAgentSession?(session: AgentSessionRecord): void
  onSelectForeignSession?(entry: SessionCatalogEntry): void
  onCreateTerminal(taskID: string): void
  onEditTask(taskID: string): void
  onOpenTaskFolder(taskID: string): void
  onRunMenuCommand?(taskID: string, itemID: string): void
  onStartAgentChat?(taskID: string, agent: AgentKind, command?: string): void
  onStartTask(taskID: string): void
  onFinishTask(taskID: string): void
  onRetryLifecycle?(taskID: string): void
  onSetTaskShelved?(taskID: string, shelved: boolean): void
  onCloseTerminal?(terminal: TerminalRecord): void
  onCloseAgentSession?(session: AgentSessionRecord): void
  onAgentSessionAliasChange?(session: AgentSessionRecord, alias: string | undefined): void
  onAliasChange?(terminal: TerminalRecord, alias: string | undefined): void
  onReorderTasks?(taskID: string, targetTaskID: string, position: TaskDropPosition): void
}

export function TaskTree({
  tasks,
  terminals,
	agentSessions = [],
	foreignSessions = [],
	menuItems = defaultTaskMenuItems,
	activeStatus,
	taskDeletionSelectionMode = false,
	selectedTaskIDs = [],
  expandedTasks,
  selectedTaskID,
  selectedTerminalId,
  selectedAgentSessionId,
  startedTaskFeedback,
	onChangeStatus,
	onToggleTaskDeletion,
	onToggleTaskExpanded,
  onSelectTask,
  onSelectTerminal,
  onSelectAgentSession,
  onSelectForeignSession,
  onCreateTerminal,
  onEditTask,
  onOpenTaskFolder,
  onRunMenuCommand,
  onStartAgentChat,
  onStartTask,
  onFinishTask,
  onRetryLifecycle,
  onSetTaskShelved,
  onCloseTerminal,
  onCloseAgentSession,
  onAgentSessionAliasChange,
  onAliasChange,
  onReorderTasks,
}: TaskTreeProps) {
  const [localExpandedTasks, setLocalExpandedTasks] = useState<Record<string, boolean>>({})
  const [shelvedExpanded, setShelvedExpanded] = useState(false)
  const [taskMenu, setTaskMenu] = useState<TaskMenuState | null>(null)
  const [taskMenuPlacement, setTaskMenuPlacement] = useState<TaskMenuPlacement | null>(null)
  const [editingAgentSessionID, setEditingAgentSessionID] = useState<string>()
  const [agentSessionAliasDraft, setAgentSessionAliasDraft] = useState('')
  const agentSessionEditCancelled = useRef(false)
  const [draggedTaskID, setDraggedTaskID] = useState<string>()
  const [dragPreviewPosition, setDragPreviewPosition] = useState<TaskDragPreviewPosition>()
  const [dropTarget, setDropTarget] = useState<TaskDropTarget>()
  const [descTooltip, setDescTooltip] = useState<{top: number; left: number; text: string} | null>(null)
  const pointerDragRef = useRef<TaskPointerDrag>()
  const suppressTaskClickRef = useRef(false)
  const taskListRef = useRef<HTMLUListElement | null>(null)
  const taskMenuRef = useRef<HTMLDivElement | null>(null)
  const reducedMotion = useReducedMotion()
  const terminalsByTask = useMemo(() => {
    return terminals.reduce<Record<string, TerminalRecord[]>>((byTask, terminal) => {
      byTask[terminal.taskId] = [...(byTask[terminal.taskId] ?? []), terminal]
      return byTask
    }, {})
  }, [terminals])
  const agentSessionsByTask = useMemo(() => {
    return agentSessions.reduce<Record<string, AgentSessionRecord[]>>((byTask, session) => {
      byTask[session.taskId] = [...(byTask[session.taskId] ?? []), session]
      return byTask
    }, {})
  }, [agentSessions])
  const foreignSessionsByTask = useMemo(() => {
    return foreignSessions.reduce<Record<string, SessionCatalogEntry[]>>((byTask, entry) => {
      byTask[entry.taskId] = [...(byTask[entry.taskId] ?? []), entry]
      return byTask
    }, {})
  }, [foreignSessions])
  const visibleTasks = useMemo(() => {
    const matching = tasks.filter((task) => task.status === activeStatus)
    if (activeStatus !== 'running') {
      return matching
    }
    return [...matching.filter((task) => !task.shelved), ...matching.filter((task) => task.shelved)]
  }, [activeStatus, tasks])
  const shelvedTasks = useMemo(() => activeStatus === 'running' ? visibleTasks.filter((task) => task.shelved) : [], [activeStatus, visibleTasks])
  const firstShelvedTaskID = shelvedTasks[0]?.id
  const taskCounts = useMemo(() => tasks.reduce<Record<TaskStatus, number>>((counts, task) => {
    counts[task.status] += 1
    return counts
  }, {pending: 0, running: 0, completed: 0}), [tasks])
  const taskMenuTask = taskMenu ? tasks.find((task) => task.id === taskMenu.taskID) : undefined
  const draggedTask = draggedTaskID ? tasks.find((task) => task.id === draggedTaskID) : undefined
	const expanded = expandedTasks ?? localExpandedTasks
	const selectingTasksForDeletion = (activeStatus === 'pending' || activeStatus === 'completed') && taskDeletionSelectionMode

  useLayoutEffect(() => {
    if (activeStatus !== 'running' || !startedTaskFeedback) {
      return
    }
    const taskList = taskListRef.current
    const taskItem = Array.from(taskList?.querySelectorAll<HTMLElement>('[data-task-id]') ?? [])
      .find((item) => item.dataset.taskId === startedTaskFeedback.taskID)
    if (!taskList || !taskItem) {
      return
    }
    const listBounds = taskList.getBoundingClientRect()
    const taskBounds = taskItem.getBoundingClientRect()
    const offset = taskBounds.top < listBounds.top
      ? taskBounds.top - listBounds.top
      : taskBounds.bottom > listBounds.bottom
        ? taskBounds.bottom - listBounds.bottom
        : 0
    if (offset !== 0) {
      taskList.scrollTop = Math.max(0, taskList.scrollTop + offset)
    }
  }, [activeStatus, startedTaskFeedback?.sequence])

  // 任务操作菜单：点击外部或按下 Escape 时关闭。
  useEffect(() => {
    if (!taskMenu) {
      return
    }
    const handlePointerDown = (event: PointerEvent) => {
      if (taskMenuRef.current && event.target instanceof Node && taskMenuRef.current.contains(event.target)) {
        return
      }
      setTaskMenu(null)
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setTaskMenu(null)
      }
    }
    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [taskMenu])

  const toggleExpanded = (taskID: string) => {
    if (onToggleTaskExpanded) {
      onToggleTaskExpanded(taskID)
      return
    }
    setLocalExpandedTasks((current) => ({...current, [taskID]: !(current[taskID] ?? true)}))
  }

  const getDropPosition = (taskItem: HTMLElement, clientY: number): TaskDropPosition => {
    const bounds = taskItem.getBoundingClientRect()
    return clientY < bounds.top + bounds.height / 2 ? 'before' : 'after'
  }

  const getPointerDropTarget = (clientX: number, clientY: number): TaskDropTarget | undefined => {
    const pointerTarget = document.elementFromPoint(clientX, clientY)
    if (!pointerTarget) {
      return undefined
    }
    const taskContainer = pointerTarget?.closest<HTMLElement>('[data-task-container]')
    const targetTaskID = taskContainer?.dataset.taskContainer
    if (!targetTaskID) {
      return undefined
    }
    if (activeStatus === 'running' && tasks.find((task) => task.id === targetTaskID)?.shelved) {
      return undefined
    }
    const taskItem = pointerTarget.closest<HTMLElement>('[data-task-id]')
    if (!taskItem || taskItem.dataset.taskId !== targetTaskID) {
      return {taskID: targetTaskID, position: 'after'}
    }
    return {taskID: targetTaskID, position: getDropPosition(taskItem, clientY)}
  }

  const setTaskDropTarget = (nextDropTarget?: TaskDropTarget) => {
    setDropTarget((current) => current?.taskID === nextDropTarget?.taskID && current?.position === nextDropTarget?.position ? current : nextDropTarget)
  }

  const clearTaskDrag = () => {
    pointerDragRef.current = undefined
    setDraggedTaskID(undefined)
    setDragPreviewPosition(undefined)
    setTaskDropTarget()
  }

	const beginTaskPointerDrag = (event: React.PointerEvent<HTMLElement>, taskID: string) => {
		if (selectingTasksForDeletion) {
			return
		}
		const current = tasks.find((task) => task.id === taskID)
		if (current?.lifecycleExecution || (activeStatus === 'running' && current?.shelved)) {
			return
		}
    suppressTaskClickRef.current = false
    if (event.button > 0 || (event.target as HTMLElement).closest('button')) {
      return
    }
    setDragPreviewPosition(undefined)
    pointerDragRef.current = {taskID, pointerID: event.pointerId, startX: event.clientX, startY: event.clientY, active: false}
    event.currentTarget.setPointerCapture?.(event.pointerId)
  }

  const moveTaskPointerDrag = (event: React.PointerEvent<HTMLElement>) => {
    const pointerDrag = pointerDragRef.current
    if (!pointerDrag || pointerDrag.pointerID !== event.pointerId) {
      return
    }
    if (!pointerDrag.active) {
      const distance = Math.hypot(event.clientX - pointerDrag.startX, event.clientY - pointerDrag.startY)
      if (distance < 6) {
        return
      }
      pointerDrag.active = true
      setDraggedTaskID(pointerDrag.taskID)
    }
    event.preventDefault()
    setDragPreviewPosition({x: event.clientX, y: event.clientY})
    const nextDropTarget = getPointerDropTarget(event.clientX, event.clientY)
    pointerDrag.dropTarget = nextDropTarget?.taskID === pointerDrag.taskID ? undefined : nextDropTarget
    setTaskDropTarget(pointerDrag.dropTarget)
  }

  const completeTaskPointerDrag = (event: React.PointerEvent<HTMLElement>) => {
    const pointerDrag = pointerDragRef.current
    if (!pointerDrag || pointerDrag.pointerID !== event.pointerId) {
      return
    }
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    pointerDragRef.current = undefined
    if (pointerDrag.active) {
      suppressTaskClickRef.current = true
      if (pointerDrag.dropTarget) {
        onReorderTasks?.(pointerDrag.taskID, pointerDrag.dropTarget.taskID, pointerDrag.dropTarget.position)
      }
    }
    setDraggedTaskID(undefined)
    setDragPreviewPosition(undefined)
    setTaskDropTarget()
  }

  const cancelTaskPointerDrag = (event: React.PointerEvent<HTMLElement>) => {
    const pointerDrag = pointerDragRef.current
    if (!pointerDrag || pointerDrag.pointerID !== event.pointerId) {
      return
    }
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    clearTaskDrag()
  }

	const requestContextMenu = (event: React.MouseEvent, task: TaskRecord) => {
		event.preventDefault()
		if (selectingTasksForDeletion) {
			return
		}
		if (task.lifecycleExecution) {
			return
		}
		setTaskMenuPlacement(null)
		setTaskMenu({taskID: task.id, position: {top: event.clientY - 6, left: event.clientX + 2}})
  }

  const commitAgentSessionAlias = (session: AgentSessionRecord) => {
    if (agentSessionEditCancelled.current) {
      agentSessionEditCancelled.current = false
      setEditingAgentSessionID(undefined)
      return
    }
    const alias = agentSessionAliasDraft.trim()
    onAgentSessionAliasChange?.(session, alias || undefined)
    setEditingAgentSessionID(undefined)
  }

  const runTaskMenuItem = (item: TaskMenuItem) => {    if (!taskMenu) {
      return
    }
    if (item.kind === 'edit-task') {
      onEditTask(taskMenu.taskID)
    } else if (item.kind === 'create-terminal') {
      onCreateTerminal(taskMenu.taskID)
    } else if (item.kind === 'open-folder') {
      onOpenTaskFolder(taskMenu.taskID)
    } else if (item.kind === 'toggle-shelved' && taskMenuTask) {
      onSetTaskShelved?.(taskMenuTask.id, !taskMenuTask.shelved)
    } else if (item.kind === 'command') {
      onRunMenuCommand?.(taskMenu.taskID, item.id)
    } else if (item.kind === 'agent-chat' && item.agent) {
      onStartAgentChat?.(taskMenu.taskID, item.agent, item.command)
    }
    setTaskMenu(null)
  }

  const activeMenuItems = taskMenuTask && !taskMenuTask.lifecycleExecution ? menuItems.filter((item) => taskMenuTask.status === 'running' || item.kind === 'edit-task') : []

  useLayoutEffect(() => {
    if (!taskMenu || !taskMenuRef.current) {
      return
    }
    const updatePlacement = () => {
      const menu = taskMenuRef.current
      if (!menu) {
        return
      }
      const origin = taskMenu.anchorEl
        ? (() => {
            const bounds = taskMenu.anchorEl?.getBoundingClientRect()
            return bounds ? {top: bounds.top, bottom: bounds.bottom, left: bounds.left} : undefined
          })()
        : taskMenu.position && {top: taskMenu.position.top, bottom: taskMenu.position.top + 6, left: taskMenu.position.left}
      if (!origin) {
        return
      }
      const bounds = menu.getBoundingClientRect()
      setTaskMenuPlacement(calculateTaskMenuPlacement(origin, bounds, window.innerWidth, window.innerHeight))
    }
    updatePlacement()
    window.addEventListener('resize', updatePlacement)
    window.addEventListener('scroll', updatePlacement, true)
    return () => {
      window.removeEventListener('resize', updatePlacement)
      window.removeEventListener('scroll', updatePlacement, true)
    }
  }, [taskMenu, activeMenuItems.length])

  const taskMenuStyle = useMemo<CSSProperties>(() => {
    if (!taskMenu) {
      return {display: 'none'}
    }
    if (!taskMenuPlacement) {
      return {position: 'fixed', top: 0, left: 0, visibility: 'hidden'}
    }
    return {
      position: 'fixed',
      top: taskMenuPlacement.top,
      left: taskMenuPlacement.left,
      maxHeight: taskMenuPlacement.maxHeight,
      maxWidth: taskMenuPlacement.maxWidth,
      overflowY: 'auto',
    }
  }, [taskMenu, taskMenuPlacement])

  return (
    <nav aria-label="任务和终端" className="grid h-full min-h-0" style={{gridTemplateRows: 'auto minmax(0, 1fr)'}}>
      <Tabs value={activeStatus} onValueChange={(value) => onChangeStatus(value as TaskStatus)}>
        <TabsList aria-label="任务状态筛选">
          <TabsTrigger value="pending">{`未执行 (${taskCounts.pending})`}</TabsTrigger>
          <TabsTrigger value="running">{`执行中 (${taskCounts.running})`}</TabsTrigger>
          <TabsTrigger value="completed">{`已完成 (${taskCounts.completed})`}</TabsTrigger>
        </TabsList>
      </Tabs>
      <ul
        ref={taskListRef}
        data-testid="task-tree-list"
        className="snap-no-scrollbar m-0 list-none p-0 pt-3"
        style={{minHeight: 0, overflowX: 'hidden', overflowY: 'auto', scrollbarWidth: 'none'}}
      >
			{visibleTasks.map((task) => {
          const childTerminals = terminalsByTask[task.id] ?? []
          const childAgentSessions = agentSessionsByTask[task.id] ?? []
          const childForeignSessions = foreignSessionsByTask[task.id] ?? []
          const collapsedStatus = taskDisplayStatus(task.realtimeStatus, childTerminals, childAgentSessions)
          const isExpanded = expanded[task.id] ?? true
				const isSelectedTask = task.id === selectedTaskID
          const taskColor = task.color || defaultTaskColor
          const dropPosition = dropTarget?.taskID === task.id ? dropTarget.position : undefined
				const execution = task.lifecycleExecution
					const locked = Boolean(execution)
					const canSelectTaskForDeletion = selectingTasksForDeletion && canDeleteTaskRecord(task) && Boolean(onToggleTaskDeletion)
					const isTaskSelectedForDeletion = canSelectTaskForDeletion && selectedTaskIDs.includes(task.id)
					const isTaskRowSelected = selectingTasksForDeletion ? isTaskSelectedForDeletion : isSelectedTask
				const executionLabel = execution ? `${lifecycleHookLabel(execution.hook)} · ${execution.currentCommandName || '命令'} ${execution.currentIndex}/${execution.commandCount}` : ''
				const isShelvedTask = activeStatus === 'running' && Boolean(task.shelved)
				const isFirstShelvedTask = task.id === firstShelvedTaskID
          const startFeedbackMode = task.status === 'running' && startedTaskFeedback?.taskID === task.id
            ? reducedMotion ? 'static' : 'flash'
            : undefined
          return (
            <li key={task.id}>
              {isFirstShelvedTask && (
                <button
                  type="button"
                  aria-label={shelvedExpanded ? '收起已搁置任务' : '展开已搁置任务'}
                  onClick={() => setShelvedExpanded((current) => !current)}
                  className="taskai-shelved-toggle flex w-full items-center gap-2 border-t-2 border-snap-outline/25 px-2 py-2 text-left text-sm font-semibold text-snap-ink"
                >
                  {shelvedExpanded ? <ChevronDown className="h-4 w-4"/> : <ChevronRight className="h-4 w-4"/>}
                  <span>{`已搁置 (${shelvedTasks.length})`}</span>
                </button>
              )}
              {(!isShelvedTask || shelvedExpanded) && (
                <div
                  className="taskai-task-group"
                  data-task-container={task.id}
                  style={{['--task-color' as string]: taskColor}}
                >
              {dropPosition === 'before' && <TaskDropIndicator taskTitle={task.title} position={dropPosition}/>}
              <div
                className={cn(
                  'taskai-task-row taskai-contextual-container relative flex h-[60px] items-center gap-1.5 py-2 pl-3 pr-1.5',
                  'cursor-default touch-none select-none',
                  isTaskRowSelected && 'taskai-task-row--selected',
                )}
                data-task-id={task.id}
						data-task-selected={isTaskRowSelected || undefined}
						data-task-start-feedback={startFeedbackMode}
						data-task-actions-active={taskMenu?.taskID === task.id || undefined}
                data-status={task.status === 'running' && !isExpanded ? collapsedStatus.status : undefined}
                onContextMenu={(event) => requestContextMenu(event, task)}
                onMouseEnter={(event) => {
                  const bounds = event.currentTarget.getBoundingClientRect()
                  setDescTooltip({top: bounds.top, left: bounds.right + 8, text: task.description || '暂无描述'})
                }}
                onMouseLeave={() => setDescTooltip(null)}
						onClick={(event) => {
                  if (suppressTaskClickRef.current) {
                    suppressTaskClickRef.current = false
                    event.preventDefault()
                    return
                  }
							if (selectingTasksForDeletion) {
								if (canSelectTaskForDeletion) {
									onToggleTaskDeletion?.(task.id)
								}
								return
							}
							onSelectTask(task)
                  }}
                  onDoubleClick={(event) => {
					if (selectingTasksForDeletion) {
                      return
                    }
                    if ((event.target as HTMLElement).closest('button')) {
                      return
                    }
                    toggleExpanded(task.id)
                  }}
                  onPointerDown={(event) => beginTaskPointerDrag(event, task.id)}
                  onPointerMove={moveTaskPointerDrag}
                  onPointerUp={completeTaskPointerDrag}
                  onPointerCancel={cancelTaskPointerDrag}
                  style={{
                    opacity: draggedTaskID === task.id ? 0.5 : 1,
                    outline: draggedTaskID === task.id ? '2px solid var(--snap-cobalt)' : '2px solid transparent',
                    outlineOffset: -2,
					cursor: selectingTasksForDeletion ? (canSelectTaskForDeletion ? 'pointer' : 'not-allowed') : locked ? 'not-allowed' : 'grab',
                  } as CSSProperties}
                >
						{selectingTasksForDeletion && (
							<Checkbox
								checked={isTaskSelectedForDeletion}
								disabled={!canSelectTaskForDeletion}
								aria-label={`选择任务 ${task.title}`}
								className="mr-1"
								onClick={(event) => event.stopPropagation()}
								onCheckedChange={() => onToggleTaskDeletion?.(task.id)}
							/>
						)}
						{task.status === 'running' && (
						  <div className="taskai-contextual-actions flex shrink-0 items-center" data-testid={`task-row-leading-actions-${task.id}`}>
						    <IconButton
						      aria-label={isExpanded ? '收起终端' : '展开终端'}
						      title={isExpanded ? '收起终端' : '展开终端'}
						      className="h-7 w-7"
						      onClick={(event) => {
						        event.stopPropagation()
						        toggleExpanded(task.id)
						      }}
						    >
						      {isExpanded ? <ChevronDown className="h-4 w-4"/> : <ChevronRight className="h-4 w-4"/>}
						    </IconButton>
						  </div>
						)}
                <div className="flex min-w-0 flex-1 flex-col justify-center">
                  <span className="truncate font-display text-[13.5px] font-extrabold text-snap-ink">{task.title}</span>
                  <span className="mt-px truncate font-sans text-[11.5px] font-medium text-snap-muted">{task.description || '暂无描述'}</span>
                </div>
						{execution && (
							<span
                  title={execution.error || '命令链正在执行'}
                  className={cn(
                    'taskai-lifecycle-chip ml-1 inline-flex max-w-[180px] shrink-0 items-center rounded-snap-sm border-2 px-2 py-0.5 text-xs font-bold',
                    execution.state === 'failed' ? 'taskai-lifecycle-chip--error' : 'taskai-lifecycle-chip--warning',
                  )}
                >
                  <span className="truncate">{executionLabel}</span>
                </span>
						)}
                {task.status === 'running' && !isExpanded && (
                  <span
                    role="status"
                    aria-label={`任务状态：${collapsedStatus.label}`}
                    data-status={collapsedStatus.status}
                    className="sr-only"
                  >
                    {collapsedStatus.label}
                  </span>
                )}
						{!selectingTasksForDeletion && (
						  <div className="taskai-contextual-actions flex shrink-0 items-center gap-1.5" data-testid={`task-row-trailing-actions-${task.id}`}>
						    {task.status === 'pending' && (
						      <IconButton
						        aria-label="执行"
						        title="执行"
						        disabled={locked}
						        className="h-7 w-7"
						        onClick={(event) => {
						          event.stopPropagation()
						          onStartTask(task.id)
						        }}
						      >
						        <Play className="h-4 w-4"/>
						      </IconButton>
						    )}
						    {task.status === 'running' && (
						      <IconButton
						        aria-label="结束"
						        title="结束"
						        disabled={locked}
						        className="h-7 w-7"
						        onClick={(event) => {
						          event.stopPropagation()
						          onFinishTask(task.id)
						        }}
						      >
						        <CircleStop className="h-4 w-4"/>
						      </IconButton>
						    )}
						    {execution?.state === 'failed' && onRetryLifecycle && (
						      <IconButton
						        aria-label="重试命令链"
						        title="从命令链首条命令重新执行"
						        className="h-7 w-7 text-snap-error"
						        onClick={(event) => {
						          event.stopPropagation()
						          onRetryLifecycle(task.id)
						        }}
						      >
						        <RotateCcw className="h-4 w-4"/>
						      </IconButton>
						    )}
							    {!selectingTasksForDeletion && (
						      <IconButton
						        aria-label="任务操作"
						        title="任务操作"
						        disabled={locked}
						        className="h-7 w-7"
							        onClick={(event) => {
							          event.stopPropagation()
							          setTaskMenuPlacement(null)
							          setTaskMenu({taskID: task.id, anchorEl: event.currentTarget})
							        }}
						      >
						        <MoreVertical className="h-4 w-4"/>
						      </IconButton>
						    )}
						  </div>
						)}
              </div>
              {isExpanded && (childTerminals.length > 0 || childAgentSessions.length > 0 || childForeignSessions.length > 0 || task.status === 'running') && (
                <ul className="taskai-task-children snap-no-scrollbar m-0 flex list-none flex-col p-0">
                  {childTerminals.map((terminal) => {
                    const terminalStatus = terminalRealtimeStatus(terminal)
                    return (
                    <li key={terminal.id}>
                      <div
                        role="button"
                        tabIndex={0}
                        aria-pressed={terminal.id === selectedTerminalId}
                        data-status={terminalStatus}
                        onClick={() => onSelectTerminal(terminal)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault()
                            onSelectTerminal(terminal)
                          }
                        }}
						className={cn(
						  'taskai-terminal-row taskai-contextual-container flex min-h-[46px] cursor-default items-center gap-2.5 px-2.5 text-sm text-snap-ink',
                        )}
                      >
                        <span className="taskai-terminal-icon flex h-11 w-11 shrink-0 items-center justify-center" aria-hidden="true">
                          <Terminal className={cn('h-5 w-5', terminal.state === 'active' ? 'text-snap-cobalt' : 'text-snap-muted')}/>
                        </span>
                        <div style={{flex: 1, minWidth: 0}}>
                          <TerminalName
                            terminal={terminal}
                            onAliasChange={(alias) => onAliasChange?.(terminal, alias)}
                            testId={`task-tree-terminal-title-${terminal.id}`}
                            className="block"
                            tooltipPlacement={{side: 'right', align: 'start', sideOffset: 8, avoidCollisions: false}}
                          />
                        </div>
                        <span
                          role="status"
                          aria-label={`终端状态：${realtimeStatusLabel[terminalStatus]}`}
                          data-status={terminalStatus}
                          className="sr-only"
                        >
                          {realtimeStatusLabel[terminalStatus]}
                        </span>
						{onCloseTerminal && (
						  <div className="taskai-contextual-actions flex shrink-0 items-center" data-testid={`task-terminal-actions-${terminal.id}`}>
						    <IconButton
						      aria-label="关闭终端"
						      title="关闭终端"
						      className="h-7 w-7"
						      onClick={(event) => {
						        event.stopPropagation()
						        onCloseTerminal(terminal)
						      }}
						    >
						      <X className="h-4 w-4"/>
						    </IconButton>
						  </div>
						)}
                      </div>
                    </li>
                    )
                  })}
                  {childAgentSessions.map((session) => {
                    const sessionTitle = session.alias?.trim() || session.title?.trim() || '新会话'
                    const sessionAvatarMood = agentSessionAvatarMood(session)
                    const sessionDisplayStatus = agentSessionDisplayStatus(session.status)
                    const sessionStatusLabel = agentSessionStatusLabel(session.status)
                    return (
                    <li key={session.id}>
                      <div
                        role="button"
                        tabIndex={0}
                        aria-pressed={session.id === selectedAgentSessionId}
                        data-status={sessionDisplayStatus}
                        onClick={() => onSelectAgentSession?.(session)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault()
                            onSelectAgentSession?.(session)
                          }
                        }}
                        className={cn(
                          'taskai-agent-session-row taskai-contextual-container flex min-h-[60px] cursor-default items-center gap-2.5 px-2.5 py-2 text-sm text-snap-ink',
                        )}
                      >
                        <AgentCompactAvatar
                          seed={`${session.agent}:${session.id}`}
                          mood={sessionAvatarMood}
                          size={44}
                          className="taskai-agent-session-avatar shrink-0"
                        />
                        <div style={{flex: 1, minWidth: 0}}>
                          <div className="flex min-w-0 items-center gap-1">
                          {editingAgentSessionID === session.id ? (
                            <input
                              autoFocus
                              aria-label="代理会话名称"
                              className="min-w-0 flex-1 rounded border border-snap-outline bg-snap-surface px-1 text-sm text-snap-ink"
                              value={agentSessionAliasDraft}
                              onChange={(event) => setAgentSessionAliasDraft(event.target.value)}
                              onClick={(event) => event.stopPropagation()}
                              onKeyDown={(event) => {
                                event.stopPropagation()
                                if (event.key === 'Enter') {
                                  event.preventDefault()
                                  event.currentTarget.blur()
                                }
                                if (event.key === 'Escape') {
                                  event.preventDefault()
                                  agentSessionEditCancelled.current = true
                                  setEditingAgentSessionID(undefined)
                                }
                              }}
                              onBlur={() => commitAgentSessionAlias(session)}
                            />
                          ) : (
                            <span
                              className="min-w-0 flex-1 truncate text-sm font-bold leading-5 text-snap-ink"
                              title="双击修改会话名称"
                              onDoubleClick={(event) => {
                                event.stopPropagation()
                                agentSessionEditCancelled.current = false
                                setEditingAgentSessionID(session.id)
                                setAgentSessionAliasDraft(sessionTitle)
                              }}
                            >
                              {sessionTitle}
                            </span>
                          )}
                          <span className={cn('shrink-0 rounded px-1 text-xs font-bold leading-4', agentColorToken(session.agent, 'cobalt') === 'violet' ? 'bg-snap-violet/10 text-snap-violet' : 'bg-snap-cobalt/10 text-snap-cobalt')}>{agentSessionLabel(session.agent)}</span>
                          </div>
                          <span className="taskai-agent-session-status block truncate text-xs leading-4 text-snap-muted">{sessionStatusLabel}</span>
                        </div>
                        <span
                          role="status"
                          aria-label={`代理会话状态：${sessionStatusLabel}`}
                          data-status={sessionDisplayStatus}
                          className="sr-only"
                        >
                          {sessionStatusLabel}
                        </span>
                        {onCloseAgentSession && (
                          <div className="taskai-contextual-actions flex shrink-0 items-center" data-testid={`task-agent-actions-${session.id}`}>
                            <IconButton
                              aria-label="关闭代理会话"
                              title="关闭代理会话"
                              className="h-7 w-7"
                              onClick={(event) => {
                                event.stopPropagation()
                                onCloseAgentSession(session)
                              }}
                            >
                              <X className="h-4 w-4"/>
                            </IconButton>
                          </div>
                        )}
                      </div>
                    </li>
                    )
                  })}
                  {childForeignSessions.map((entry) => {
                    const statusLabel = foreignSessionStatusLabel(entry)
                    const name = entry.name?.trim() || entry.sessionId
                    return (
                      <li key={`foreign-${entry.kind}-${entry.sessionId}`}>
                        <div
                          role="button"
                          tabIndex={0}
                          data-testid={`task-foreign-session-${entry.sessionId}`}
                          data-status={entry.state}
                          aria-label={`${entry.kind === 'terminal' ? '终端' : '代理会话'} ${name}，归属 ${entry.ownerLabel}，${statusLabel}，点击转移所有权`}
                          onClick={() => onSelectForeignSession?.(entry)}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter' || event.key === ' ') {
                              event.preventDefault()
                              onSelectForeignSession?.(entry)
                            }
                          }}
                          className="taskai-foreign-session-row taskai-contextual-container flex min-h-[52px] cursor-default items-center gap-2.5 px-2.5 py-2 text-sm text-snap-ink"
                        >
                          <span className="taskai-terminal-icon flex h-10 w-10 shrink-0 items-center justify-center" aria-hidden="true">
                            {entry.kind === 'terminal' ? <Terminal className="h-5 w-5 text-snap-muted"/> : <Bot className="h-5 w-5 text-snap-muted"/>}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex min-w-0 items-center gap-1.5">
                              <span className="min-w-0 flex-1 truncate text-sm font-bold leading-5 text-snap-ink">{name}</span>
                              <span className="shrink-0 rounded bg-snap-muted/15 px-1.5 text-xs font-bold leading-5 text-snap-muted">归属 {entry.ownerLabel}</span>
                            </div>
                            <span className="block truncate text-xs leading-4 text-snap-muted">{statusLabel} · 点击转移所有权</span>
                          </div>
                        </div>
                      </li>
                    )
                  })}
                  {task.status === 'running' && childTerminals.length === 0 && childAgentSessions.length === 0 && childForeignSessions.length === 0 && (
                    <li className="flex items-center gap-2 px-3 py-2 text-xs text-snap-muted">
                      <Terminal className="h-4 w-4"/>
                      <span>右键任务后可新增终端或代理聊天</span>
                    </li>
                  )}
                </ul>
              )}
              {dropPosition === 'after' && <TaskDropIndicator taskTitle={task.title} position={dropPosition}/>}
            </div>
              )}
            </li>
          )
        })}
      </ul>
      {draggedTask && dragPreviewPosition && <TaskDragPreview task={draggedTask} position={dragPreviewPosition}/>}
      {descTooltip && createPortal(
        <div
          role="tooltip"
          className="pointer-events-none fixed z-50 max-w-[480px] break-words whitespace-pre-wrap rounded-snap-sm border border-snap-outline bg-snap-overlay px-2 py-1 text-xs font-bold text-snap-ink shadow-snap"
          style={{top: descTooltip.top, left: descTooltip.left}}
        >
          {descTooltip.text}
        </div>,
        document.body,
      )}
      {taskMenu && createPortal(
        <div
          ref={taskMenuRef}
          role="menu"
          className="z-50 min-w-[12rem] border border-snap-outline rounded-snap bg-snap-overlay py-1 text-snap-ink shadow-snap-lg"
          style={taskMenuStyle}
        >
          {activeMenuItems.map((item) => (
            <div
              key={item.id}
              role="menuitem"
              className="flex cursor-default items-center gap-2 px-3 py-1.5 text-sm font-semibold text-snap-ink transition-colors hover:bg-snap-cobalt hover:text-white"
              onClick={() => runTaskMenuItem(item)}
            >
              {item.kind === 'edit-task' && <Pencil className="h-4 w-4"/>}
              {item.kind === 'create-terminal' && <Terminal className="h-4 w-4"/>}
              {item.kind === 'open-folder' && <FolderOpen className="h-4 w-4"/>}
              {item.kind === 'toggle-shelved' && (taskMenuTask?.shelved ? <ArchiveRestore className="h-4 w-4"/> : <Archive className="h-4 w-4"/>)}
              {item.kind === 'command' && (item.showTerminal ? <Terminal className="h-4 w-4"/> : <ExternalLink className="h-4 w-4"/>)}
              {item.kind === 'agent-chat' && <Bot className="h-4 w-4"/>}
              <span>{item.kind === 'toggle-shelved' && taskMenuTask?.shelved ? item.unshelveName ?? '取消搁置' : item.name}</span>
            </div>
          ))}
        </div>,
        document.body,
      )}
    </nav>
  )
}

function calculateTaskMenuPlacement(
  origin: {top: number; bottom: number; left: number},
  menu: Pick<DOMRect, 'width' | 'height'>,
  viewportWidth: number,
  viewportHeight: number,
): TaskMenuPlacement {
  const viewportPadding = 8
  const menuOffset = 4
  const availableBelow = Math.max(0, viewportHeight - viewportPadding - origin.bottom - menuOffset)
  const availableAbove = Math.max(0, origin.top - viewportPadding - menuOffset)
  const placeBelow = menu.height <= availableBelow || (menu.height > availableAbove && availableBelow >= availableAbove)
  const maxLeft = Math.max(viewportPadding, viewportWidth - viewportPadding - menu.width)
  const maxHeight = placeBelow ? availableBelow : availableAbove
  const displayedHeight = Math.min(menu.height, maxHeight)
  return {
    top: placeBelow ? origin.bottom + menuOffset : origin.top - menuOffset - displayedHeight,
    left: Math.min(Math.max(origin.left, viewportPadding), maxLeft),
    maxHeight,
    maxWidth: Math.max(0, viewportWidth - viewportPadding * 2),
  }
}

function lifecycleHookLabel(hook: NonNullable<TaskRecord['lifecycleExecution']>['hook']): string {
	switch (hook) {
	case 'beforeStart': return '开始前'
	case 'postStart': return '开始后'
	case 'beforeEnd': return '结束前'
	case 'postEnd': return '结束后'
	case 'updateTask': return '更新后'
	}
}

function useReducedMotion(): boolean {
  const [reducedMotion, setReducedMotion] = useState(() => readReducedMotionPreference())

  useEffect(() => {
    const mediaQuery = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    if (!mediaQuery) {
      return
    }
    const update = () => setReducedMotion(mediaQuery.matches)
    mediaQuery.addEventListener('change', update)
    return () => mediaQuery.removeEventListener('change', update)
  }, [])

  return reducedMotion
}

function readReducedMotionPreference(): boolean {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
}

function TaskDropIndicator({taskTitle, position}: {taskTitle: string; position: TaskDropPosition}) {
  const positionLabel = position === 'before' ? '之前' : '之后'
  return (
    <div
      role="status"
      aria-label={`将任务插入“${taskTitle}”${positionLabel}`}
      className="relative mx-1 my-0 h-3.5"
      style={{pointerEvents: 'none', zIndex: 1}}
    >
      <span
        aria-hidden
        className="absolute left-0 right-0 top-1/2 h-1 -translate-y-1/2 rounded-full bg-snap-cobalt"
      />
      <span
        aria-hidden
        className="absolute left-[-4px] top-1/2 h-2.5 w-2.5 -translate-y-1/2 rounded-full border-2 border-snap-surface bg-snap-cobalt"
      />
    </div>
  )
}

function TaskDragPreview({task, position}: {task: TaskRecord; position: TaskDragPreviewPosition}) {
  const taskColor = task.color || defaultTaskColor
  return (
    <div
      role="status"
      aria-label={`正在调整任务“${task.title}”`}
      className="taskai-task-drag-preview pointer-events-none flex max-w-[min(300px,calc(100vw-32px))] items-center gap-2 border border-snap-outline/25 py-1 pl-1 pr-2"
      style={{
        position: 'fixed',
        zIndex: 60,
        top: `min(${position.y + 14}px, calc(100vh - 56px))`,
        left: `min(${position.x + 14}px, calc(100vw - 32px))`,
        minHeight: 40,
        borderLeft: `4px solid ${taskColor}`,
        backgroundColor: 'var(--snap-surface)',
      }}
    >
      <GripVertical className="h-4 w-4 text-snap-muted"/>
      <span className="font-display text-sm font-bold text-snap-ink" style={{overflowWrap: 'anywhere'}}>{task.title}</span>
    </div>
  )
}

function foreignSessionStatusLabel(entry: SessionCatalogEntry): string {
  switch (entry.state) {
    case 'active': return '运行中'
    case 'working': return '执行中'
    case 'waiting-approval': return '等待审批'
    case 'exited': return '已退出'
    case 'idle': return '空闲'
    default: return entry.state
  }
}

function agentSessionLabel(agent: AgentKind): string {
	return agentKindLabel(agent)
}

/** 任务列表中代理会话头像根据会话状态切换表情，与聊天窗口保持同一个 seed。 */
function agentSessionAvatarMood(session: AgentSessionRecord): AgentCompactAvatarMood {
	switch (session.status) {
		case 'working':
			return 'working'
		case 'question':
			return 'waiting'
		case 'error':
			return 'failed'
		case 'unread':
			return 'happy'
		default:
			return session.state === 'starting' ? 'thinking' : 'idle'
	}
}

function agentSessionStatusLabel(status: AgentSessionStatus): string {
	switch (status) {
		case 'working':
			return '正在执行'
		case 'unread':
			return '有未读回复'
		case 'error':
			return '异常'
		case 'question':
			return '等待回答'
		default:
			return '空闲'
	}
}

type ItemDisplayStatus = RealtimeStatus | 'waiting'

/** 代理会话子项状态映射：等待回答映射为卡片的 waiting 状态。 */
function agentSessionDisplayStatus(status: AgentSessionStatus): ItemDisplayStatus {
	switch (status) {
		case 'working':
			return 'working'
		case 'unread':
			return 'unread'
		case 'question':
			return 'waiting'
		case 'error':
			return 'error'
		default:
			return 'idle'
	}
}

function taskDisplayStatus(
	realtime: RealtimeStatus | undefined,
	terminals: TerminalRecord[],
	sessions: AgentSessionRecord[],
): {status: ItemDisplayStatus; label: string} {
	let best: {status: ItemDisplayStatus; label: string; priority: number} = {status: 'idle', label: '空闲', priority: 0}
	const consider = (status: ItemDisplayStatus, label: string, priority: number) => {
		if (priority > best.priority) {
			best = {status, label, priority}
		}
	}
	if (realtime) {
		consider(realtime, realtimeStatusLabel[realtime], realtimeStatusPriority(realtime))
	}
	for (const terminal of terminals) {
		const status = terminalRealtimeStatus(terminal)
		consider(status, realtimeStatusLabel[status], realtimeStatusPriority(status))
	}
	for (const session of sessions) {
		if (session.status === 'question') {
			consider('waiting', '等待回答', 3)
			continue
		}
		const status = agentSessionDisplayStatus(session.status)
		switch (status) {
			case 'working':
				consider(status, realtimeStatusLabel.working, realtimeStatusPriority(status))
				break
			case 'unread':
				consider(status, realtimeStatusLabel.unread, realtimeStatusPriority(status))
				break
			case 'error':
				consider(status, realtimeStatusLabel.error, realtimeStatusPriority(status))
				break
			default:
				consider('idle', realtimeStatusLabel.idle, 0)
		}
	}
	return {status: best.status, label: best.label}
}

function realtimeStatusPriority(status: RealtimeStatus): number {
	switch (status) {
		case 'error':
			return 4
		case 'unread':
			return 2
		case 'working':
			return 1
		default:
			return 0
	}
}
