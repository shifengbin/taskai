export namespace agent {
	
	export class AgentCapabilityFlags {
	    refreshUsage?: boolean;
	    rewindFiles?: boolean;
	    fork?: boolean;
	    compact?: boolean;
	    sideQuestion?: boolean;
	    goal?: boolean;
	    review?: boolean;
	    mcp?: boolean;
	    skills?: boolean;
	    messageEdit?: boolean;
	    messageDelete?: boolean;
	    backgroundTaskStop?: boolean;
	    sessionManage?: boolean;
	    modeNextTurn?: boolean;
	    clearInPlace?: boolean;
	    compactInstruction?: boolean;
	
	    static createFrom(source: any = {}) {
	        return new AgentCapabilityFlags(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.refreshUsage = source["refreshUsage"];
	        this.rewindFiles = source["rewindFiles"];
	        this.fork = source["fork"];
	        this.compact = source["compact"];
	        this.sideQuestion = source["sideQuestion"];
	        this.goal = source["goal"];
	        this.review = source["review"];
	        this.mcp = source["mcp"];
	        this.skills = source["skills"];
	        this.messageEdit = source["messageEdit"];
	        this.messageDelete = source["messageDelete"];
	        this.backgroundTaskStop = source["backgroundTaskStop"];
	        this.sessionManage = source["sessionManage"];
	        this.modeNextTurn = source["modeNextTurn"];
	        this.clearInPlace = source["clearInPlace"];
	        this.compactInstruction = source["compactInstruction"];
	    }
	}
	export class Command {
	    name: string;
	    description?: string;
	    argumentHint?: string;
	    builtin?: boolean;
	    kind: string;
	
	    static createFrom(source: any = {}) {
	        return new Command(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.description = source["description"];
	        this.argumentHint = source["argumentHint"];
	        this.builtin = source["builtin"];
	        this.kind = source["kind"];
	    }
	}
	export class AgentPermissionModeOption {
	    value: string;
	    label: string;
	    description?: string;
	    default?: boolean;
	
	    static createFrom(source: any = {}) {
	        return new AgentPermissionModeOption(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.value = source["value"];
	        this.label = source["label"];
	        this.description = source["description"];
	        this.default = source["default"];
	    }
	}
	export class AgentDescriptor {
	    id: string;
	    displayName: string;
	    color: string;
	    menuName?: string;
	    commandNames?: string[];
	    autoMenuId?: string;
	    autoMenuOrder?: number;
	    defaultArguments?: string[];
	    permissionModes: AgentPermissionModeOption[];
	    capabilities: AgentCapabilityFlags;
	    appCommands?: Command[];
	    handledCommands?: string[];
	    limitKindLabels?: Record<string, string>;
	
	    static createFrom(source: any = {}) {
	        return new AgentDescriptor(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.displayName = source["displayName"];
	        this.color = source["color"];
	        this.menuName = source["menuName"];
	        this.commandNames = source["commandNames"];
	        this.autoMenuId = source["autoMenuId"];
	        this.autoMenuOrder = source["autoMenuOrder"];
	        this.defaultArguments = source["defaultArguments"];
	        this.permissionModes = this.convertValues(source["permissionModes"], AgentPermissionModeOption);
	        this.capabilities = this.convertValues(source["capabilities"], AgentCapabilityFlags);
	        this.appCommands = this.convertValues(source["appCommands"], Command);
	        this.handledCommands = source["handledCommands"];
	        this.limitKindLabels = source["limitKindLabels"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class AgentCatalog {
	    agents: AgentDescriptor[];
	
	    static createFrom(source: any = {}) {
	        return new AgentCatalog(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.agents = this.convertValues(source["agents"], AgentDescriptor);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	
	export class ApprovalEventData {
	    requestId: string;
	    kind: string;
	    title: string;
	    description?: string;
	    toolName?: string;
	    input?: number[];
	    options: string[];
	    allowSession: boolean;
	    cwd?: string;
	    commandActions?: number[];
	    approvalKind?: string;
	    grantRoot?: string;
	    permissions?: number[];
	    blockedPath?: string;
	    decisionReason?: string;
	    agentId?: string;
	    toolUseId?: string;
	    execPolicyAmendment?: string[];
	    networkPolicyAmendments?: number[];
	    plan?: string;
	
	    static createFrom(source: any = {}) {
	        return new ApprovalEventData(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.requestId = source["requestId"];
	        this.kind = source["kind"];
	        this.title = source["title"];
	        this.description = source["description"];
	        this.toolName = source["toolName"];
	        this.input = source["input"];
	        this.options = source["options"];
	        this.allowSession = source["allowSession"];
	        this.cwd = source["cwd"];
	        this.commandActions = source["commandActions"];
	        this.approvalKind = source["approvalKind"];
	        this.grantRoot = source["grantRoot"];
	        this.permissions = source["permissions"];
	        this.blockedPath = source["blockedPath"];
	        this.decisionReason = source["decisionReason"];
	        this.agentId = source["agentId"];
	        this.toolUseId = source["toolUseId"];
	        this.execPolicyAmendment = source["execPolicyAmendment"];
	        this.networkPolicyAmendments = source["networkPolicyAmendments"];
	        this.plan = source["plan"];
	    }
	}
	export class Attachment {
	    id: string;
	    name: string;
	    path: string;
	    kind: string;
	    size: number;
	    previewDataUrl?: string;
	    copied: boolean;
	
	    static createFrom(source: any = {}) {
	        return new Attachment(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.name = source["name"];
	        this.path = source["path"];
	        this.kind = source["kind"];
	        this.size = source["size"];
	        this.previewDataUrl = source["previewDataUrl"];
	        this.copied = source["copied"];
	    }
	}
	export class AttachmentPathCheck {
	    path: string;
	    kind: string;
	    size: number;
	
	    static createFrom(source: any = {}) {
	        return new AttachmentPathCheck(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.path = source["path"];
	        this.kind = source["kind"];
	        this.size = source["size"];
	    }
	}
	
	export class CompactionEventData {
	    state: string;
	    trigger?: string;
	    preTokens?: number;
	    error?: string;
	
	    static createFrom(source: any = {}) {
	        return new CompactionEventData(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.state = source["state"];
	        this.trigger = source["trigger"];
	        this.preTokens = source["preTokens"];
	        this.error = source["error"];
	    }
	}
	export class EffortLevel {
	    value: string;
	    description?: string;
	
	    static createFrom(source: any = {}) {
	        return new EffortLevel(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.value = source["value"];
	        this.description = source["description"];
	    }
	}
	export class ElicitationOption {
	    value: string;
	    label: string;
	
	    static createFrom(source: any = {}) {
	        return new ElicitationOption(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.value = source["value"];
	        this.label = source["label"];
	    }
	}
	export class ElicitationField {
	    name: string;
	    title?: string;
	    description?: string;
	    type: string;
	    required?: boolean;
	    options?: ElicitationOption[];
	
	    static createFrom(source: any = {}) {
	        return new ElicitationField(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.title = source["title"];
	        this.description = source["description"];
	        this.type = source["type"];
	        this.required = source["required"];
	        this.options = this.convertValues(source["options"], ElicitationOption);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class ElicitationSchema {
	    fields: ElicitationField[];
	
	    static createFrom(source: any = {}) {
	        return new ElicitationSchema(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.fields = this.convertValues(source["fields"], ElicitationField);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class ElicitationEventData {
	    requestId: string;
	    serverName?: string;
	    message?: string;
	    mode: string;
	    schema?: ElicitationSchema;
	    url?: string;
	    elicitationId?: string;
	
	    static createFrom(source: any = {}) {
	        return new ElicitationEventData(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.requestId = source["requestId"];
	        this.serverName = source["serverName"];
	        this.message = source["message"];
	        this.mode = source["mode"];
	        this.schema = this.convertValues(source["schema"], ElicitationSchema);
	        this.url = source["url"];
	        this.elicitationId = source["elicitationId"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	
	
	export class ExternalSessionSummary {
	    agent: string;
	    sessionRef: string;
	    cwd: string;
	    title: string;
	    // Go type: time
	    updatedAt: any;
	
	    static createFrom(source: any = {}) {
	        return new ExternalSessionSummary(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.agent = source["agent"];
	        this.sessionRef = source["sessionRef"];
	        this.cwd = source["cwd"];
	        this.title = source["title"];
	        this.updatedAt = this.convertValues(source["updatedAt"], null);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class GoalState {
	    threadId?: string;
	    objective: string;
	    status: string;
	    tokensUsed?: number;
	    tokenBudget?: number;
	    timeUsedSeconds?: number;
	    updatedAt?: number;
	
	    static createFrom(source: any = {}) {
	        return new GoalState(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.threadId = source["threadId"];
	        this.objective = source["objective"];
	        this.status = source["status"];
	        this.tokensUsed = source["tokensUsed"];
	        this.tokenBudget = source["tokenBudget"];
	        this.timeUsedSeconds = source["timeUsedSeconds"];
	        this.updatedAt = source["updatedAt"];
	    }
	}
	export class InputPart {
	    type: string;
	    text?: string;
	    name?: string;
	    path?: string;
	    attachmentId?: string;
	    messageId?: string;
	
	    static createFrom(source: any = {}) {
	        return new InputPart(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.type = source["type"];
	        this.text = source["text"];
	        this.name = source["name"];
	        this.path = source["path"];
	        this.attachmentId = source["attachmentId"];
	        this.messageId = source["messageId"];
	    }
	}
	export class MCPServerStatus {
	    name: string;
	    status: string;
	    authStatus?: string;
	    toolCount?: number;
	    error?: string;
	    url?: string;
	
	    static createFrom(source: any = {}) {
	        return new MCPServerStatus(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.status = source["status"];
	        this.authStatus = source["authStatus"];
	        this.toolCount = source["toolCount"];
	        this.error = source["error"];
	        this.url = source["url"];
	    }
	}
	export class ModelInfo {
	    value: string;
	    displayName: string;
	    description?: string;
	    resolvedModel?: string;
	    supportsEffort?: boolean;
	    effortLevels?: EffortLevel[];
	
	    static createFrom(source: any = {}) {
	        return new ModelInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.value = source["value"];
	        this.displayName = source["displayName"];
	        this.description = source["description"];
	        this.resolvedModel = source["resolvedModel"];
	        this.supportsEffort = source["supportsEffort"];
	        this.effortLevels = this.convertValues(source["effortLevels"], EffortLevel);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class ModelUsage {
	    inputTokens?: number;
	    outputTokens?: number;
	    cachedInputTokens?: number;
	    cacheCreationInputTokens?: number;
	    costUsd?: number;
	
	    static createFrom(source: any = {}) {
	        return new ModelUsage(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.inputTokens = source["inputTokens"];
	        this.outputTokens = source["outputTokens"];
	        this.cachedInputTokens = source["cachedInputTokens"];
	        this.cacheCreationInputTokens = source["cacheCreationInputTokens"];
	        this.costUsd = source["costUsd"];
	    }
	}
	export class NoticeEventData {
	    kind: string;
	    level: string;
	    text: string;
	    details?: string;
	    key?: string;
	    taskId?: string;
	    toolUseId?: string;
	    status?: string;
	    summary?: string;
	    outputFile?: string;
	    durationMs?: number;
	
	    static createFrom(source: any = {}) {
	        return new NoticeEventData(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.kind = source["kind"];
	        this.level = source["level"];
	        this.text = source["text"];
	        this.details = source["details"];
	        this.key = source["key"];
	        this.taskId = source["taskId"];
	        this.toolUseId = source["toolUseId"];
	        this.status = source["status"];
	        this.summary = source["summary"];
	        this.outputFile = source["outputFile"];
	        this.durationMs = source["durationMs"];
	    }
	}
	export class PlanStep {
	    id: string;
	    text: string;
	    status: string;
	
	    static createFrom(source: any = {}) {
	        return new PlanStep(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.text = source["text"];
	        this.status = source["status"];
	    }
	}
	export class PlanState {
	    steps?: PlanStep[];
	    explanation?: string;
	    text?: string;
	    draft?: boolean;
	
	    static createFrom(source: any = {}) {
	        return new PlanState(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.steps = this.convertValues(source["steps"], PlanStep);
	        this.explanation = source["explanation"];
	        this.text = source["text"];
	        this.draft = source["draft"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	export class Question {
	    id: string;
	    header?: string;
	    question: string;
	    options?: string[];
	    optionDescriptions?: string[];
	    multiSelect?: boolean;
	    secret?: boolean;
	
	    static createFrom(source: any = {}) {
	        return new Question(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.header = source["header"];
	        this.question = source["question"];
	        this.options = source["options"];
	        this.optionDescriptions = source["optionDescriptions"];
	        this.multiSelect = source["multiSelect"];
	        this.secret = source["secret"];
	    }
	}
	export class QuestionAnswer {
	    questionId: string;
	    answers: string[];
	
	    static createFrom(source: any = {}) {
	        return new QuestionAnswer(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.questionId = source["questionId"];
	        this.answers = source["answers"];
	    }
	}
	export class RateLimitEntry {
	    kind?: string;
	    scope?: string;
	    name?: string;
	    usedPercent?: number;
	    windowDurationMins?: number;
	    resetsAt?: number;
	    status?: string;
	    severity?: string;
	
	    static createFrom(source: any = {}) {
	        return new RateLimitEntry(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.kind = source["kind"];
	        this.scope = source["scope"];
	        this.name = source["name"];
	        this.usedPercent = source["usedPercent"];
	        this.windowDurationMins = source["windowDurationMins"];
	        this.resetsAt = source["resetsAt"];
	        this.status = source["status"];
	        this.severity = source["severity"];
	    }
	}
	export class ReviewTarget {
	    type: string;
	    branch?: string;
	    sha?: string;
	    title?: string;
	    instructions?: string;
	
	    static createFrom(source: any = {}) {
	        return new ReviewTarget(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.type = source["type"];
	        this.branch = source["branch"];
	        this.sha = source["sha"];
	        this.title = source["title"];
	        this.instructions = source["instructions"];
	    }
	}
	export class RewindFilesResult {
	    canRewind: boolean;
	    filesChanged?: string[];
	    insertions: number;
	    deletions: number;
	    skippedLinks: number;
	
	    static createFrom(source: any = {}) {
	        return new RewindFilesResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.canRewind = source["canRewind"];
	        this.filesChanged = source["filesChanged"];
	        this.insertions = source["insertions"];
	        this.deletions = source["deletions"];
	        this.skippedLinks = source["skippedLinks"];
	    }
	}
	export class Skill {
	    name: string;
	    description?: string;
	    path?: string;
	
	    static createFrom(source: any = {}) {
	        return new Skill(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.description = source["description"];
	        this.path = source["path"];
	    }
	}
	export class SessionInfo {
	    id: string;
	    taskId: string;
	    agent: string;
	    command?: string;
	    state: string;
	    mode: string;
	    sessionRef?: string;
	    title?: string;
	    model?: string;
	    models?: ModelInfo[];
	    commands?: Command[];
	    skills?: Skill[];
	    effort: string;
	
	    static createFrom(source: any = {}) {
	        return new SessionInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.taskId = source["taskId"];
	        this.agent = source["agent"];
	        this.command = source["command"];
	        this.state = source["state"];
	        this.mode = source["mode"];
	        this.sessionRef = source["sessionRef"];
	        this.title = source["title"];
	        this.model = source["model"];
	        this.models = this.convertValues(source["models"], ModelInfo);
	        this.commands = this.convertValues(source["commands"], Command);
	        this.skills = this.convertValues(source["skills"], Skill);
	        this.effort = source["effort"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class SideQuestionTurn {
	    question: string;
	    response: string;
	
	    static createFrom(source: any = {}) {
	        return new SideQuestionTurn(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.question = source["question"];
	        this.response = source["response"];
	    }
	}
	
	export class TaskEntry {
	    id: string;
	    kind?: string;
	    description?: string;
	    subagentType?: string;
	    status?: string;
	    isBackgrounded?: boolean;
	    parentId?: string;
	    toolUseId?: string;
	    stoppable?: boolean;
	    summary?: string;
	    error?: string;
	    lastToolName?: string;
	    tokens?: number;
	    toolUses?: number;
	    durationMs?: number;
	    outputFile?: string;
	
	    static createFrom(source: any = {}) {
	        return new TaskEntry(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.kind = source["kind"];
	        this.description = source["description"];
	        this.subagentType = source["subagentType"];
	        this.status = source["status"];
	        this.isBackgrounded = source["isBackgrounded"];
	        this.parentId = source["parentId"];
	        this.toolUseId = source["toolUseId"];
	        this.stoppable = source["stoppable"];
	        this.summary = source["summary"];
	        this.error = source["error"];
	        this.lastToolName = source["lastToolName"];
	        this.tokens = source["tokens"];
	        this.toolUses = source["toolUses"];
	        this.durationMs = source["durationMs"];
	        this.outputFile = source["outputFile"];
	    }
	}
	export class UserMessageAttachment {
	    id: string;
	    name: string;
	    kind?: string;
	    size?: number;
	    previewDataUrl?: string;
	
	    static createFrom(source: any = {}) {
	        return new UserMessageAttachment(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.name = source["name"];
	        this.kind = source["kind"];
	        this.size = source["size"];
	        this.previewDataUrl = source["previewDataUrl"];
	    }
	}
	export class TimelineEntry {
	    id: string;
	    kind: string;
	    text?: string;
	    preview?: string;
	    previewTruncated?: boolean;
	    streaming?: boolean;
	    final?: boolean;
	    name?: string;
	    title?: string;
	    summary?: string;
	    status?: string;
	    fileChange?: boolean;
	    filePath?: string;
	    additions?: number;
	    deletions?: number;
	    exitCode?: number;
	    durationMs?: number;
	    parentToolUseId?: string;
	    children?: TimelineEntry[];
	    stepIds?: string[];
	    attachments?: UserMessageAttachment[];
	    nativeRef?: string;
	    resolved?: boolean;
	    decision?: string;
	    submitted?: boolean;
	    elicitationAction?: string;
	    approval?: ApprovalEventData;
	    questions?: Question[];
	    elicitation?: ElicitationEventData;
	    notice?: NoticeEventData;
	    compaction?: CompactionEventData;
	
	    static createFrom(source: any = {}) {
	        return new TimelineEntry(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.kind = source["kind"];
	        this.text = source["text"];
	        this.preview = source["preview"];
	        this.previewTruncated = source["previewTruncated"];
	        this.streaming = source["streaming"];
	        this.final = source["final"];
	        this.name = source["name"];
	        this.title = source["title"];
	        this.summary = source["summary"];
	        this.status = source["status"];
	        this.fileChange = source["fileChange"];
	        this.filePath = source["filePath"];
	        this.additions = source["additions"];
	        this.deletions = source["deletions"];
	        this.exitCode = source["exitCode"];
	        this.durationMs = source["durationMs"];
	        this.parentToolUseId = source["parentToolUseId"];
	        this.children = this.convertValues(source["children"], TimelineEntry);
	        this.stepIds = source["stepIds"];
	        this.attachments = this.convertValues(source["attachments"], UserMessageAttachment);
	        this.nativeRef = source["nativeRef"];
	        this.resolved = source["resolved"];
	        this.decision = source["decision"];
	        this.submitted = source["submitted"];
	        this.elicitationAction = source["elicitationAction"];
	        this.approval = this.convertValues(source["approval"], ApprovalEventData);
	        this.questions = this.convertValues(source["questions"], Question);
	        this.elicitation = this.convertValues(source["elicitation"], ElicitationEventData);
	        this.notice = this.convertValues(source["notice"], NoticeEventData);
	        this.compaction = this.convertValues(source["compaction"], CompactionEventData);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class ToolImage {
	    mediaType?: string;
	    dataUrl: string;
	    name?: string;
	
	    static createFrom(source: any = {}) {
	        return new ToolImage(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.mediaType = source["mediaType"];
	        this.dataUrl = source["dataUrl"];
	        this.name = source["name"];
	    }
	}
	export class TimelineStepDetail {
	    stepId: string;
	    turnId?: string;
	    kind: string;
	    name?: string;
	    title?: string;
	    summary?: string;
	    status?: string;
	    text?: string;
	    input?: number[];
	    output?: string;
	    diff?: string;
	    error?: string;
	    images?: ToolImage[];
	    imagesOmitted?: number;
	    exitCode?: number;
	    durationMs?: number;
	    filePath?: string;
	    additions?: number;
	    deletions?: number;
	    children?: TimelineStepDetail[];
	    subEntries?: TimelineEntry[];
	
	    static createFrom(source: any = {}) {
	        return new TimelineStepDetail(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.stepId = source["stepId"];
	        this.turnId = source["turnId"];
	        this.kind = source["kind"];
	        this.name = source["name"];
	        this.title = source["title"];
	        this.summary = source["summary"];
	        this.status = source["status"];
	        this.text = source["text"];
	        this.input = source["input"];
	        this.output = source["output"];
	        this.diff = source["diff"];
	        this.error = source["error"];
	        this.images = this.convertValues(source["images"], ToolImage);
	        this.imagesOmitted = source["imagesOmitted"];
	        this.exitCode = source["exitCode"];
	        this.durationMs = source["durationMs"];
	        this.filePath = source["filePath"];
	        this.additions = source["additions"];
	        this.deletions = source["deletions"];
	        this.children = this.convertValues(source["children"], TimelineStepDetail);
	        this.subEntries = this.convertValues(source["subEntries"], TimelineEntry);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class TimelineDetailPage {
	    detail: TimelineStepDetail;
	    nextCursor?: string;
	    hasMore?: boolean;
	    truncated?: boolean;
	    seq?: number;
	
	    static createFrom(source: any = {}) {
	        return new TimelineDetailPage(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.detail = this.convertValues(source["detail"], TimelineStepDetail);
	        this.nextCursor = source["nextCursor"];
	        this.hasMore = source["hasMore"];
	        this.truncated = source["truncated"];
	        this.seq = source["seq"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	export class TimelineFileChange {
	    path: string;
	    additions: number;
	    deletions: number;
	
	    static createFrom(source: any = {}) {
	        return new TimelineFileChange(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.path = source["path"];
	        this.additions = source["additions"];
	        this.deletions = source["deletions"];
	    }
	}
	export class TimelineFileChangesSummary {
	    fileCount: number;
	    additions: number;
	    deletions: number;
	
	    static createFrom(source: any = {}) {
	        return new TimelineFileChangesSummary(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.fileCount = source["fileCount"];
	        this.additions = source["additions"];
	        this.deletions = source["deletions"];
	    }
	}
	export class TimelineFileChangesPage {
	    turnId: string;
	    files: TimelineFileChange[];
	    summary: TimelineFileChangesSummary;
	    seq?: number;
	
	    static createFrom(source: any = {}) {
	        return new TimelineFileChangesPage(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.turnId = source["turnId"];
	        this.files = this.convertValues(source["files"], TimelineFileChange);
	        this.summary = this.convertValues(source["summary"], TimelineFileChangesSummary);
	        this.seq = source["seq"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	export class TimelineLatestStep {
	    stepId: string;
	    kind: string;
	    title: string;
	    status: string;
	
	    static createFrom(source: any = {}) {
	        return new TimelineLatestStep(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.stepId = source["stepId"];
	        this.kind = source["kind"];
	        this.title = source["title"];
	        this.status = source["status"];
	    }
	}
	export class TimelineStepsSummary {
	    stepCount: number;
	    durationMs?: number;
	    status?: string;
	    latestStep?: TimelineLatestStep;
	    failedCount?: number;
	
	    static createFrom(source: any = {}) {
	        return new TimelineStepsSummary(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.stepCount = source["stepCount"];
	        this.durationMs = source["durationMs"];
	        this.status = source["status"];
	        this.latestStep = this.convertValues(source["latestStep"], TimelineLatestStep);
	        this.failedCount = source["failedCount"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class TimelineTurn {
	    id: string;
	    status?: string;
	    startedAt?: number;
	    durationMs?: number;
	    entries?: TimelineEntry[];
	    stepsSummary?: TimelineStepsSummary;
	    fileChanges?: TimelineFileChangesSummary;
	
	    static createFrom(source: any = {}) {
	        return new TimelineTurn(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.status = source["status"];
	        this.startedAt = source["startedAt"];
	        this.durationMs = source["durationMs"];
	        this.entries = this.convertValues(source["entries"], TimelineEntry);
	        this.stepsSummary = this.convertValues(source["stepsSummary"], TimelineStepsSummary);
	        this.fileChanges = this.convertValues(source["fileChanges"], TimelineFileChangesSummary);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class TokenUsageBreakdown {
	    inputTokens?: number;
	    outputTokens?: number;
	    cachedInputTokens?: number;
	    cacheCreationInputTokens?: number;
	    reasoningTokens?: number;
	    totalTokens?: number;
	
	    static createFrom(source: any = {}) {
	        return new TokenUsageBreakdown(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.inputTokens = source["inputTokens"];
	        this.outputTokens = source["outputTokens"];
	        this.cachedInputTokens = source["cachedInputTokens"];
	        this.cacheCreationInputTokens = source["cacheCreationInputTokens"];
	        this.reasoningTokens = source["reasoningTokens"];
	        this.totalTokens = source["totalTokens"];
	    }
	}
	export class UsageCategory {
	    name: string;
	    tokens: number;
	
	    static createFrom(source: any = {}) {
	        return new UsageCategory(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.tokens = source["tokens"];
	    }
	}
	export class UsageData {
	    source?: string;
	    reset?: boolean;
	    contextUsed?: number;
	    contextMax?: number;
	    contextPercentage?: number;
	    categories?: UsageCategory[];
	    last?: TokenUsageBreakdown;
	    total?: TokenUsageBreakdown;
	    costUsd?: number;
	    modelUsage?: Record<string, ModelUsage>;
	    turns?: number;
	    durationMs?: number;
	    limits?: RateLimitEntry[];
	
	    static createFrom(source: any = {}) {
	        return new UsageData(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.source = source["source"];
	        this.reset = source["reset"];
	        this.contextUsed = source["contextUsed"];
	        this.contextMax = source["contextMax"];
	        this.contextPercentage = source["contextPercentage"];
	        this.categories = this.convertValues(source["categories"], UsageCategory);
	        this.last = this.convertValues(source["last"], TokenUsageBreakdown);
	        this.total = this.convertValues(source["total"], TokenUsageBreakdown);
	        this.costUsd = source["costUsd"];
	        this.modelUsage = this.convertValues(source["modelUsage"], ModelUsage, true);
	        this.turns = source["turns"];
	        this.durationMs = source["durationMs"];
	        this.limits = this.convertValues(source["limits"], RateLimitEntry);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class TimelineSessionState {
	    title?: string;
	    state?: string;
	    mode?: string;
	    sessionRef?: string;
	    model?: string;
	    models?: ModelInfo[];
	    commands?: Command[];
	    skills?: Skill[];
	    effort: string;
	    readOnly?: boolean;
	    compacting?: boolean;
	    plan?: PlanState;
	    tasks?: TaskEntry[];
	    mcpServers?: MCPServerStatus[];
	    goal?: GoalState;
	    usage?: UsageData;
	    readOnlyError?: string;
	
	    static createFrom(source: any = {}) {
	        return new TimelineSessionState(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.title = source["title"];
	        this.state = source["state"];
	        this.mode = source["mode"];
	        this.sessionRef = source["sessionRef"];
	        this.model = source["model"];
	        this.models = this.convertValues(source["models"], ModelInfo);
	        this.commands = this.convertValues(source["commands"], Command);
	        this.skills = this.convertValues(source["skills"], Skill);
	        this.effort = source["effort"];
	        this.readOnly = source["readOnly"];
	        this.compacting = source["compacting"];
	        this.plan = this.convertValues(source["plan"], PlanState);
	        this.tasks = this.convertValues(source["tasks"], TaskEntry);
	        this.mcpServers = this.convertValues(source["mcpServers"], MCPServerStatus);
	        this.goal = this.convertValues(source["goal"], GoalState);
	        this.usage = this.convertValues(source["usage"], UsageData);
	        this.readOnlyError = source["readOnlyError"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class TimelinePage {
	    view: string;
	    info?: SessionInfo;
	    state: TimelineSessionState;
	    turns: TimelineTurn[];
	    nextCursor?: string;
	    hasMore?: boolean;
	    seq: number;
	    plan?: PlanState;
	
	    static createFrom(source: any = {}) {
	        return new TimelinePage(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.view = source["view"];
	        this.info = this.convertValues(source["info"], SessionInfo);
	        this.state = this.convertValues(source["state"], TimelineSessionState);
	        this.turns = this.convertValues(source["turns"], TimelineTurn);
	        this.nextCursor = source["nextCursor"];
	        this.hasMore = source["hasMore"];
	        this.seq = source["seq"];
	        this.plan = this.convertValues(source["plan"], PlanState);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	export class TimelineStep {
	    id: string;
	    turnId?: string;
	    kind: string;
	    name?: string;
	    title?: string;
	    summary?: string;
	    status?: string;
	    preview?: string;
	    previewTruncated?: boolean;
	    streaming?: boolean;
	    fileChange?: boolean;
	    filePath?: string;
	    additions?: number;
	    deletions?: number;
	    exitCode?: number;
	    durationMs?: number;
	    parentStepId?: string;
	    children?: TimelineStep[];
	
	    static createFrom(source: any = {}) {
	        return new TimelineStep(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.turnId = source["turnId"];
	        this.kind = source["kind"];
	        this.name = source["name"];
	        this.title = source["title"];
	        this.summary = source["summary"];
	        this.status = source["status"];
	        this.preview = source["preview"];
	        this.previewTruncated = source["previewTruncated"];
	        this.streaming = source["streaming"];
	        this.fileChange = source["fileChange"];
	        this.filePath = source["filePath"];
	        this.additions = source["additions"];
	        this.deletions = source["deletions"];
	        this.exitCode = source["exitCode"];
	        this.durationMs = source["durationMs"];
	        this.parentStepId = source["parentStepId"];
	        this.children = this.convertValues(source["children"], TimelineStep);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	export class TimelineStepListPage {
	    turnId: string;
	    steps: TimelineStep[];
	    nextCursor?: string;
	    hasMore?: boolean;
	
	    static createFrom(source: any = {}) {
	        return new TimelineStepListPage(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.turnId = source["turnId"];
	        this.steps = this.convertValues(source["steps"], TimelineStep);
	        this.nextCursor = source["nextCursor"];
	        this.hasMore = source["hasMore"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	export class TimelineTarget {
	    taskId: string;
	    sessionId?: string;
	    agent?: string;
	    sessionRef?: string;
	
	    static createFrom(source: any = {}) {
	        return new TimelineTarget(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.taskId = source["taskId"];
	        this.sessionId = source["sessionId"];
	        this.agent = source["agent"];
	        this.sessionRef = source["sessionRef"];
	    }
	}
	
	export class TimelineWatch {
	    turnIds?: string[];
	    stepIds?: string[];
	    fileChangeTurnIds?: string[];
	
	    static createFrom(source: any = {}) {
	        return new TimelineWatch(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.turnIds = source["turnIds"];
	        this.stepIds = source["stepIds"];
	        this.fileChangeTurnIds = source["fileChangeTurnIds"];
	    }
	}
	
	
	export class TruncatePlan {
	    deleteCount: number;
	    adjustedForTurnBoundary: boolean;
	    deleteFromMessageId?: string;
	
	    static createFrom(source: any = {}) {
	        return new TruncatePlan(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.deleteCount = source["deleteCount"];
	        this.adjustedForTurnBoundary = source["adjustedForTurnBoundary"];
	        this.deleteFromMessageId = source["deleteFromMessageId"];
	    }
	}
	
	

}

export namespace application {
	
	export class TaskMenuCommandResult {
	    terminal?: terminal.Info;
	
	    static createFrom(source: any = {}) {
	        return new TaskMenuCommandResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.terminal = this.convertValues(source["terminal"], terminal.Info);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}

}

export namespace desktopapi {
	
	export class AgentFileLink {
	    kind: string;
	    name: string;
	    path: string;
	    url: string;
	    size: number;
	
	    static createFrom(source: any = {}) {
	        return new AgentFileLink(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.kind = source["kind"];
	        this.name = source["name"];
	        this.path = source["path"];
	        this.url = source["url"];
	        this.size = source["size"];
	    }
	}
	export class GitLabProjectListResult {
	    projects: gitlab.Project[];
	    usesPlainHttp: boolean;
	
	    static createFrom(source: any = {}) {
	        return new GitLabProjectListResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.projects = this.convertValues(source["projects"], gitlab.Project);
	        this.usesPlainHttp = source["usesPlainHttp"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class RemoteAccessState {
	    enabled: boolean;
	    port: number;
	    publicOrigin: string;
	    passwordConfigured: boolean;
	    totpBound: boolean;
	    devices: remote.DeviceView[];
	    audit: remote.AuditEntry[];
	
	    static createFrom(source: any = {}) {
	        return new RemoteAccessState(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.enabled = source["enabled"];
	        this.port = source["port"];
	        this.publicOrigin = source["publicOrigin"];
	        this.passwordConfigured = source["passwordConfigured"];
	        this.totpBound = source["totpBound"];
	        this.devices = this.convertValues(source["devices"], remote.DeviceView);
	        this.audit = this.convertValues(source["audit"], remote.AuditEntry);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class ServerDirectoryEntry {
	    name: string;
	    path: string;
	
	    static createFrom(source: any = {}) {
	        return new ServerDirectoryEntry(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.path = source["path"];
	    }
	}
	export class ServerDirectoryListing {
	    path: string;
	    parent?: string;
	    directories: ServerDirectoryEntry[];
	
	    static createFrom(source: any = {}) {
	        return new ServerDirectoryListing(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.path = source["path"];
	        this.parent = source["parent"];
	        this.directories = this.convertValues(source["directories"], ServerDirectoryEntry);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class SessionCatalogEntry {
	    kind: string;
	    taskId: string;
	    sessionId: string;
	    name?: string;
	    agent?: string;
	    ownerId: string;
	    ownerLabel: string;
	    owned: boolean;
	    state: string;
	    sessionRef?: string;
	    command?: string;
	    columns?: number;
	    rows?: number;
	
	    static createFrom(source: any = {}) {
	        return new SessionCatalogEntry(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.kind = source["kind"];
	        this.taskId = source["taskId"];
	        this.sessionId = source["sessionId"];
	        this.name = source["name"];
	        this.agent = source["agent"];
	        this.ownerId = source["ownerId"];
	        this.ownerLabel = source["ownerLabel"];
	        this.owned = source["owned"];
	        this.state = source["state"];
	        this.sessionRef = source["sessionRef"];
	        this.command = source["command"];
	        this.columns = source["columns"];
	        this.rows = source["rows"];
	    }
	}

}

export namespace fonts {
	
	export class Candidate {
	    family: string;
	    spacing: string;
	
	    static createFrom(source: any = {}) {
	        return new Candidate(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.family = source["family"];
	        this.spacing = source["spacing"];
	    }
	}

}

export namespace gitlab {
	
	export class ConnectionDefaults {
	    address: string;
	    username: string;
	    token: string;
	
	    static createFrom(source: any = {}) {
	        return new ConnectionDefaults(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.address = source["address"];
	        this.username = source["username"];
	        this.token = source["token"];
	    }
	}
	export class Project {
	    id: number;
	    name: string;
	    pathWithNamespace: string;
	    sshUrl: string;
	    httpUrl: string;
	    archived: boolean;
	    visibility: string;
	    imported: boolean;
	
	    static createFrom(source: any = {}) {
	        return new Project(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.name = source["name"];
	        this.pathWithNamespace = source["pathWithNamespace"];
	        this.sshUrl = source["sshUrl"];
	        this.httpUrl = source["httpUrl"];
	        this.archived = source["archived"];
	        this.visibility = source["visibility"];
	        this.imported = source["imported"];
	    }
	}

}

export namespace quickinput {
	
	export class QuickInput {
	    id: string;
	    name: string;
	    content: string;
	
	    static createFrom(source: any = {}) {
	        return new QuickInput(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.name = source["name"];
	        this.content = source["content"];
	    }
	}

}

export namespace remote {
	
	export class AuditEntry {
	    // Go type: time
	    time: any;
	    event: string;
	    ip?: string;
	    device?: string;
	    result: string;
	
	    static createFrom(source: any = {}) {
	        return new AuditEntry(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.time = this.convertValues(source["time"], null);
	        this.event = source["event"];
	        this.ip = source["ip"];
	        this.device = source["device"];
	        this.result = source["result"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class DeviceView {
	    id: string;
	    name: string;
	    // Go type: time
	    createdAt: any;
	    // Go type: time
	    lastActiveAt: any;
	    // Go type: time
	    expiresAt: any;
	    lastIp?: string;
	
	    static createFrom(source: any = {}) {
	        return new DeviceView(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.name = source["name"];
	        this.createdAt = this.convertValues(source["createdAt"], null);
	        this.lastActiveAt = this.convertValues(source["lastActiveAt"], null);
	        this.expiresAt = this.convertValues(source["expiresAt"], null);
	        this.lastIp = source["lastIp"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class TOTPBinding {
	    secret: string;
	    uri: string;
	    qrDataUrl: string;
	
	    static createFrom(source: any = {}) {
	        return new TOTPBinding(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.secret = source["secret"];
	        this.uri = source["uri"];
	        this.qrDataUrl = source["qrDataUrl"];
	    }
	}

}

export namespace repositorygit {
	
	export class Repository {
	    path: string;
	    branch?: string;
	    remote?: string;
	    notice?: string;
	    dirty: boolean;
	    hasUpstream: boolean;
	    remoteBranchExists: boolean;
	    synchronized: boolean;
	    action: string;
	
	    static createFrom(source: any = {}) {
	        return new Repository(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.path = source["path"];
	        this.branch = source["branch"];
	        this.remote = source["remote"];
	        this.notice = source["notice"];
	        this.dirty = source["dirty"];
	        this.hasUpstream = source["hasUpstream"];
	        this.remoteBranchExists = source["remoteBranchExists"];
	        this.synchronized = source["synchronized"];
	        this.action = source["action"];
	    }
	}

}

export namespace settings {
	
	export class LifecycleCommand {
	    id: string;
	    kind: string;
	    name: string;
	    command?: string;
	    arguments: string[];
	    chainArgumentMode: string;
	    documentation?: string;
	    applicableHooks: string[];
	
	    static createFrom(source: any = {}) {
	        return new LifecycleCommand(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.kind = source["kind"];
	        this.name = source["name"];
	        this.command = source["command"];
	        this.arguments = source["arguments"];
	        this.chainArgumentMode = source["chainArgumentMode"];
	        this.documentation = source["documentation"];
	        this.applicableHooks = source["applicableHooks"];
	    }
	}
	export class LifecycleCommandReference {
	    commandId: string;
	    arguments: string[];
	
	    static createFrom(source: any = {}) {
	        return new LifecycleCommandReference(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.commandId = source["commandId"];
	        this.arguments = source["arguments"];
	    }
	}
	export class LifecycleCommandChain {
	    id: string;
	    name: string;
	    commands: LifecycleCommandReference[];
	    commandIds?: string[];
	    applicableHooks: string[];
	
	    static createFrom(source: any = {}) {
	        return new LifecycleCommandChain(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.name = source["name"];
	        this.commands = this.convertValues(source["commands"], LifecycleCommandReference);
	        this.commandIds = source["commandIds"];
	        this.applicableHooks = source["applicableHooks"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	export class LifecyclePreset {
	    id: string;
	    name: string;
	    chains: Record<string, string>;
	
	    static createFrom(source: any = {}) {
	        return new LifecyclePreset(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.name = source["name"];
	        this.chains = source["chains"];
	    }
	}
	export class TaskScript {
	    script?: string;
	    arguments?: string[];
	
	    static createFrom(source: any = {}) {
	        return new TaskScript(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.script = source["script"];
	        this.arguments = source["arguments"];
	    }
	}
	export class TaskMenuItem {
	    id: string;
	    kind: string;
	    name: string;
	    unshelveName?: string;
	    command?: string;
	    arguments?: string[];
	    showTerminal: boolean;
	    agent?: string;
	    beforeScript?: TaskScript;
	    afterScript?: TaskScript;
	    showInApp?: boolean;
	
	    static createFrom(source: any = {}) {
	        return new TaskMenuItem(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.kind = source["kind"];
	        this.name = source["name"];
	        this.unshelveName = source["unshelveName"];
	        this.command = source["command"];
	        this.arguments = source["arguments"];
	        this.showTerminal = source["showTerminal"];
	        this.agent = source["agent"];
	        this.beforeScript = this.convertValues(source["beforeScript"], TaskScript);
	        this.afterScript = this.convertValues(source["afterScript"], TaskScript);
	        this.showInApp = source["showInApp"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class TerminalNoteTemplate {
	    originalPrefix: string;
	    notePrefix: string;
	    listSuffix: string;
	
	    static createFrom(source: any = {}) {
	        return new TerminalNoteTemplate(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.originalPrefix = source["originalPrefix"];
	        this.notePrefix = source["notePrefix"];
	        this.listSuffix = source["listSuffix"];
	    }
	}
	export class TerminalShortcutStep {
	    kind: string;
	    text?: string;
	    key?: string;
	    modifiers?: string[];
	
	    static createFrom(source: any = {}) {
	        return new TerminalShortcutStep(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.kind = source["kind"];
	        this.text = source["text"];
	        this.key = source["key"];
	        this.modifiers = source["modifiers"];
	    }
	}
	export class TerminalShortcut {
	    id: string;
	    shortcut: string;
	    steps: TerminalShortcutStep[];
	    includePrograms?: string[];
	
	    static createFrom(source: any = {}) {
	        return new TerminalShortcut(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.shortcut = source["shortcut"];
	        this.steps = this.convertValues(source["steps"], TerminalShortcutStep);
	        this.includePrograms = source["includePrograms"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class TerminalTheme {
	    background: string;
	    foreground: string;
	    cursor: string;
	    cursorAccent: string;
	    selectionBackground: string;
	    selectionForeground: string;
	    black: string;
	    red: string;
	    green: string;
	    yellow: string;
	    blue: string;
	    magenta: string;
	    cyan: string;
	    white: string;
	    brightBlack: string;
	    brightRed: string;
	    brightGreen: string;
	    brightYellow: string;
	    brightBlue: string;
	    brightMagenta: string;
	    brightCyan: string;
	    brightWhite: string;
	
	    static createFrom(source: any = {}) {
	        return new TerminalTheme(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.background = source["background"];
	        this.foreground = source["foreground"];
	        this.cursor = source["cursor"];
	        this.cursorAccent = source["cursorAccent"];
	        this.selectionBackground = source["selectionBackground"];
	        this.selectionForeground = source["selectionForeground"];
	        this.black = source["black"];
	        this.red = source["red"];
	        this.green = source["green"];
	        this.yellow = source["yellow"];
	        this.blue = source["blue"];
	        this.magenta = source["magenta"];
	        this.cyan = source["cyan"];
	        this.white = source["white"];
	        this.brightBlack = source["brightBlack"];
	        this.brightRed = source["brightRed"];
	        this.brightGreen = source["brightGreen"];
	        this.brightYellow = source["brightYellow"];
	        this.brightBlue = source["brightBlue"];
	        this.brightMagenta = source["brightMagenta"];
	        this.brightCyan = source["brightCyan"];
	        this.brightWhite = source["brightWhite"];
	    }
	}
	export class Settings {
	    workspaceRoot: string;
	    gitScanDepth: number;
	    taskTreeWidth: number;
	    colorScheme: string;
	    terminalFontFamily: string;
	    terminalFontSize: number;
	    terminalTheme: TerminalTheme;
	    terminalShortcuts: TerminalShortcut[];
	    terminalNoteTemplate: TerminalNoteTemplate;
	    windowMaximized: boolean;
	    shellPath: string;
	    taskMenuItems: TaskMenuItem[];
	    agentChatPermissionMode: string;
	    agentChatBackground: string;
	    agentChatDisplayStyle: string;
	    agentModels?: Record<string, string>;
	    agentEfforts?: Record<string, string>;
	    activeTaskStatus: string;
	    statusManagementMode: string;
	    statusManagementHTTPPort: number;
	    httpServiceEnabled: boolean;
	    remoteAccessEnabled: boolean;
	    remoteAccessPort: number;
	    remoteAccessPublicOrigin: string;
	    lifecycleCommands: LifecycleCommand[];
	    lifecycleChains: LifecycleCommandChain[];
	    lifecyclePresets: LifecyclePreset[];
	    defaultLifecyclePresetId: string;
	    lifecycleDefaultChains?: Record<string, string>;
	    taskTemplates: task.TaskTemplate[];
	    activeTaskTemplateId: string;
	    presetVersion: number;
	
	    static createFrom(source: any = {}) {
	        return new Settings(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.workspaceRoot = source["workspaceRoot"];
	        this.gitScanDepth = source["gitScanDepth"];
	        this.taskTreeWidth = source["taskTreeWidth"];
	        this.colorScheme = source["colorScheme"];
	        this.terminalFontFamily = source["terminalFontFamily"];
	        this.terminalFontSize = source["terminalFontSize"];
	        this.terminalTheme = this.convertValues(source["terminalTheme"], TerminalTheme);
	        this.terminalShortcuts = this.convertValues(source["terminalShortcuts"], TerminalShortcut);
	        this.terminalNoteTemplate = this.convertValues(source["terminalNoteTemplate"], TerminalNoteTemplate);
	        this.windowMaximized = source["windowMaximized"];
	        this.shellPath = source["shellPath"];
	        this.taskMenuItems = this.convertValues(source["taskMenuItems"], TaskMenuItem);
	        this.agentChatPermissionMode = source["agentChatPermissionMode"];
	        this.agentChatBackground = source["agentChatBackground"];
	        this.agentChatDisplayStyle = source["agentChatDisplayStyle"];
	        this.agentModels = source["agentModels"];
	        this.agentEfforts = source["agentEfforts"];
	        this.activeTaskStatus = source["activeTaskStatus"];
	        this.statusManagementMode = source["statusManagementMode"];
	        this.statusManagementHTTPPort = source["statusManagementHTTPPort"];
	        this.httpServiceEnabled = source["httpServiceEnabled"];
	        this.remoteAccessEnabled = source["remoteAccessEnabled"];
	        this.remoteAccessPort = source["remoteAccessPort"];
	        this.remoteAccessPublicOrigin = source["remoteAccessPublicOrigin"];
	        this.lifecycleCommands = this.convertValues(source["lifecycleCommands"], LifecycleCommand);
	        this.lifecycleChains = this.convertValues(source["lifecycleChains"], LifecycleCommandChain);
	        this.lifecyclePresets = this.convertValues(source["lifecyclePresets"], LifecyclePreset);
	        this.defaultLifecyclePresetId = source["defaultLifecyclePresetId"];
	        this.lifecycleDefaultChains = source["lifecycleDefaultChains"];
	        this.taskTemplates = this.convertValues(source["taskTemplates"], task.TaskTemplate);
	        this.activeTaskTemplateId = source["activeTaskTemplateId"];
	        this.presetVersion = source["presetVersion"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	
	
	
	

}

export namespace storage {
	
	export class GitLabImportResult {
	    imported: number;
	    skipped: number;
	    infos: task.ExtraInfo[];
	
	    static createFrom(source: any = {}) {
	        return new GitLabImportResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.imported = source["imported"];
	        this.skipped = source["skipped"];
	        this.infos = this.convertValues(source["infos"], task.ExtraInfo);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}

}

export namespace task {
	
	export class ExtraInfoParameter {
	    key: string;
	    displayName: string;
	    required: boolean;
	    inputType: string;
	    value: string;
	
	    static createFrom(source: any = {}) {
	        return new ExtraInfoParameter(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.key = source["key"];
	        this.displayName = source["displayName"];
	        this.required = source["required"];
	        this.inputType = source["inputType"];
	        this.value = source["value"];
	    }
	}
	export class ExtraInfoField {
	    key: string;
	    displayName: string;
	    value?: string;
	    defaultValue?: string;
	
	    static createFrom(source: any = {}) {
	        return new ExtraInfoField(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.key = source["key"];
	        this.displayName = source["displayName"];
	        this.value = source["value"];
	        this.defaultValue = source["defaultValue"];
	    }
	}
	export class ExtraInfo {
	    id: string;
	    templateId: string;
	    catalogue: string;
	    fields: ExtraInfoField[];
	    parameters: ExtraInfoParameter[];
	
	    static createFrom(source: any = {}) {
	        return new ExtraInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.templateId = source["templateId"];
	        this.catalogue = source["catalogue"];
	        this.fields = this.convertValues(source["fields"], ExtraInfoField);
	        this.parameters = this.convertValues(source["parameters"], ExtraInfoParameter);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	
	export class ExtraInfoParameterDefinition {
	    key: string;
	    displayName: string;
	    required: boolean;
	    inputType: string;
	
	    static createFrom(source: any = {}) {
	        return new ExtraInfoParameterDefinition(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.key = source["key"];
	        this.displayName = source["displayName"];
	        this.required = source["required"];
	        this.inputType = source["inputType"];
	    }
	}
	export class ExtraInfoTemplate {
	    id: string;
	    catalogue: string;
	    fields: ExtraInfoField[];
	    parameters: ExtraInfoParameterDefinition[];
	    builtIn: boolean;
	    displayName?: string;
	    key?: string;
	    keyDisplayName?: string;
	    value?: string;
	
	    static createFrom(source: any = {}) {
	        return new ExtraInfoTemplate(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.catalogue = source["catalogue"];
	        this.fields = this.convertValues(source["fields"], ExtraInfoField);
	        this.parameters = this.convertValues(source["parameters"], ExtraInfoParameterDefinition);
	        this.builtIn = source["builtIn"];
	        this.displayName = source["displayName"];
	        this.key = source["key"];
	        this.keyDisplayName = source["keyDisplayName"];
	        this.value = source["value"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class LifecycleExecution {
	    runId?: string;
	    revision?: number;
	    hook: string;
	    chainId: string;
	    currentCommandId?: string;
	    currentCommandName?: string;
	    currentIndex: number;
	    commandCount: number;
	    state: string;
	    error?: string;
	    workspaceRoot?: string;
	    workspacePath?: string;
	    workspaceOwnership?: string;
	    workspaceToken?: string;
	
	    static createFrom(source: any = {}) {
	        return new LifecycleExecution(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.runId = source["runId"];
	        this.revision = source["revision"];
	        this.hook = source["hook"];
	        this.chainId = source["chainId"];
	        this.currentCommandId = source["currentCommandId"];
	        this.currentCommandName = source["currentCommandName"];
	        this.currentIndex = source["currentIndex"];
	        this.commandCount = source["commandCount"];
	        this.state = source["state"];
	        this.error = source["error"];
	        this.workspaceRoot = source["workspaceRoot"];
	        this.workspacePath = source["workspacePath"];
	        this.workspaceOwnership = source["workspaceOwnership"];
	        this.workspaceToken = source["workspaceToken"];
	    }
	}
	export class TaskExtraInfo {
	    id: string;
	    informationId?: string;
	    templateId?: string;
	    catalogue: string;
	    displayName?: string;
	    fields: ExtraInfoField[];
	    parameters: ExtraInfoParameter[];
	    key?: string;
	    keyDisplayName?: string;
	    value?: string;
	
	    static createFrom(source: any = {}) {
	        return new TaskExtraInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.informationId = source["informationId"];
	        this.templateId = source["templateId"];
	        this.catalogue = source["catalogue"];
	        this.displayName = source["displayName"];
	        this.fields = this.convertValues(source["fields"], ExtraInfoField);
	        this.parameters = this.convertValues(source["parameters"], ExtraInfoParameter);
	        this.key = source["key"];
	        this.keyDisplayName = source["keyDisplayName"];
	        this.value = source["value"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class Task {
	    id: string;
	    title: string;
	    description: string;
	    color: string;
	    status: string;
	    shelved: boolean;
	    // Go type: time
	    createdAt: any;
	    // Go type: time
	    completedAt?: any;
	    workspaceRoot?: string;
	    workspacePath?: string;
	    extraInfo: TaskExtraInfo[];
	    taskTemplateId?: string;
	    templateFields: Record<string, any>;
	    lifecycleChains: Record<string, string>;
	    lifecycleExecution?: LifecycleExecution;
	
	    static createFrom(source: any = {}) {
	        return new Task(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.title = source["title"];
	        this.description = source["description"];
	        this.color = source["color"];
	        this.status = source["status"];
	        this.shelved = source["shelved"];
	        this.createdAt = this.convertValues(source["createdAt"], null);
	        this.completedAt = this.convertValues(source["completedAt"], null);
	        this.workspaceRoot = source["workspaceRoot"];
	        this.workspacePath = source["workspacePath"];
	        this.extraInfo = this.convertValues(source["extraInfo"], TaskExtraInfo);
	        this.taskTemplateId = source["taskTemplateId"];
	        this.templateFields = source["templateFields"];
	        this.lifecycleChains = source["lifecycleChains"];
	        this.lifecycleExecution = this.convertValues(source["lifecycleExecution"], LifecycleExecution);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	export class TaskTemplateField {
	    key: string;
	    displayName: string;
	    inputType: string;
	    required: boolean;
	    defaultValue: any;
	    injectEnvironment: boolean;
	    multiple: boolean;
	    updatable?: boolean;
	
	    static createFrom(source: any = {}) {
	        return new TaskTemplateField(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.key = source["key"];
	        this.displayName = source["displayName"];
	        this.inputType = source["inputType"];
	        this.required = source["required"];
	        this.defaultValue = source["defaultValue"];
	        this.injectEnvironment = source["injectEnvironment"];
	        this.multiple = source["multiple"];
	        this.updatable = source["updatable"];
	    }
	}
	export class TaskTemplate {
	    id: string;
	    name: string;
	    fields: TaskTemplateField[];
	
	    static createFrom(source: any = {}) {
	        return new TaskTemplate(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.name = source["name"];
	        this.fields = this.convertValues(source["fields"], TaskTemplateField);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}

}

export namespace terminal {
	
	export class Info {
	    id: string;
	    taskId: string;
	    state: string;
	    command?: string;
	    columns?: number;
	    rows?: number;
	
	    static createFrom(source: any = {}) {
	        return new Info(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.taskId = source["taskId"];
	        this.state = source["state"];
	        this.command = source["command"];
	        this.columns = source["columns"];
	        this.rows = source["rows"];
	    }
	}
	export class Snapshot {
	    info: Info;
	    output: string;
	    seq: number;
	    truncated?: boolean;
	
	    static createFrom(source: any = {}) {
	        return new Snapshot(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.info = this.convertValues(source["info"], Info);
	        this.output = source["output"];
	        this.seq = source["seq"];
	        this.truncated = source["truncated"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}

}

export namespace updater {
	
	export class State {
	    status: string;
	    version?: string;
	    currentVersion?: string;
	    releaseUrl?: string;
	    assetName?: string;
	    error?: string;
	    installPath?: string;
	
	    static createFrom(source: any = {}) {
	        return new State(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.status = source["status"];
	        this.version = source["version"];
	        this.currentVersion = source["currentVersion"];
	        this.releaseUrl = source["releaseUrl"];
	        this.assetName = source["assetName"];
	        this.error = source["error"];
	        this.installPath = source["installPath"];
	    }
	}

}

