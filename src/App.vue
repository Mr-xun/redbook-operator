<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import {
  BookOpenCheck,
  Bot,
  Check,
  CircleHelp,
  ChevronRight,
  Database,
  ExternalLink,
  FileText,
  Globe2,
  Hash,
  History,
  Library,
  LayoutDashboard,
  Link2,
  ListChecks,
  ListTodo,
  MessageSquareText,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  SkipForward,
  Trash2,
  UserPlus,
  X
} from "lucide-vue-next";
import { api } from "./api.js";
import AccountDialog from "./components/AccountDialog.vue";
import AiSettingsDialog from "./components/AiSettingsDialog.vue";
import ConfirmDialog from "./components/ConfirmDialog.vue";
import CopyTemplateDialog from "./components/CopyTemplateDialog.vue";
import DraftDialog from "./components/DraftDialog.vue";
import EmptyState from "./components/EmptyState.vue";
import HelpDialog from "./components/HelpDialog.vue";
import KeywordSuggestionsDialog from "./components/KeywordSuggestionsDialog.vue";
import LoginDialog from "./components/LoginDialog.vue";
import PaginationBar from "./components/PaginationBar.vue";
import PublishBatchDialog from "./components/PublishBatchDialog.vue";
import SkipDialog from "./components/SkipDialog.vue";
import StatusBadge from "./components/StatusBadge.vue";
import TaskDetailDrawer from "./components/TaskDetailDrawer.vue";
import TaskDialog from "./components/TaskDialog.vue";

const navigation = [
  { id: "overview", label: "总览", icon: LayoutDashboard },
  { id: "tasks", label: "采集任务", icon: ListTodo },
  { id: "runs", label: "运行记录", icon: History },
  { id: "notes", label: "线索中心", icon: FileText },
  { id: "drafts", label: "发布队列", icon: MessageSquareText },
  { id: "library", label: "文案库", icon: Library },
  { id: "settings", label: "设置", icon: Settings }
];

const pageTitles = {
  overview: "总览",
  tasks: "采集任务",
  runs: "运行记录",
  notes: "线索中心",
  drafts: "发布队列",
  library: "文案库",
  settings: "设置"
};

const route = useRoute();
const router = useRouter();
const docsDemoMode = computed(() => route.query.docsDemo === "1");

const routePaths = {
  overview: "/overview",
  tasks: "/tasks",
  runs: "/runs",
  library: "/reviews/library",
  settings: "/settings"
};

const dashboard = reactive({
  session: {
    status: "idle",
    browserOpen: false,
    message: "浏览器未打开",
    currentUrl: null,
    phoneConfigured: false,
    phoneMasked: null,
    smsRequested: false,
    verificationRequired: false,
    checkedAt: new Date().toISOString()
  },
  ai: {
    enabled: false,
    providerId: null,
    providerName: null,
    provider: null,
    apiType: null,
    authMode: null,
    baseUrl: "",
    model: "",
    keyConfigured: false,
    apiKeyMasked: null,
    connectionStatus: "idle",
    connectionMessage: null,
    providers: [],
    status: "idle",
    updatedAt: null
  },
  stats: { taskCount: 0, noteCount: 0, commentCount: 0, pendingDraftCount: 0, publishedCount: 0 },
  tasks: [],
  runs: [],
  notes: [],
  comments: [],
  drafts: [],
  auditLogs: [],
  accounts: [],
  copyTemplates: [],
  keywordStats: [],
  publishBatches: [],
  activePublishBatch: null,
  operationSettings: {
    dailyPublishLimit: 20,
    minIntervalMinutes: 5,
    maxPerNote: 3,
    pauseAfterFailures: 3,
    retentionDays: 30,
    staleOpportunityDays: 30,
    verifyAfterPublish: true
  }
});

const activeView = ref("overview");
const loading = ref(true);
const loadError = ref("");
const busyKeys = ref(new Set());
const taskDialogOpen = ref(false);
const taskDrawerOpen = ref(false);
const selectedTaskDetail = ref(null);
const selectedDraft = ref(null);
const loginDialogOpen = ref(false);
const aiSettingsOpen = ref(false);
const settingsTab = ref("account");
const confirmation = reactive({ open: false, title: "", description: "", confirmLabel: "确认", tone: "primary" });
const taskSearch = ref("");
const taskStatus = ref("all");
const runStatus = ref("all");
const noteSearch = ref("");
const noteTaskFilter = ref("all");
const noteIntentFilter = ref("all");
const noteTimeFilter = ref("all");
const noteStateFilter = ref("active");
const noteSort = ref("value");
const leadView = ref("notes");
const commentSearch = ref("");
const commentTaskFilter = ref("all");
const commentIntentFilter = ref("all");
const commentTimeFilter = ref("all");
const commentStateFilter = ref("active");
const commentSort = ref("value");
const draftStatus = ref("active");
const draftAccountFilter = ref("all");
const selectedNoteIds = ref(new Set());
const selectedCommentIds = ref(new Set());
const selectedDraftIds = ref(new Set());
const settingsHelp = ref(null);
const skipTarget = ref(null);
const copyTemplateDialogOpen = ref(false);
const selectedCopyTemplate = ref(null);
const accountDialogOpen = ref(false);
const keywordSuggestionTask = ref(null);
const keywordSuggestionResult = ref(null);
const publishBatchPreview = ref(null);
const publishBatchDialogOpen = ref(false);
const notePagination = reactive({ page: 1, pageSize: 20, total: 0, totalPages: 1, loading: false });
const commentPagination = reactive({ page: 1, pageSize: 20, total: 0, totalPages: 1, loading: false });
const operationForm = reactive({ ...dashboard.operationSettings });
const toast = reactive({ message: "", type: "success" });
let toastTimer;
let sessionTimer;
let noteLoadTimer;
let commentLoadTimer;
let confirmationResolver;

/**
 * 页面状态以 URL 为准，确保刷新、前进后退和复制链接都能回到同一业务页面。
 */
function navigateTo(view, options = {}) {
  let path = routePaths[view];
  if (view === "notes") path = options.leadView === "comments" ? "/leads/comments" : "/leads/posts";
  if (view === "drafts") path = "/reviews/queue";
  if (!path || route.path === path) return Promise.resolve();
  return router.push(path);
}

function navigateLead(view) {
  return navigateTo("notes", { leadView: view });
}

function navigateDraft(view) {
  return view === "library" ? navigateTo("library") : navigateTo("drafts");
}

watch(() => route.fullPath, () => {
  activeView.value = route.meta.view || "overview";
  if (route.meta.leadView) leadView.value = route.meta.leadView;
}, { immediate: true });

const currentPageTitle = computed(() => (
  pageTitles[activeView.value]
));

const recentTasks = computed(() => dashboard.tasks
  .filter((task) => task.lifecycleStatus !== "archived")
  .slice(0, 5));
const activeDrafts = computed(() => dashboard.drafts
  .filter((draft) => ["ready", "publishing", "failed"].includes(draft.status))
  .slice(0, 4));
const highIntentNoteCount = computed(() => dashboard.stats.highIntentNoteCount || 0);
const highIntentCommentCount = computed(() => dashboard.stats.highIntentCommentCount || 0);
const highIntentCount = computed(() => highIntentNoteCount.value + highIntentCommentCount.value);
const reviewCount = computed(() => dashboard.drafts
  .filter((draft) => ["ready", "failed"].includes(draft.status)).length);
const publishingCount = computed(() => dashboard.drafts.filter((draft) => draft.status === "publishing").length);
const currentPublishBatch = computed(() => dashboard.activePublishBatch || dashboard.publishBatches[0] || null);

const settingsHelpTopics = {
  account: {
    title: "小红书账号",
    intro: "每个运营账号使用独立浏览器资料，登录状态、任务和发布记录不会串号。",
    steps: ["添加账号并切换为当前账号。", "点击打开登录并完成扫码或短信验证码。", "任务只能由绑定账号执行，切换账号会先关闭当前运营浏览器。"],
    notes: ["工作台不会保存小红书登录密码。", "安全验证必须由你在运营浏览器内完成。"]
  },
  ai: {
    title: "AI 分析模型",
    intro: "AI 用于分析回复价值、解释评分原因并生成更贴合上下文的草稿。",
    steps: ["可以保存多家服务商配置，每家使用独立 API Key。", "加载模型列表或手动填写模型，再验证连接。", "将已验证配置设为当前并启用后，任务才能调用。"],
    notes: ["支持 OpenAI Chat、Responses、Anthropic Messages 和常见兼容服务。", "API Key 只保存在本机数据目录，页面仅显示掩码。"]
  },
  execution: {
    title: "执行规则",
    intro: "发布规则控制每天数量、发送间隔、同帖数量和连续失败暂停。",
    steps: ["设置单账号每日发布上限。", "设置相邻两条发布的最短间隔。", "自动发布按队列逐条执行，可随时暂停或停止。", "连续失败达到阈值后先检查账号和页面，再恢复操作。"],
    notes: ["批量任务启动前只确认一次，发布过程中仍执行风险和限额检查。", "定时采集任务不会自动启动发布。"]
  },
  data: {
    title: "数据概况",
    intro: "总览汇总本机保存的任务、帖子、用户评论、待处理草稿和已发布记录。",
    steps: ["帖子和评论按平台 ID 去重。", "在设置的数据管理中配置运行记录和已跳过内容的保留天数。", "清理过期数据不会删除浏览器登录资料。"],
    notes: ["不保存采集截图或整页 HTML。", "帖子封面只使用远程地址，不下载到本地。"]
  }
};

const filteredTasks = computed(() => dashboard.tasks.filter((task) => {
  const matchesText = task.name.toLowerCase().includes(taskSearch.value.trim().toLowerCase());
  const matchesStatus = taskStatus.value === "all"
    ? task.lifecycleStatus !== "archived"
    : taskStatus.value === "failed"
      ? task.status === "failed" && task.lifecycleStatus !== "archived"
      : task.lifecycleStatus === taskStatus.value;
  return matchesText && matchesStatus;
}));

const filteredNotes = computed(() => dashboard.notes);
const filteredComments = computed(() => dashboard.comments);

const filteredRuns = computed(() => dashboard.runs.filter((run) => (
  runStatus.value === "all" || run.status === runStatus.value
)));

const filteredDrafts = computed(() => dashboard.drafts.filter((draft) => {
  if (draftAccountFilter.value !== "all" && draft.accountId !== draftAccountFilter.value) return false;
  if (draftStatus.value === "all") return true;
  if (draftStatus.value === "active") return ["ready", "publishing", "failed"].includes(draft.status);
  return draft.status === draftStatus.value;
}));

const enabledTemplates = computed(() => dashboard.copyTemplates.filter((template) => template.enabled));
const activeAccount = computed(() => dashboard.accounts.find((account) => account.active) || null);
const nextActionDraft = computed(() => filteredDrafts.value.find((draft) => (
  ["ready", "failed"].includes(draft.status)
)) || null);

const currentLeadItems = computed(() => (
  leadView.value === "notes" ? filteredNotes.value : filteredComments.value
));
const draftableLeadItems = computed(() => currentLeadItems.value.filter((item) => !item.draftStatus && !item.dismissedAt));
const selectedLeadIds = computed(() => (
  leadView.value === "notes" ? selectedNoteIds.value : selectedCommentIds.value
));
const selectedLeadCount = computed(() => currentLeadItems.value
  .filter((item) => selectedLeadIds.value.has(item.id)).length);
const selectedDraftableLeadCount = computed(() => draftableLeadItems.value
  .filter((item) => selectedLeadIds.value.has(item.id)).length);
const allSelectableLeadsSelected = computed(() => currentLeadItems.value.length > 0
  && currentLeadItems.value.every((item) => selectedLeadIds.value.has(item.id)));
const selectableDrafts = computed(() => filteredDrafts.value.filter((draft) => (
  !["publishing", "published"].includes(draft.status)
)));
const selectedReadyDraftIds = computed(() => filteredDrafts.value
  .filter((draft) => draft.status === "ready" && selectedDraftIds.value.has(draft.id))
  .map((draft) => draft.id));
const selectedDraftCount = computed(() => selectableDrafts.value
  .filter((draft) => selectedDraftIds.value.has(draft.id)).length);
const allSelectableDraftsSelected = computed(() => selectableDrafts.value.length > 0
  && selectableDrafts.value.every((draft) => selectedDraftIds.value.has(draft.id)));

function replaceDashboard(payload) {
  Object.assign(dashboard.session, payload.session);
  Object.assign(dashboard.ai, payload.ai);
  Object.assign(dashboard.stats, payload.stats);
  dashboard.tasks = payload.tasks;
  dashboard.runs = payload.runs;
  dashboard.drafts = payload.drafts;
  dashboard.auditLogs = payload.auditLogs;
  dashboard.accounts = payload.accounts || [];
  dashboard.copyTemplates = payload.copyTemplates || [];
  dashboard.keywordStats = payload.keywordStats || [];
  dashboard.publishBatches = payload.publishBatches || [];
  dashboard.activePublishBatch = payload.activePublishBatch || null;
  Object.assign(dashboard.operationSettings, payload.operationSettings || {});
  if (!isBusy("operation-save")) Object.assign(operationForm, dashboard.operationSettings);
}

async function loadDashboard(silent = false) {
  if (!silent) loading.value = true;
  try {
    replaceDashboard(await api.dashboard());
    if (activeView.value === "notes") await loadLeadPage(leadView.value);
    loadError.value = "";
  } catch (error) {
    loadError.value = error.message;
  } finally {
    if (!silent) loading.value = false;
  }
}

function opportunityQuery(type) {
  const isNote = type === "notes";
  const pagination = isNote ? notePagination : commentPagination;
  return {
    page: pagination.page,
    pageSize: pagination.pageSize,
    search: isNote ? noteSearch.value : commentSearch.value,
    taskId: isNote ? noteTaskFilter.value : commentTaskFilter.value,
    intent: isNote ? noteIntentFilter.value : commentIntentFilter.value,
    state: isNote ? noteStateFilter.value : commentStateFilter.value,
    days: (isNote ? noteTimeFilter.value : commentTimeFilter.value) === "all"
      ? undefined
      : Number(isNote ? noteTimeFilter.value : commentTimeFilter.value),
    sort: isNote ? noteSort.value : commentSort.value
  };
}

async function loadLeadPage(type = leadView.value) {
  const isNote = type === "notes";
  const pagination = isNote ? notePagination : commentPagination;
  pagination.loading = true;
  try {
    const result = isNote
      ? await api.notes(opportunityQuery("notes"))
      : await api.comments(opportunityQuery("comments"));
    if (result.page > result.totalPages) {
      pagination.page = result.totalPages;
      return;
    }
    if (isNote) {
      dashboard.notes = result.items;
      selectedNoteIds.value = new Set();
    } else {
      dashboard.comments = result.items;
      selectedCommentIds.value = new Set();
    }
    Object.assign(pagination, {
      page: result.page,
      pageSize: result.pageSize,
      total: result.total,
      totalPages: result.totalPages
    });
  } catch (error) {
    showToast(error.message, "error");
  } finally {
    pagination.loading = false;
  }
}

function scheduleLeadLoad(type) {
  const key = type === "notes" ? "note" : "comment";
  window.clearTimeout(key === "note" ? noteLoadTimer : commentLoadTimer);
  const timer = window.setTimeout(() => loadLeadPage(type), 250);
  if (key === "note") noteLoadTimer = timer;
  else commentLoadTimer = timer;
}

function setBusy(key, active) {
  const next = new Set(busyKeys.value);
  active ? next.add(key) : next.delete(key);
  busyKeys.value = next;
}

function isBusy(key) {
  return busyKeys.value.has(key);
}

function showToast(message, type = "success") {
  toast.message = message;
  toast.type = type;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => { toast.message = ""; }, 3_000);
}

function requestConfirmation({ title, description, confirmLabel = "确认", tone = "primary" }) {
  if (confirmationResolver) confirmationResolver(false);
  Object.assign(confirmation, { open: true, title, description, confirmLabel, tone });
  return new Promise((resolve) => { confirmationResolver = resolve; });
}

function resolveConfirmation(confirmed) {
  confirmation.open = false;
  const resolve = confirmationResolver;
  confirmationResolver = null;
  resolve?.(confirmed);
}

async function perform(key, action, successMessage) {
  if (isBusy(key)) return false;
  setBusy(key, true);
  try {
    await action();
    await loadDashboard(true);
    if (successMessage) showToast(successMessage);
    return true;
  } catch (error) {
    showToast(error.message, "error");
    return false;
  } finally {
    setBusy(key, false);
  }
}

async function openSession() {
  await perform("session-open", api.openSession, "登录窗口已打开");
}

async function closeSession() {
  await perform("session-close", api.closeSession, "浏览器已关闭");
}

async function sendSmsCode() {
  if (isBusy("sms-request")) return;
  setBusy("sms-request", true);
  try {
    const state = await api.requestSmsCode();
    Object.assign(dashboard.session, state);
    await loadDashboard(true);
    if (state.verificationRequired) {
      showToast("请先在浏览器完成安全验证", "error");
    } else {
      loginDialogOpen.value = true;
      showToast("验证码已发送");
    }
  } catch (error) {
    showToast(error.message, "error");
  } finally {
    setBusy("sms-request", false);
  }
}

async function verifySmsCode(code) {
  if (isBusy("sms-verify")) return;
  setBusy("sms-verify", true);
  try {
    await api.verifySmsCode(code);
    loginDialogOpen.value = false;
    await loadDashboard(true);
    showToast("账号登录成功");
  } catch (error) {
    showToast(error.message, "error");
  } finally {
    setBusy("sms-verify", false);
  }
}

async function saveCopyTemplate(payload) {
  const current = selectedCopyTemplate.value;
  const saved = await perform("template-save", async () => {
    if (current) await api.updateCopyTemplate(current.id, payload);
    else await api.createCopyTemplate(payload);
    copyTemplateDialogOpen.value = false;
    selectedCopyTemplate.value = null;
  }, current ? "文案已更新" : "文案已创建");
  if (saved) await navigateDraft("library");
}

function editCopyTemplate(template) {
  selectedCopyTemplate.value = template;
  copyTemplateDialogOpen.value = true;
}

async function deleteCopyTemplate(template) {
  if (!await requestConfirmation({
    title: "删除文案",
    description: `确认删除「${template.name}」？删除后无法恢复。`,
    confirmLabel: "删除",
    tone: "danger"
  })) return;
  await perform(`template-delete-${template.id}`, () => api.deleteCopyTemplate(template.id), "文案已删除");
}

async function createAccount(payload) {
  await perform("account-create", async () => {
    await api.createAccount(payload);
    accountDialogOpen.value = false;
  }, "账号已添加，请切换后完成登录");
}

async function activateAccount(account) {
  if (account.active) return;
  await perform(`account-activate-${account.id}`, () => api.activateAccount(account.id), `已切换到「${account.name}」`);
}

async function deleteAccount(account) {
  if (!await requestConfirmation({
    title: "删除账号配置",
    description: `确认删除「${account.name}」？浏览器登录资料不会自动删除。`,
    confirmLabel: "删除配置",
    tone: "danger"
  })) return;
  await perform(`account-delete-${account.id}`, () => api.deleteAccount(account.id), "账号配置已删除");
}

function operationPayload() {
  return {
    dailyPublishLimit: Number(operationForm.dailyPublishLimit),
    minIntervalMinutes: Number(operationForm.minIntervalMinutes),
    maxPerNote: Number(operationForm.maxPerNote),
    pauseAfterFailures: Number(operationForm.pauseAfterFailures),
    retentionDays: Number(operationForm.retentionDays),
    staleOpportunityDays: Number(operationForm.staleOpportunityDays),
    verifyAfterPublish: Boolean(operationForm.verifyAfterPublish)
  };
}

async function saveOperationSettings() {
  await perform("operation-save", () => api.saveOperationSettings(operationPayload()), "执行规则已保存");
}

async function cleanupData() {
  if (!await requestConfirmation({
    title: "清理过期数据",
    description: "将清理超过保留期限的运行记录和已跳过内容，登录资料不会受影响。",
    confirmLabel: "开始清理",
    tone: "danger"
  })) return;
  let result = null;
  const cleaned = await perform("data-cleanup", async () => {
    await api.saveOperationSettings(operationPayload());
    result = await api.cleanupData();
  });
  if (cleaned && result) {
    const total = Object.values(result).reduce((sum, value) => sum + Number(value || 0), 0);
    showToast(`已清理 ${total} 条过期数据`);
  }
}

async function createTask(payload) {
  await perform("task-create", async () => {
    await api.createTask(payload);
    taskDialogOpen.value = false;
    await navigateTo("tasks");
  }, "任务已创建");
}

async function openKeywordSuggestions(task) {
  if (dashboard.ai.status !== "ready") {
    showToast("请先在设置中配置并启用 AI 模型", "error");
    return;
  }
  keywordSuggestionTask.value = task;
  keywordSuggestionResult.value = null;
  setBusy("keyword-suggestions", true);
  try {
    keywordSuggestionResult.value = await api.keywordSuggestions(task.id);
  } catch (error) {
    showToast(error.message, "error");
    keywordSuggestionTask.value = null;
  } finally {
    setBusy("keyword-suggestions", false);
  }
}

async function applyKeywordSuggestions(keywords) {
  const task = keywordSuggestionTask.value;
  if (!task) return;
  const existing = String(task.query || "").split(/[、,，\r\n]+/u).map((item) => item.trim()).filter(Boolean);
  const next = [...new Set([...existing, ...keywords])].slice(0, 10);
  const applied = await perform("keyword-suggestions-apply", () => api.updateTask(task.id, { query: next.join("\n") }), `已加入 ${next.length - existing.length} 个关键词`);
  if (applied) keywordSuggestionTask.value = null;
}

async function runTask(task) {
  const completed = await perform(`task-run-${task.id}`, () => api.runTask(task.id), "采集完成");
  if (completed) await navigateLead("notes");
}

async function openTaskDetail(task) {
  taskDrawerOpen.value = true;
  selectedTaskDetail.value = { ...task, stats: { noteCount: task.noteCount }, runs: [] };
  setBusy(`task-detail-${task.id}`, true);
  try {
    selectedTaskDetail.value = await api.taskDetail(task.id);
  } catch (error) {
    showToast(error.message, "error");
    taskDrawerOpen.value = false;
  } finally {
    setBusy(`task-detail-${task.id}`, false);
  }
}

async function refreshSelectedTask() {
  if (!selectedTaskDetail.value) return;
  selectedTaskDetail.value = await api.taskDetail(selectedTaskDetail.value.id);
}

async function saveSelectedTask(changes) {
  const task = selectedTaskDetail.value;
  if (!task) return;
  const saved = await perform(`task-save-${task.id}`, () => api.updateTask(task.id, changes), "任务设置已保存");
  if (saved) {
    taskDrawerOpen.value = false;
    selectedTaskDetail.value = null;
  }
}

async function runSelectedTask() {
  const task = selectedTaskDetail.value;
  if (!task) return;
  const completed = await perform(`task-run-${task.id}`, () => api.runTask(task.id), "采集完成");
  if (completed) await refreshSelectedTask();
}

async function setSelectedTaskLifecycle(status) {
  const task = selectedTaskDetail.value;
  if (!task) return;
  const messages = { active: "任务已恢复", paused: "任务已暂停", archived: "任务已归档" };
  const changed = await perform(
    `task-lifecycle-${task.id}`,
    () => api.updateTaskLifecycle(task.id, status),
    messages[status]
  );
  if (changed) await refreshSelectedTask();
}

async function duplicateSelectedTask() {
  const task = selectedTaskDetail.value;
  if (!task) return;
  let duplicated = null;
  const completed = await perform(`task-duplicate-${task.id}`, async () => {
    duplicated = await api.duplicateTask(task.id);
  }, "任务已复制");
  if (completed && duplicated) await openTaskDetail(duplicated);
}

async function toggleSelectedTaskArchive() {
  const task = selectedTaskDetail.value;
  if (!task) return;
  if (task.lifecycleStatus === "archived") {
    await setSelectedTaskLifecycle("active");
    return;
  }
  if (!await requestConfirmation({
    title: "归档采集任务",
    description: `确认归档「${task.name}」？任务将停止执行，历史数据会继续保留。`,
    confirmLabel: "归档任务",
    tone: "danger"
  })) return;
  await setSelectedTaskLifecycle("archived");
}

function openSelectedTaskNotes() {
  if (!selectedTaskDetail.value) return;
  noteTaskFilter.value = selectedTaskDetail.value.id;
  taskDrawerOpen.value = false;
  navigateLead("notes");
}

function openSelectedTaskComments() {
  if (!selectedTaskDetail.value) return;
  commentTaskFilter.value = selectedTaskDetail.value.id;
  taskDrawerOpen.value = false;
  navigateLead("comments");
}

function taskBadgeStatus(task) {
  return task.lifecycleStatus === "active" ? task.status : task.lifecycleStatus;
}

function aiModeLabel(mode) {
  return ({
    inherit: "继承全局",
    ai_fallback: "AI + 规则",
    rules: "本地规则",
    off: "不分析"
  })[mode] || "继承全局";
}

async function saveDraft(payload) {
  if (!selectedDraft.value) return;
  const draft = selectedDraft.value;
  await perform(`draft-${draft.id}`, async () => {
    await api.updateDraft(draft.id, payload);
    selectedDraft.value = null;
  }, "待发布文案已保存");
}

async function regenerateDraft(draft) {
  await perform(
    `draft-regenerate-${draft.id}`,
    () => api.regenerateDraft(draft.id),
    "已按当前任务配置重新生成"
  );
}

async function sendDraft(draft) {
  const destination = draft.targetType === "comment" ? `回复 ${draft.authorName}` : `发布到「${draft.noteTitle}」`;
  const riskText = draft.riskReasons?.length ? `\n\n风险提示：${draft.riskReasons.join("；")}` : "";
  if (!await requestConfirmation({
    title: draft.targetType === "comment" ? "发布用户回复" : "发布帖子评论",
    description: `确认${destination}？${riskText}`,
    confirmLabel: draft.targetType === "comment" ? "确认回复" : "确认发布"
  })) return;
  const published = await perform(
    `draft-${draft.id}`,
    () => api.sendDraft(draft.id),
    draft.targetType === "comment" ? "用户回复已发布" : "评论已发布"
  );
  if (published) await focusNextDraft();
}

async function openNote(url, key, target = null) {
  await perform(
    `note-open-${key}`,
    () => api.openNote(url, target || {}),
    target?.targetCommentId ? "已在运营浏览器定位原评论" : "已在运营浏览器打开帖子"
  );
}

async function goToDraft(note) {
  const status = note.draftStatus === "failed" ? "active" : note.draftStatus || "active";
  draftStatus.value = status;
  await navigateDraft("queue");
  await nextTick();
  document.getElementById(`draft-${note.id}`)?.scrollIntoView({ block: "center", behavior: "smooth" });
}

async function createNoteDraft(note) {
  if (isBusy(`note-draft-${note.id}`)) return;
  setBusy(`note-draft-${note.id}`, true);
  try {
    await api.createDraft(note.id);
    await loadDashboard(true);
    showToast("评论已加入发布队列");
    await goToDraft({ ...note, draftStatus: "ready" });
  } catch (error) {
    showToast(error.message, "error");
  } finally {
    setBusy(`note-draft-${note.id}`, false);
  }
}

async function createCommentDraft(comment) {
  if (isBusy(`comment-draft-${comment.id}`)) return;
  setBusy(`comment-draft-${comment.id}`, true);
  try {
    await api.createCommentDraft(comment.id);
    await loadDashboard(true);
    showToast("用户回复已加入发布队列");
    await goToDraft({ ...comment, draftStatus: "ready" });
  } catch (error) {
    showToast(error.message, "error");
  } finally {
    setBusy(`comment-draft-${comment.id}`, false);
  }
}

function openSkipDialog(type, item) {
  skipTarget.value = { type, item };
}

async function saveSkipReason(reason) {
  if (!skipTarget.value) return;
  const { type, item } = skipTarget.value;
  const skipped = await perform("opportunity-skip", () => (
    type === "note" ? api.dismissNote(item.id, reason) : api.dismissComment(item.id, reason)
  ), "已跳过这条内容");
  if (skipped) skipTarget.value = null;
}

async function restoreOpportunity(type, item) {
  await perform(`opportunity-restore-${item.id}`, () => (
    type === "note" ? api.restoreNote(item.id) : api.restoreComment(item.id)
  ), "评论机会已恢复");
}

function updateSelection(selection, id, selected) {
  const next = new Set(selection.value);
  if (selected) next.add(id);
  else next.delete(id);
  selection.value = next;
}

function isLeadSelected(id) {
  return selectedLeadIds.value.has(id);
}

function toggleLeadSelection(id, selected) {
  updateSelection(leadView.value === "notes" ? selectedNoteIds : selectedCommentIds, id, selected);
}

function toggleAllLeadSelection(selected) {
  const selection = leadView.value === "notes" ? selectedNoteIds : selectedCommentIds;
  const next = new Set(selection.value);
  for (const item of currentLeadItems.value) {
    if (selected) next.add(item.id);
    else next.delete(item.id);
  }
  selection.value = next;
}

async function batchGenerateLeadDrafts() {
  const ids = draftableLeadItems.value
    .filter((item) => selectedLeadIds.value.has(item.id))
    .map((item) => item.id);
  if (!ids.length || isBusy("lead-batch")) return;
  setBusy("lead-batch", true);
  try {
    const result = leadView.value === "notes"
      ? await api.createDraftsBatch(ids)
      : await api.createCommentDraftsBatch(ids);
    if (leadView.value === "notes") selectedNoteIds.value = new Set();
    else selectedCommentIds.value = new Set();
    await loadDashboard(true);
    showToast(`已生成 ${result.created} 条草稿${result.existing ? `，跳过 ${result.existing} 条已有草稿` : ""}`);
  } catch (error) {
    showToast(error.message, "error");
  } finally {
    setBusy("lead-batch", false);
  }
}

async function deleteOpportunity(type, item) {
  const label = type === "note" ? `帖子「${item.title}」及其关联评论和未发布文案` : `评论「${item.content.slice(0, 28)}」及其未发布文案`;
  if (!await requestConfirmation({
    title: "永久删除线索",
    description: `将永久删除${label}，并阻止它再次进入采集结果。`,
    confirmLabel: "永久删除",
    tone: "danger"
  })) return;
  const deleted = await perform(`opportunity-delete-${item.id}`, () => (
    type === "note" ? api.deleteNote(item.id) : api.deleteComment(item.id)
  ), "线索已永久删除");
  if (deleted) await loadLeadPage(type === "note" ? "notes" : "comments");
}

async function batchDeleteLeadItems() {
  const ids = currentLeadItems.value
    .filter((item) => selectedLeadIds.value.has(item.id))
    .map((item) => item.id);
  if (!ids.length || !await requestConfirmation({
    title: "批量永久删除",
    description: `将永久删除选中的 ${ids.length} 条线索及其关联的未发布文案，并阻止这些内容再次进入采集结果。`,
    confirmLabel: `删除 ${ids.length} 条`,
    tone: "danger"
  })) return;
  setBusy("lead-delete-batch", true);
  try {
    const result = leadView.value === "notes"
      ? await api.deleteNotesBatch(ids)
      : await api.deleteCommentsBatch(ids);
    if (leadView.value === "notes") selectedNoteIds.value = new Set();
    else selectedCommentIds.value = new Set();
    await loadDashboard(true);
    showToast(`已删除 ${result.deleted} 条${result.blocked.length ? `，${result.blocked.length} 条因存在发布记录未删除` : ""}`);
  } catch (error) {
    showToast(error.message, "error");
  } finally {
    setBusy("lead-delete-batch", false);
  }
}

function toggleDraftSelection(id, selected) {
  updateSelection(selectedDraftIds, id, selected);
}

function toggleAllDraftSelection(selected) {
  const next = new Set(selectedDraftIds.value);
  for (const draft of selectableDrafts.value) {
    if (selected) next.add(draft.id);
    else next.delete(draft.id);
  }
  selectedDraftIds.value = next;
}

async function batchDeleteDrafts() {
  const ids = selectableDrafts.value
    .filter((draft) => selectedDraftIds.value.has(draft.id))
    .map((draft) => draft.id);
  if (!ids.length || isBusy("draft-batch")) return;
  if (!await requestConfirmation({
    title: "批量删除待发布文案",
    description: `确认删除选中的 ${ids.length} 条待发布文案？`,
    confirmLabel: `删除 ${ids.length} 条`,
    tone: "danger"
  })) return;
  setBusy("draft-batch", true);
  try {
    const result = await api.deleteDraftsBatch(ids);
    selectedDraftIds.value = new Set();
    await loadDashboard(true);
    showToast(`已删除 ${result.deleted} 条文案`);
  } catch (error) {
    showToast(error.message, "error");
  } finally {
    setBusy("draft-batch", false);
  }
}

async function deleteDraft(draft) {
  if (!await requestConfirmation({
    title: "删除待发布文案",
    description: "确认删除这条待发布文案？删除后可返回线索中心重新生成。",
    confirmLabel: "删除",
    tone: "danger"
  })) return;
  await perform(`draft-delete-${draft.id}`, () => api.deleteDraft(draft.id), "待发布文案已删除");
}

async function openPublishBatch() {
  if (!selectedReadyDraftIds.value.length || isBusy("publish-batch-preview")) return;
  setBusy("publish-batch-preview", true);
  try {
    publishBatchPreview.value = await api.previewPublishBatch(selectedReadyDraftIds.value);
    publishBatchDialogOpen.value = true;
  } catch (error) {
    showToast(error.message, "error");
  } finally {
    setBusy("publish-batch-preview", false);
  }
}

async function startPublishBatch() {
  if (!publishBatchPreview.value?.eligibleIds?.length) return;
  const started = await perform("publish-batch-start", async () => {
    await api.createPublishBatch(publishBatchPreview.value.eligibleIds);
    publishBatchDialogOpen.value = false;
    publishBatchPreview.value = null;
    selectedDraftIds.value = new Set();
  }, "自动发布任务已启动");
  if (started) await loadDashboard(true);
}

async function controlPublishBatch(action) {
  const batch = currentPublishBatch.value;
  if (!batch) return;
  if (action === "cancel" && !await requestConfirmation({
    title: "停止自动发布",
    description: "当前正在处理的内容完成后停止，队列中尚未处理的文案将标记为已跳过。",
    confirmLabel: "停止发布",
    tone: "danger"
  })) return;
  const actions = {
    pause: api.pausePublishBatch,
    resume: api.resumePublishBatch,
    cancel: api.cancelPublishBatch
  };
  const messages = { pause: "自动发布已暂停", resume: "自动发布已继续", cancel: "自动发布已停止" };
  await perform(`publish-batch-${action}`, () => actions[action](batch.id), messages[action]);
}

async function retryDraft(draft) {
  await perform(`draft-${draft.id}`, () => api.retryDraft(draft.id), "已恢复到待发布流程");
}

async function verifyDraft(draft) {
  await perform(`draft-verify-${draft.id}`, () => api.verifyDraft(draft.id), "发布结果已检查");
}

async function focusNextDraft() {
  draftStatus.value = "active";
  await navigateDraft("queue");
  await nextTick();
  const draft = nextActionDraft.value;
  if (!draft) {
    showToast("当前没有待处理评论");
    return;
  }
  document.getElementById(`draft-${draft.commentDbId || draft.noteDbId}`)?.scrollIntoView({ block: "center", behavior: "smooth" });
}

function intentLabel(category) {
  return ({
    need: "明确需求",
    inquiry: "咨询比较",
    problem: "遇到问题",
    solved: "已经解决",
    peer_promo: "同行推广",
    irrelevant: "无关",
    risk: "不适合互动"
  })[category] || "未分类";
}

function coverSource(url) {
  if (docsDemoMode.value) return url || "";
  return url ? `/api/media?url=${encodeURIComponent(url)}` : "";
}

function formatPublished(value, text) {
  return value ? formatDate(value) : text || "时间未知";
}

function goToStep(view, status = "") {
  if (status) draftStatus.value = status;
  return navigateTo(view);
}

function formatDate(value, withTime = true) {
  if (!value) return "未执行";
  const options = withTime
    ? { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }
    : { year: "numeric", month: "2-digit", day: "2-digit" };
  return new Intl.DateTimeFormat("zh-CN", options).format(new Date(value));
}

function formatSchedule(minutes) {
  if (!minutes) return "手动执行";
  if (minutes < 60) return `每 ${minutes} 分钟`;
  if (minutes === 1440) return "每天";
  return `每 ${minutes / 60} 小时`;
}

function formatDuration(run) {
  if (!run.finishedAt) return "执行中";
  const seconds = Math.max(1, Math.round((new Date(run.finishedAt) - new Date(run.startedAt)) / 1000));
  return seconds < 60 ? `${seconds} 秒` : `${Math.floor(seconds / 60)} 分 ${seconds % 60} 秒`;
}

function formatError(error) {
  return String(error || "").split(/\r?\n/, 1)[0].trim().slice(0, 180);
}

watch(leadView, (view) => {
  if (activeView.value === "notes") scheduleLeadLoad(view);
});

watch(
  [noteSearch, noteTaskFilter, noteIntentFilter, noteTimeFilter, noteStateFilter, noteSort],
  () => {
    if (notePagination.page !== 1) notePagination.page = 1;
    else if (activeView.value === "notes" && leadView.value === "notes") scheduleLeadLoad("notes");
  }
);
watch(
  [commentSearch, commentTaskFilter, commentIntentFilter, commentTimeFilter, commentStateFilter, commentSort],
  () => {
    if (commentPagination.page !== 1) commentPagination.page = 1;
    else if (activeView.value === "notes" && leadView.value === "comments") scheduleLeadLoad("comments");
  }
);
watch(() => notePagination.page, () => {
  if (activeView.value === "notes" && leadView.value === "notes") scheduleLeadLoad("notes");
});
watch(() => commentPagination.page, () => {
  if (activeView.value === "notes" && leadView.value === "comments") scheduleLeadLoad("comments");
});
watch(() => notePagination.pageSize, () => {
  if (notePagination.page !== 1) notePagination.page = 1;
  else scheduleLeadLoad("notes");
});
watch(() => commentPagination.pageSize, () => {
  if (commentPagination.page !== 1) commentPagination.page = 1;
  else scheduleLeadLoad("comments");
});

onMounted(async () => {
  await loadDashboard();
  sessionTimer = window.setInterval(() => loadDashboard(true), 8_000);
});

onBeforeUnmount(() => {
  window.clearInterval(sessionTimer);
  window.clearTimeout(toastTimer);
  window.clearTimeout(noteLoadTimer);
  window.clearTimeout(commentLoadTimer);
  if (confirmationResolver) resolveConfirmation(false);
});
</script>

<template>
  <div class="app-shell">
    <div v-if="docsDemoMode" class="docs-demo-badge">演示数据</div>
    <aside class="sidebar">
      <div class="brand">
        <span class="brand__mark"><BookOpenCheck :size="23" :stroke-width="2" /></span>
        <div>
          <strong>红薯工作台</strong>
          <span>内容运营</span>
        </div>
      </div>

      <nav class="nav-list" aria-label="主导航">
        <button
          v-for="item in navigation"
          :key="item.id"
          type="button"
          :class="['nav-item', { active: activeView === item.id }]"
          @click="navigateTo(item.id)"
        >
          <component :is="item.icon" :size="19" :stroke-width="1.8" />
          <span>{{ item.label }}</span>
          <span v-if="item.id === 'drafts' && dashboard.stats.pendingDraftCount" class="nav-item__count">
            {{ dashboard.stats.pendingDraftCount }}
          </span>
        </button>
      </nav>

      <div class="sidebar__session">
        <div class="sidebar__session-title">
          <span :class="['connection-dot', `connection-dot--${dashboard.session.status}`]"></span>
          <strong>{{ dashboard.session.status === "ready" ? "账号已连接" : "账号未连接" }}</strong>
        </div>
        <button v-if="dashboard.session.status !== 'ready'" type="button" @click="openSession">打开登录</button>
        <button v-else type="button" @click="navigateTo('settings')">查看账号</button>
      </div>
    </aside>

    <div class="app-main">
      <header class="topbar">
        <div>
          <h1>{{ currentPageTitle }}</h1>
          <span>{{ formatDate(new Date().toISOString(), false) }}</span>
        </div>
        <div class="topbar__actions">
          <button
            class="icon-button icon-button--bordered"
            type="button"
            title="刷新"
            aria-label="刷新"
            :disabled="loading"
            @click="loadDashboard()"
          >
            <RefreshCw :size="18" />
          </button>
          <button class="button button--primary" type="button" @click="taskDialogOpen = true">
            <Plus :size="18" />
            新建任务
          </button>
        </div>
      </header>

      <main class="content">
        <div v-if="loading" class="loading-layout" aria-label="加载中">
          <div class="skeleton skeleton--banner"></div>
          <div class="skeleton-row">
            <div v-for="item in 4" :key="item" class="skeleton skeleton--metric"></div>
          </div>
          <div class="skeleton skeleton--panel"></div>
        </div>

        <section v-else-if="loadError" class="error-state">
          <strong>无法打开工作台</strong>
          <p>{{ loadError }}</p>
          <button class="button button--primary" type="button" @click="loadDashboard()">重新加载</button>
        </section>

        <template v-else>
          <section v-if="activeView === 'overview'" class="page-stack">
            <div class="connection-band">
              <div class="connection-band__identity">
                <span :class="['connection-symbol', `connection-symbol--${dashboard.session.status}`]">
                  <Globe2 :size="25" :stroke-width="1.8" />
                </span>
                <div>
                  <div class="section-title-line">
                    <h2>小红书账号</h2>
                    <StatusBadge :status="dashboard.session.status" />
                  </div>
                  <p>{{ dashboard.session.message }}</p>
                </div>
              </div>
              <div class="connection-band__actions">
                <button
                  v-if="dashboard.session.status === 'idle' || dashboard.session.status === 'error'"
                  class="button button--primary"
                  type="button"
                  :disabled="isBusy('session-open')"
                  @click="openSession"
                >
                  {{ isBusy("session-open") ? "打开中" : "打开登录" }}
                </button>
                <button
                  v-else-if="dashboard.session.status === 'awaiting_login' && dashboard.session.phoneConfigured"
                  class="button button--primary"
                  type="button"
                  :disabled="isBusy('sms-request') || dashboard.session.verificationRequired"
                  @click="sendSmsCode"
                >
                  {{ isBusy("sms-request") ? "发送中" : dashboard.session.smsRequested ? "重新发送" : "发送验证码" }}
                </button>
                <button v-else class="button button--secondary" type="button" @click="navigateTo('tasks')">开始采集</button>
              </div>
            </div>

            <nav class="workflow-band" aria-label="运营流程">
              <button type="button" @click="goToStep('tasks')">
                <span class="workflow-band__index">1</span>
                <span><strong>采集任务</strong><small>{{ dashboard.stats.taskCount }} 个任务</small></span>
                <ChevronRight :size="18" />
              </button>
              <button type="button" @click="goToStep('notes')">
                <span class="workflow-band__index">2</span>
                <span><strong>筛选线索</strong><small>{{ highIntentCount }} 条高回复价值</small></span>
                <ChevronRight :size="18" />
              </button>
              <button type="button" @click="goToStep('drafts', 'ready')">
                <span class="workflow-band__index">3</span>
                <span><strong>整理文案</strong><small>{{ reviewCount }} 条待发布</small></span>
                <ChevronRight :size="18" />
              </button>
              <button type="button" @click="goToStep('drafts', 'publishing')">
                <span class="workflow-band__index">4</span>
                <span><strong>自动发布</strong><small>{{ publishingCount }} 条发布中</small></span>
                <ChevronRight :size="18" />
              </button>
            </nav>

            <section class="overview-summary" aria-labelledby="overview-summary-title">
              <header class="overview-summary__header">
                <div class="panel-title-help">
                  <h2 id="overview-summary-title">数据概况</h2>
                  <button class="help-button" type="button" title="查看数据说明" aria-label="查看数据说明" @click="settingsHelp = settingsHelpTopics.data"><CircleHelp :size="17" /></button>
                </div>
                <span>累计与今日</span>
              </header>
              <div class="overview-summary__primary">
                <article>
                  <span>内容线索</span>
                  <strong>{{ (dashboard.stats.noteCount || 0) + (dashboard.stats.commentCount || 0) }}</strong>
                  <small>帖子 {{ dashboard.stats.noteCount || 0 }} · 评论 {{ dashboard.stats.commentCount || 0 }}</small>
                </article>
                <article>
                  <span>高回复价值</span>
                  <strong>{{ highIntentCount }}</strong>
                  <small>达到任务回复价值阈值</small>
                </article>
                <article>
                  <span>待处理评论</span>
                  <strong>{{ dashboard.stats.pendingDraftCount || 0 }}</strong>
                  <small>待发布、发布中及失败</small>
                </article>
                <article class="overview-summary__quality">
                  <span>发布可见率</span>
                  <strong>{{ dashboard.stats.publicationVisibleRate || 0 }}%</strong>
                  <progress :value="dashboard.stats.publicationVisibleRate || 0" max="100">{{ dashboard.stats.publicationVisibleRate || 0 }}%</progress>
                  <small>{{ dashboard.stats.visiblePublishedCount || 0 }} 条已确认显示</small>
                </article>
              </div>
              <footer class="overview-summary__secondary">
                <span>运营明细</span>
                <dl>
                  <div><dt>采集任务</dt><dd>{{ dashboard.stats.taskCount || 0 }}</dd></div>
                  <div><dt>今日新增</dt><dd>{{ dashboard.stats.todayOpportunityCount || 0 }}</dd></div>
                  <div><dt>今日发布</dt><dd>{{ dashboard.stats.todayPublishedCount || 0 }}</dd></div>
                  <div><dt>累计发布</dt><dd>{{ dashboard.stats.publishedCount || 0 }}</dd></div>
                  <div><dt>确认显示</dt><dd>{{ dashboard.stats.visiblePublishedCount || 0 }}</dd></div>
                  <div><dt>已跳过</dt><dd>{{ dashboard.stats.skippedCount || 0 }}</dd></div>
                  <div><dt>高风险待确认</dt><dd>{{ dashboard.stats.riskDraftCount || 0 }}</dd></div>
                  <div><dt>平均处理</dt><dd>{{ dashboard.stats.averageProcessingMinutes || 0 }} 分钟</dd></div>
                </dl>
              </footer>
            </section>

            <div class="overview-grid">
              <section class="business-panel">
                <header class="panel-header">
                  <h2>最近任务</h2>
                  <button class="text-button" type="button" @click="navigateTo('tasks')">全部任务</button>
                </header>
                <div v-if="recentTasks.length" class="compact-list">
                  <div v-for="task in recentTasks" :key="task.id" class="compact-row">
                    <span class="row-icon"><Hash v-if="task.source === 'keyword'" :size="18" /><Link2 v-else :size="18" /></span>
                    <div class="compact-row__main">
                      <strong>{{ task.name }}</strong>
                      <span>{{ task.noteCount }} 条帖子 · {{ formatDate(task.lastRunAt || task.createdAt) }}</span>
                    </div>
                    <StatusBadge :status="taskBadgeStatus(task)" />
                  </div>
                </div>
                <EmptyState v-else title="暂无采集任务" action-label="新建任务" @action="taskDialogOpen = true" />
              </section>

              <section class="business-panel audit-panel">
                <header class="panel-header"><h2>最近记录</h2></header>
                <div v-if="dashboard.auditLogs.length" class="audit-list">
                  <div v-for="log in dashboard.auditLogs.slice(0, 7)" :key="log.id" class="audit-row">
                    <span class="audit-row__line"></span>
                    <div>
                      <strong>{{ log.message }}</strong>
                      <span>{{ formatDate(log.createdAt) }}</span>
                    </div>
                  </div>
                </div>
                <EmptyState v-else title="暂无操作记录" />
              </section>
            </div>

            <section class="business-panel">
              <header class="panel-header">
                <h2>待处理评论</h2>
                <button class="text-button" type="button" @click="navigateDraft('queue')">进入队列</button>
              </header>
              <div v-if="activeDrafts.length" class="draft-preview-list">
                <article v-for="draft in activeDrafts" :key="draft.id" class="draft-preview">
                  <div>
                    <strong>{{ draft.noteTitle }}</strong>
                    <p>{{ draft.content }}</p>
                  </div>
                  <StatusBadge :status="draft.status" />
                </article>
              </div>
              <EmptyState v-else title="暂无待处理评论" />
            </section>
          </section>

          <section v-else-if="activeView === 'tasks'" class="page-stack">
            <div v-if="dashboard.ai.status !== 'ready'" class="ai-feature-notice" role="status">
              <Bot :size="18" />
              <span>关键词建议由 AI 生成，配置并启用模型后才可使用。</span>
              <button class="text-button" type="button" @click="navigateTo('settings')">配置 AI</button>
            </div>
            <div class="tool-panel">
              <label class="search-box">
                <Search :size="18" aria-hidden="true" />
                <input v-model="taskSearch" placeholder="搜索任务" aria-label="搜索任务" />
              </label>
              <div class="filter-tabs" aria-label="任务状态">
                <button v-for="item in [['all','全部'],['active','已启用'],['paused','已暂停'],['failed','失败'],['archived','已归档']]" :key="item[0]" type="button" :class="{ active: taskStatus === item[0] }" @click="taskStatus = item[0]">
                  {{ item[1] }}
                </button>
              </div>
            </div>

            <section class="business-panel list-panel">
              <div v-if="filteredTasks.length" class="task-list">
                <article v-for="task in filteredTasks" :key="task.id" class="task-row" @dblclick="openTaskDetail(task)">
                  <div class="task-row__identity">
                    <span class="row-icon row-icon--large"><Hash v-if="task.source === 'keyword'" :size="20" /><Link2 v-else :size="20" /></span>
                    <div>
                      <div class="section-title-line">
                        <h3>{{ task.name }}</h3>
                        <StatusBadge :status="taskBadgeStatus(task)" />
                      </div>
                      <p>
                        {{ task.source === "keyword" ? task.query : `${task.urls.length} 篇指定帖子` }}
                        · {{ task.scheduleIntervalMinutes ? formatSchedule(task.scheduleIntervalMinutes) : "手动执行" }}
                        · {{ aiModeLabel(task.aiMode) }}
                      </p>
                    </div>
                  </div>
                  <div class="task-row__data">
                    <span><b>{{ task.noteCount }}/{{ task.maxNotes }}</b> 帖子</span>
                    <span><b>{{ task.commentCount }}</b> 用户评论</span>
                    <span>{{ formatDate(task.lastRunAt) }}</span>
                  </div>
                  <p v-if="task.error" class="row-error">{{ formatError(task.error) }}</p>
                  <div class="row-actions">
                    <span v-if="task.source === 'keyword'" :title="dashboard.ai.status === 'ready' ? '使用 AI 生成同主题关键词' : '请先在设置中配置并启用 AI 模型'">
                      <button class="text-button text-button--muted" type="button" :disabled="dashboard.ai.status !== 'ready' || isBusy('keyword-suggestions')" @click="openKeywordSuggestions(task)">关键词建议</button>
                    </span>
                    <button class="text-button text-button--muted" type="button" @click="openTaskDetail(task)">查看</button>
                    <button class="button button--secondary button--compact" type="button" :disabled="dashboard.session.status !== 'ready' || task.status === 'running' || task.lifecycleStatus !== 'active' || isBusy(`task-run-${task.id}`)" @click="runTask(task)">
                      <Play :size="15" />
                      {{ isBusy(`task-run-${task.id}`) ? "执行中" : "执行" }}
                    </button>
                  </div>
                </article>
              </div>
              <EmptyState v-else :title="dashboard.tasks.length ? '无匹配任务' : '暂无采集任务'" :action-label="dashboard.tasks.length ? '' : '新建任务'" @action="taskDialogOpen = true" />
            </section>
          </section>

          <section v-else-if="activeView === 'runs'" class="page-stack">
            <div class="tool-panel tool-panel--single">
              <div class="filter-tabs" aria-label="运行状态">
                <button v-for="item in [['all','全部'],['running','执行中'],['completed','已完成'],['failed','失败']]" :key="item[0]" type="button" :class="{ active: runStatus === item[0] }" @click="runStatus = item[0]">
                  {{ item[1] }}
                </button>
              </div>
              <span class="result-count">{{ filteredRuns.length }} 次</span>
            </div>

            <section class="business-panel list-panel">
              <div v-if="filteredRuns.length" class="run-list">
                <article v-for="run in filteredRuns" :key="run.id" class="run-row">
                  <div class="run-row__main">
                    <div class="section-title-line">
                      <h3>{{ run.taskName }}</h3>
                      <StatusBadge :status="run.status" />
                    </div>
                    <p>{{ run.triggerType === "scheduled" ? "定时执行" : "手动执行" }} · {{ formatDate(run.startedAt) }} · {{ formatDuration(run) }}</p>
                    <p v-if="run.error" class="row-error">{{ formatError(run.error) }}</p>
                  </div>
                  <div class="run-row__data">
                    <span><b>{{ run.notesRead }}</b> 读取</span>
                    <span><b>{{ run.newNotes }}</b> 新加入任务</span>
                    <span><b>{{ run.highIntentNotes }}</b> 高回复价值</span>
                    <span><b>{{ run.aiAnalyzed }}</b> AI 分析</span>
                    <span><b>{{ run.draftsCreated }}</b> 帖子草稿</span>
                    <span><b>{{ run.commentsRead }}</b> 评论</span>
                    <span><b>{{ run.highIntentComments }}</b> 评论高价值</span>
                    <span><b>{{ run.replyDraftsCreated }}</b> 回复草稿</span>
                  </div>
                </article>
              </div>
              <EmptyState v-else title="暂无运行记录" action-label="查看任务" @action="navigateTo('tasks')" />
            </section>

            <section class="business-panel keyword-panel">
              <header class="panel-header"><h2>关键词效果</h2><span class="result-count">{{ dashboard.keywordStats.length }} 个关键词</span></header>
              <div v-if="dashboard.keywordStats.length" class="keyword-table">
                <div class="keyword-table__head"><span>关键词</span><span>任务</span><span>命中</span><span>新增</span><span>高回复价值</span><span>重复</span><span>有效率</span></div>
                <div v-for="item in dashboard.keywordStats" :key="`${item.taskId}-${item.keyword}`" class="keyword-table__row">
                  <strong>{{ item.keyword }}</strong><span>{{ item.taskName }}</span><span>{{ item.foundCount }}</span><span>{{ item.newCount }}</span><span>{{ item.valuableCount }}</span><span>{{ item.duplicateCount }}</span><span>{{ item.valueRate }}%</span>
                </div>
              </div>
              <EmptyState v-else title="运行关键词任务后显示效果数据" />
            </section>
          </section>

          <section v-else-if="activeView === 'notes'" class="page-stack">
            <div class="tool-panel tool-panel--single">
              <div class="filter-tabs" aria-label="线索类型">
                <button type="button" :class="{ active: leadView === 'notes' }" @click="navigateLead('notes')">帖子线索 {{ dashboard.stats.noteCount || 0 }}</button>
                <button type="button" :class="{ active: leadView === 'comments' }" @click="navigateLead('comments')">评论线索 {{ dashboard.stats.commentCount || 0 }}</button>
              </div>
              <span class="result-count">筛选结果 {{ leadView === 'notes' ? notePagination.total : commentPagination.total }} 条</span>
            </div>

            <div class="tool-panel tool-panel--single">
              <div v-if="leadView === 'notes'" class="tool-panel__group note-filters">
                <label class="search-box">
                  <Search :size="18" aria-hidden="true" />
                  <input v-model="noteSearch" placeholder="搜索标题、作者或任务" aria-label="搜索帖子" />
                </label>
                <label class="filter-select">
                  <span>任务</span>
                  <select v-model="noteTaskFilter">
                    <option value="all">全部任务</option>
                    <option v-for="task in dashboard.tasks.filter((item) => item.lifecycleStatus !== 'archived')" :key="task.id" :value="task.id">{{ task.name }}</option>
                  </select>
                </label>
                <label class="filter-select">
                  <span>时间</span>
                  <select v-model="noteTimeFilter">
                    <option value="all">全部时间</option>
                    <option value="1">24 小时内</option>
                    <option value="3">近 3 天</option>
                    <option value="7">近 7 天</option>
                    <option value="30">近 30 天</option>
                  </select>
                </label>
                <label class="filter-select">
                  <span>回复价值</span>
                  <select v-model="noteIntentFilter">
                    <option value="all">全部分类</option>
                    <option value="high">高回复价值</option>
                    <option value="need">明确需求</option>
                    <option value="inquiry">咨询比较</option>
                    <option value="solved">已经解决</option>
                    <option value="peer_promo">同行推广</option>
                    <option value="irrelevant">无关</option>
                  </select>
                </label>
                <label class="filter-select"><span>状态</span><select v-model="noteStateFilter"><option value="active">待处理</option><option value="skipped">已跳过</option><option value="all">全部</option></select></label>
                <label class="filter-select"><span>排序</span><select v-model="noteSort"><option value="value">回复价值</option><option value="newest">发布时间</option><option value="engagement">互动量</option></select></label>
              </div>
              <div v-else class="tool-panel__group comment-filters">
                <label class="search-box">
                  <Search :size="18" aria-hidden="true" />
                  <input v-model="commentSearch" placeholder="搜索评论、用户或帖子" aria-label="搜索评论" />
                </label>
                <label class="filter-select">
                  <span>任务</span>
                  <select v-model="commentTaskFilter">
                    <option value="all">全部任务</option>
                    <option v-for="task in dashboard.tasks.filter((item) => item.lifecycleStatus !== 'archived')" :key="task.id" :value="task.id">{{ task.name }}</option>
                  </select>
                </label>
                <label class="filter-select">
                  <span>时间</span>
                  <select v-model="commentTimeFilter">
                    <option value="all">全部时间</option>
                    <option value="1">24 小时内</option>
                    <option value="3">近 3 天</option>
                    <option value="7">近 7 天</option>
                    <option value="30">近 30 天</option>
                  </select>
                </label>
                <label class="filter-select">
                  <span>回复价值</span>
                  <select v-model="commentIntentFilter">
                    <option value="all">全部分类</option>
                    <option value="high">高回复价值</option>
                    <option value="need">明确需求</option>
                    <option value="inquiry">咨询比较</option>
                    <option value="problem">遇到问题</option>
                    <option value="solved">已经解决</option>
                    <option value="peer_promo">同行推广</option>
                    <option value="irrelevant">无关</option>
                  </select>
                </label>
                <label class="filter-select"><span>状态</span><select v-model="commentStateFilter"><option value="active">待处理</option><option value="skipped">已跳过</option><option value="all">全部</option></select></label>
                <label class="filter-select"><span>排序</span><select v-model="commentSort"><option value="value">回复价值</option><option value="newest">评论时间</option><option value="engagement">互动量</option></select></label>
              </div>
              <div v-if="currentLeadItems.length" class="bulk-actions">
                <label class="bulk-check">
                  <input type="checkbox" :checked="allSelectableLeadsSelected" @change="toggleAllLeadSelection($event.target.checked)" />
                  <span>全选本页</span>
                </label>
                <button v-if="selectedDraftableLeadCount" class="button button--primary button--small" type="button" :disabled="isBusy('lead-batch')" @click="batchGenerateLeadDrafts">
                  <ListChecks :size="15" />{{ isBusy('lead-batch') ? '生成中' : `加入队列 ${selectedDraftableLeadCount} 条` }}
                </button>
                <button v-if="selectedLeadCount" class="button button--danger button--small" type="button" :disabled="isBusy('lead-delete-batch')" @click="batchDeleteLeadItems"><Trash2 :size="15" />删除 {{ selectedLeadCount }} 条</button>
              </div>
            </div>

            <section class="business-panel list-panel" :aria-busy="leadView === 'notes' ? notePagination.loading : commentPagination.loading">
              <div v-if="leadView === 'notes' && filteredNotes.length" class="note-list">
                <article v-for="note in filteredNotes" :key="note.id" class="note-row">
                  <label class="selection-cell" :title="note.draftStatus ? '已有草稿' : note.dismissedAt ? '已跳过' : '选择帖子'">
                    <input type="checkbox" :checked="isLeadSelected(note.id)" @change="toggleLeadSelection(note.id, $event.target.checked)" />
                  </label>
                  <div class="note-cover">
                    <img v-if="note.coverUrl" :src="coverSource(note.coverUrl)" :alt="`${note.title}封面`" loading="lazy" referrerpolicy="no-referrer" />
                    <FileText v-else :size="22" aria-hidden="true" />
                  </div>
                  <div class="note-row__main">
                    <strong>{{ note.title }}</strong>
                    <div class="note-row__meta">
                      <span>{{ note.authorName }}</span>
                      <span>{{ note.taskName }}</span>
                      <span v-if="note.matchedKeywords?.length">{{ note.matchedKeywords.join("、") }}</span>
                      <span>发布 {{ formatPublished(note.publishedAt, note.publishedAtText) }}</span>
                      <span v-if="note.analysisSource !== 'off'" :class="{ 'note-row__intent': note.leadScore >= 60 }">
                        回复价值 {{ note.leadScore }} 分<span v-if="note.leadReason"> · {{ note.leadReason }}</span>
                      </span>
                      <span v-else>未分析</span>
                    </div>
                  </div>
                  <div class="note-row__status">
                    <StatusBadge v-if="note.draftStatus" :status="note.draftStatus" />
                    <span v-else-if="note.dismissedAt" class="muted-label">已跳过 · {{ note.dismissReason }}</span>
                    <span v-else class="muted-label">未生成</span>
                  </div>
                  <div class="note-row__actions">
                    <button
                      v-if="note.draftStatus"
                      class="button button--secondary button--small"
                      type="button"
                      @click="goToDraft(note)"
                    >{{ note.draftStatus === "published" ? "查看发布" : "查看队列" }}</button>
                    <button
                      v-else-if="!note.dismissedAt"
                      class="button button--primary button--small"
                      type="button"
                      :disabled="isBusy(`note-draft-${note.id}`)"
                      @click="createNoteDraft(note)"
                    >{{ isBusy(`note-draft-${note.id}`) ? "生成中" : "生成评论" }}</button>
                    <button v-if="note.dismissedAt" class="button button--secondary button--small" type="button" :disabled="isBusy(`opportunity-restore-${note.id}`)" @click="restoreOpportunity('note', note)">恢复</button>
                    <button v-else class="icon-button icon-button--bordered" type="button" title="跳过" aria-label="跳过" @click="openSkipDialog('note', note)"><SkipForward :size="17" /></button>
                    <button class="icon-button icon-button--bordered icon-button--danger" type="button" title="永久删除帖子线索" aria-label="永久删除帖子线索" :disabled="isBusy(`opportunity-delete-${note.id}`)" @click="deleteOpportunity('note', note)"><Trash2 :size="16" /></button>
                    <button
                      class="icon-button icon-button--bordered"
                      type="button"
                      title="在运营浏览器打开"
                      aria-label="在运营浏览器打开"
                      :disabled="isBusy(`note-open-${note.id}`)"
                      @click="openNote(note.sourceUrl, note.id)"
                    ><ExternalLink :size="17" /></button>
                  </div>
                </article>
              </div>
              <div v-else-if="leadView === 'comments' && filteredComments.length" class="comment-list">
                <article v-for="comment in filteredComments" :key="comment.id" class="comment-row">
                  <label class="selection-cell" :title="comment.draftStatus ? '已有草稿' : comment.dismissedAt ? '已跳过' : '选择评论'">
                    <input type="checkbox" :checked="isLeadSelected(comment.id)" @change="toggleLeadSelection(comment.id, $event.target.checked)" />
                  </label>
                  <span class="row-icon row-icon--large"><MessageSquareText :size="20" /></span>
                  <div class="comment-row__main">
                    <header>
                      <strong>{{ comment.authorName }}</strong>
                      <span v-if="comment.isReply" class="context-label">楼中楼</span>
                      <span :class="['intent-label', { 'intent-label--high': comment.leadScore >= 60 }]">{{ intentLabel(comment.leadCategory) }}</span>
                    </header>
                    <p>{{ comment.content }}</p>
                    <div class="comment-row__meta">
                      <span>{{ comment.noteTitle }}</span>
                      <span>{{ formatPublished(comment.publishedAt, comment.publishedAtText) }}</span>
                      <span v-if="comment.location">{{ comment.location }}</span>
                      <span :class="{ 'note-row__intent': comment.leadScore >= 60 }">回复价值 {{ comment.leadScore }} 分<span v-if="comment.leadReason"> · {{ comment.leadReason }}</span></span>
                    </div>
                  </div>
                  <div class="note-row__status">
                    <StatusBadge v-if="comment.draftStatus" :status="comment.draftStatus" />
                    <span v-else-if="comment.dismissedAt" class="muted-label">已跳过 · {{ comment.dismissReason }}</span>
                    <span v-else class="muted-label">未生成</span>
                  </div>
                  <div class="note-row__actions">
                    <button v-if="comment.draftStatus" class="button button--secondary button--small" type="button" @click="goToDraft(comment)">{{ comment.draftStatus === "published" ? "查看回复" : "查看队列" }}</button>
                    <button v-else-if="!comment.dismissedAt" class="button button--primary button--small" type="button" :disabled="isBusy(`comment-draft-${comment.id}`)" @click="createCommentDraft(comment)">{{ isBusy(`comment-draft-${comment.id}`) ? "生成中" : "生成回复" }}</button>
                    <button v-if="comment.dismissedAt" class="button button--secondary button--small" type="button" :disabled="isBusy(`opportunity-restore-${comment.id}`)" @click="restoreOpportunity('comment', comment)">恢复</button>
                    <button v-else class="icon-button icon-button--bordered" type="button" title="跳过" aria-label="跳过" @click="openSkipDialog('comment', comment)"><SkipForward :size="17" /></button>
                    <button class="icon-button icon-button--bordered icon-button--danger" type="button" title="永久删除评论线索" aria-label="永久删除评论线索" :disabled="isBusy(`opportunity-delete-${comment.id}`)" @click="deleteOpportunity('comment', comment)"><Trash2 :size="16" /></button>
                    <button class="icon-button icon-button--bordered" type="button" title="在运营浏览器定位原评论" aria-label="在运营浏览器定位原评论" :disabled="isBusy(`note-open-comment-${comment.id}`)" @click="openNote(comment.noteUrl, `comment-${comment.id}`, { targetCommentId: comment.commentId, parentCommentId: comment.parentCommentId })"><ExternalLink :size="17" /></button>
                  </div>
                </article>
              </div>
              <EmptyState
                v-else
                :title="leadView === 'notes' ? (dashboard.stats.noteCount ? '无匹配帖子' : '暂无帖子') : (dashboard.stats.commentCount ? '无匹配评论' : '暂无评论线索')"
                :action-label="dashboard.stats.noteCount || dashboard.stats.commentCount ? '' : '查看任务'"
                @action="navigateTo('tasks')"
              />
              <PaginationBar v-if="leadView === 'notes'" :page="notePagination.page" :page-size="notePagination.pageSize" :total="notePagination.total" :total-pages="notePagination.totalPages" :loading="notePagination.loading" @update:page="notePagination.page = $event" @update:page-size="notePagination.pageSize = $event" />
              <PaginationBar v-else :page="commentPagination.page" :page-size="commentPagination.pageSize" :total="commentPagination.total" :total-pages="commentPagination.totalPages" :loading="commentPagination.loading" @update:page="commentPagination.page = $event" @update:page-size="commentPagination.pageSize = $event" />
            </section>
          </section>

          <section v-else-if="activeView === 'drafts' || activeView === 'library'" class="page-stack">
            <section v-if="activeView === 'drafts' && currentPublishBatch" class="publish-batch-status">
              <header>
                <div><strong>自动发布任务</strong><span>{{ currentPublishBatch.accountName }} · {{ currentPublishBatch.completed }}/{{ currentPublishBatch.total }}</span></div>
                <StatusBadge :status="currentPublishBatch.status" />
              </header>
              <progress :value="currentPublishBatch.completed" :max="currentPublishBatch.total">{{ currentPublishBatch.completed }}/{{ currentPublishBatch.total }}</progress>
              <div class="publish-batch-status__details">
                <span>成功 {{ currentPublishBatch.succeeded }}</span><span>失败 {{ currentPublishBatch.failed }}</span><span>跳过 {{ currentPublishBatch.skipped }}</span><span v-if="currentPublishBatch.error">{{ currentPublishBatch.error }}</span>
              </div>
              <footer v-if="['queued','running','waiting','paused'].includes(currentPublishBatch.status)">
                <button v-if="currentPublishBatch.status !== 'paused'" class="button button--secondary button--small" type="button" :disabled="isBusy('publish-batch-pause')" @click="controlPublishBatch('pause')">暂停</button>
                <button v-else class="button button--primary button--small" type="button" :disabled="isBusy('publish-batch-resume')" @click="controlPublishBatch('resume')">继续</button>
                <button class="button button--secondary button--small" type="button" :disabled="isBusy('publish-batch-cancel')" @click="controlPublishBatch('cancel')">停止</button>
              </footer>
            </section>

            <div v-if="activeView === 'drafts'" class="tool-panel tool-panel--single">
              <div class="filter-tabs" aria-label="评论状态">
                <button v-for="item in [['active','待处理'],['ready','待发布'],['publishing','发布中'],['failed','失败'],['published','已发布'],['skipped','已跳过'],['all','全部']]" :key="item[0]" type="button" :class="{ active: draftStatus === item[0] }" @click="draftStatus = item[0]">
                  {{ item[1] }}
                </button>
              </div>
              <div class="tool-panel__end"><label v-if="dashboard.accounts.length > 1" class="filter-select"><span>账号</span><select v-model="draftAccountFilter"><option value="all">全部账号</option><option v-for="account in dashboard.accounts" :key="account.id" :value="account.id">{{ account.name }}</option></select></label><span class="result-count">{{ filteredDrafts.length }} 条</span><button class="button button--secondary button--small" type="button" @click="focusNextDraft"><Play :size="15" />定位下一条</button></div>
            </div>

            <div v-if="activeView === 'drafts' && selectableDrafts.length" class="tool-panel tool-panel--single bulk-toolbar">
              <label class="bulk-check">
                <input type="checkbox" :checked="allSelectableDraftsSelected" @change="toggleAllDraftSelection($event.target.checked)" />
                <span>全选当前可操作文案</span>
              </label>
              <div v-if="selectedDraftCount" class="bulk-actions">
                <span class="result-count">已选 {{ selectedDraftCount }} 条</span>
                <button class="button button--danger button--small" type="button" :disabled="isBusy('draft-batch')" @click="batchDeleteDrafts"><Trash2 :size="15" />删除文案</button>
                <button v-if="selectedReadyDraftIds.length" class="button button--primary button--small" type="button" :disabled="Boolean(dashboard.activePublishBatch) || isBusy('publish-batch-preview')" @click="openPublishBatch"><Play :size="15" />自动发布 {{ selectedReadyDraftIds.length }} 条</button>
              </div>
            </div>

            <section v-if="activeView === 'drafts'" class="business-panel list-panel">
              <div v-if="filteredDrafts.length" class="review-list">
                <article v-for="draft in filteredDrafts" :id="`draft-${draft.commentDbId || draft.noteDbId}`" :key="draft.id" class="review-row">
                  <header>
                    <label class="selection-cell" :title="['publishing','published'].includes(draft.status) ? '发布记录不能选择' : '选择文案'">
                      <input type="checkbox" :checked="selectedDraftIds.has(draft.id)" :disabled="['publishing','published'].includes(draft.status)" @change="toggleDraftSelection(draft.id, $event.target.checked)" />
                    </label>
                    <div>
                      <h3>{{ draft.targetType === "comment" ? `回复 ${draft.authorName}` : draft.noteTitle }}</h3>
                      <span>{{ draft.targetType === "comment" ? draft.noteTitle : draft.authorName }} · {{ draft.accountName }} · {{ formatDate(draft.updatedAt) }}</span>
                    </div>
                    <StatusBadge :status="draft.status" />
                  </header>
                  <blockquote v-if="draft.targetContent" class="review-row__target">{{ draft.authorName }}：{{ draft.targetContent }}</blockquote>
                  <p class="review-row__content">{{ draft.content }}</p>
                  <div v-if="draft.riskReasons?.length" :class="['review-risk', `review-risk--${draft.riskLevel}`]"><strong>{{ draft.riskLevel === 'high' ? '高风险' : '需确认' }}</strong><span>{{ draft.riskReasons.join('；') }}</span></div>
                  <p v-if="draft.error" class="row-error">{{ formatError(draft.error) }}</p>
                  <p v-if="draft.status === 'published'" :class="['verification-result', `verification-result--${draft.verificationStatus}`]">{{ draft.verificationMessage || '尚未检查显示结果' }}</p>
                  <footer>
                    <button class="text-button text-button--muted" type="button" :title="draft.targetType === 'comment' ? '在运营浏览器定位原评论' : '在运营浏览器打开帖子'" :disabled="isBusy(`note-open-${draft.id}`)" @click="openNote(draft.noteUrl, draft.id, draft.targetType === 'comment' ? { targetCommentId: draft.targetCommentId, parentCommentId: draft.parentCommentId } : null)">{{ draft.targetType === "comment" ? "定位评论" : "查看帖子" }}</button>
                    <div class="row-actions">
                      <button v-if="!['publishing','published'].includes(draft.status)" class="button button--secondary button--small" type="button" @click="selectedDraft = draft"><Pencil :size="14" />编辑</button>
                      <button v-if="['ready','failed','skipped'].includes(draft.status)" class="button button--secondary button--small" type="button" :disabled="isBusy(`draft-regenerate-${draft.id}`)" @click="regenerateDraft(draft)"><RefreshCw :size="14" />重新生成</button>
                      <button v-if="draft.status === 'failed'" class="button button--secondary button--small" type="button" :disabled="isBusy(`draft-${draft.id}`)" @click="retryDraft(draft)"><RefreshCw :size="14" />重试</button>
                      <button v-if="['ready','failed','skipped'].includes(draft.status)" class="icon-button icon-button--bordered icon-button--danger" type="button" title="删除待发布文案" aria-label="删除待发布文案" :disabled="isBusy(`draft-delete-${draft.id}`)" @click="deleteDraft(draft)"><Trash2 :size="15" /></button>
                      <button v-if="draft.status === 'ready'" class="button button--primary button--small" type="button" :disabled="dashboard.session.status !== 'ready' || isBusy(`draft-${draft.id}`) || Boolean(dashboard.activePublishBatch)" @click="sendDraft(draft)">{{ draft.targetType === "comment" ? "发布回复" : "发布评论" }}</button>
                      <button v-if="draft.status === 'published'" class="button button--secondary button--small" type="button" :disabled="dashboard.session.status !== 'ready' || isBusy(`draft-verify-${draft.id}`)" @click="verifyDraft(draft)"><RefreshCw :size="14" />检查显示</button>
                    </div>
                  </footer>
                </article>
              </div>
              <EmptyState v-else title="暂无匹配待发布文案" />
            </section>

            <div v-if="activeView === 'library'" class="tool-panel tool-panel--single library-toolbar">
              <span class="result-count">共 {{ dashboard.copyTemplates.length }} 条文案</span>
              <button class="button button--primary button--small" type="button" @click="selectedCopyTemplate = null; copyTemplateDialogOpen = true"><Plus :size="15" />新建文案</button>
            </div>

            <section v-if="activeView === 'library'" class="business-panel template-library">
              <div v-if="dashboard.copyTemplates.length" class="template-list">
                <article v-for="template in dashboard.copyTemplates" :key="template.id" class="template-row">
                  <div class="template-row__main"><header><strong>{{ template.name }}</strong><span>{{ template.category }}</span><span>{{ template.targetType === 'both' ? '帖子与回复' : template.targetType === 'note' ? '帖子评论' : '用户回复' }}</span><StatusBadge v-if="template.defaultNote" status="active" label="帖子默认" /><StatusBadge v-if="template.defaultComment" status="active" label="回复默认" /><StatusBadge v-if="!template.enabled" status="paused" label="停用" /></header><p>{{ template.content }}<b v-if="template.lockedSuffix">{{ template.lockedSuffix }}</b></p><small>已使用 {{ template.useCount }} 次 · {{ formatDate(template.updatedAt) }}</small></div>
                  <div class="row-actions"><button class="button button--secondary button--small" type="button" @click="editCopyTemplate(template)"><Pencil :size="14" />编辑</button><button class="icon-button icon-button--bordered" type="button" title="删除文案" aria-label="删除文案" :disabled="template.defaultNote || template.defaultComment || isBusy(`template-delete-${template.id}`)" @click="deleteCopyTemplate(template)"><Trash2 :size="16" /></button></div>
                </article>
              </div>
              <EmptyState v-else title="暂无文案" action-label="新建文案" @action="copyTemplateDialogOpen = true" />
            </section>
          </section>

          <section v-else class="page-stack">
            <nav class="business-panel settings-tab-bar" role="tablist" aria-label="设置分类">
              <button v-for="item in [['account','小红书账号'],['ai','AI 分析模型'],['execution','执行规则'],['data','数据管理']]" :key="item[0]" type="button" role="tab" :aria-selected="settingsTab === item[0]" :class="{ active: settingsTab === item[0] }" @click="settingsTab = item[0]">{{ item[1] }}</button>
            </nav>
            <section class="settings-workspace">
            <section v-if="settingsTab === 'account'" class="business-panel settings-panel">
              <header class="settings-panel__header">
                <span class="row-icon row-icon--large"><Globe2 :size="21" /></span>
                <div>
                  <div class="panel-title-help">
                    <h2>小红书账号</h2>
                    <button class="help-button" type="button" title="查看账号登录说明" aria-label="查看账号登录说明" @click="settingsHelp = settingsHelpTopics.account"><CircleHelp :size="17" /></button>
                  </div>
                  <StatusBadge :status="dashboard.session.status" />
                </div>
              </header>
              <div class="account-list">
                <div v-for="account in dashboard.accounts" :key="account.id" :class="['account-row', { active: account.active }]">
                  <div><strong>{{ account.name }}</strong><span>{{ account.platformUserName || account.phoneMasked || "未登录" }}</span></div>
                  <div class="row-actions">
                    <StatusBadge v-if="account.active" status="active" label="当前" />
                    <button v-else class="button button--secondary button--small" type="button" :disabled="isBusy(`account-activate-${account.id}`)" @click="activateAccount(account)">切换</button>
                    <button v-if="account.id !== 'default' && !account.active" class="icon-button" type="button" title="删除账号配置" aria-label="删除账号配置" @click="deleteAccount(account)"><Trash2 :size="15" /></button>
                  </div>
                </div>
              </div>
              <dl class="detail-list">
                <div><dt>当前账号</dt><dd>{{ activeAccount?.name || "未配置" }}</dd></div>
                <div><dt>平台昵称</dt><dd>{{ activeAccount?.platformUserName || "未识别" }}</dd></div>
                <div><dt>连接状态</dt><dd>{{ dashboard.session.message }}</dd></div>
                <div><dt>最近检查</dt><dd>{{ formatDate(dashboard.session.checkedAt) }}</dd></div>
              </dl>
              <div class="settings-panel__actions">
                <button class="button button--secondary" type="button" @click="accountDialogOpen = true"><UserPlus :size="16" />添加账号</button>
                <button v-if="dashboard.session.status === 'idle' || dashboard.session.status === 'error'" class="button button--primary" type="button" :disabled="isBusy('session-open')" @click="openSession">打开登录</button>
                <button v-else-if="dashboard.session.status === 'awaiting_login' && dashboard.session.phoneConfigured" class="button button--primary" type="button" :disabled="isBusy('sms-request') || dashboard.session.verificationRequired" @click="sendSmsCode">
                  {{ dashboard.session.smsRequested ? "重新发送" : "发送验证码" }}
                </button>
                <button v-else class="button button--secondary" type="button" :disabled="isBusy('session-close')" @click="closeSession">关闭浏览器</button>
              </div>
            </section>

            <section v-else-if="settingsTab === 'ai'" class="business-panel settings-panel settings-panel--ai">
              <header class="settings-panel__header">
                <span class="row-icon row-icon--large"><Bot :size="21" /></span>
                <div>
                  <div class="panel-title-help">
                    <h2>AI 分析模型</h2>
                    <button class="help-button" type="button" title="查看 AI 分析说明" aria-label="查看 AI 分析说明" @click="settingsHelp = settingsHelpTopics.ai"><CircleHelp :size="17" /></button>
                  </div>
                  <StatusBadge :status="dashboard.ai.status === 'ready' ? 'completed' : 'idle'" :label="dashboard.ai.status === 'ready' ? '当前可用' : '待配置'" />
                </div>
              </header>
              <dl class="ai-provider-summary">
                <div><dt>当前服务商</dt><dd>{{ dashboard.ai.providerName || "未配置" }}</dd></div>
                <div><dt>模型</dt><dd>{{ dashboard.ai.model || "未选择" }}</dd></div>
                <div><dt>接口类型</dt><dd>{{ dashboard.ai.apiType === 'responses' ? 'Responses' : dashboard.ai.apiType === 'anthropic_messages' ? 'Anthropic Messages' : dashboard.ai.apiType ? 'Chat Completions' : '未配置' }}</dd></div>
                <div><dt>已保存配置</dt><dd>{{ dashboard.ai.providers?.length || 0 }} 个</dd></div>
              </dl>
              <div class="settings-panel__actions">
                <span class="settings-action-note">{{ dashboard.ai.connectionMessage || (dashboard.ai.keyConfigured ? '密钥已保存' : '尚未完成连接验证') }}</span>
                <button class="button button--primary" type="button" @click="aiSettingsOpen = true">管理模型配置</button>
              </div>
            </section>

            <section v-else-if="settingsTab === 'execution'" class="business-panel settings-panel">
              <header class="settings-panel__header">
                <span class="row-icon row-icon--large"><ShieldCheck :size="21" /></span>
                <div class="panel-title-help">
                  <h2>执行规则</h2>
                  <button class="help-button" type="button" title="查看执行规则说明" aria-label="查看执行规则说明" @click="settingsHelp = settingsHelpTopics.execution"><CircleHelp :size="17" /></button>
                </div>
              </header>
              <div class="rule-grid">
                <label class="field"><span>每日发布上限</span><input v-model.number="operationForm.dailyPublishLimit" type="number" min="1" max="100" /></label>
                <label class="field"><span>发布间隔（分钟）</span><input v-model.number="operationForm.minIntervalMinutes" type="number" min="0" max="180" /></label>
                <label class="field"><span>同帖发布上限</span><input v-model.number="operationForm.maxPerNote" type="number" min="1" max="10" /></label>
                <label class="field"><span>连续失败暂停</span><input v-model.number="operationForm.pauseAfterFailures" type="number" min="1" max="10" /></label>
              </div>
              <div class="setting-list setting-list--compact"><label><span>发布后检查显示结果</span><input v-model="operationForm.verifyAfterPublish" type="checkbox" /></label><label><span>自动发布前统一确认</span><input type="checkbox" checked disabled /></label></div>
              <div class="settings-panel__actions"><button class="button button--primary" type="button" :disabled="isBusy('operation-save')" @click="saveOperationSettings">{{ isBusy("operation-save") ? "保存中" : "保存规则" }}</button></div>
            </section>

            <section v-else class="business-panel settings-panel settings-panel--wide">
              <header class="settings-panel__header">
                <span class="row-icon row-icon--large"><Database :size="21" /></span>
                <div class="panel-title-help">
                  <h2>数据管理</h2>
                  <button class="help-button" type="button" title="查看数据说明" aria-label="查看数据说明" @click="settingsHelp = settingsHelpTopics.data"><CircleHelp :size="17" /></button>
                </div>
              </header>
              <p class="data-management-copy">清理只作用于超过保留期限的运行记录和已跳过内容，账号登录资料不会被删除。</p>
              <div class="data-retention">
                <label class="field"><span>运行记录保留天数</span><input v-model.number="operationForm.retentionDays" type="number" min="7" max="365" /></label>
                <label class="field"><span>已跳过内容保留天数</span><input v-model.number="operationForm.staleOpportunityDays" type="number" min="7" max="180" /></label>
              </div>
              <div class="settings-panel__actions"><button class="button button--secondary" type="button" :disabled="isBusy('data-cleanup')" @click="cleanupData">清理过期数据</button></div>
            </section>
            </section>
          </section>
        </template>
      </main>
    </div>

    <Transition name="toast">
      <div v-if="toast.message" :class="['toast', `toast--${toast.type}`]" role="status">
        <Check v-if="toast.type === 'success'" :size="17" />
        <X v-else :size="17" />
        {{ toast.message }}
      </div>
    </Transition>

    <TaskDialog
      :open="taskDialogOpen"
      :submitting="isBusy('task-create')"
      :global-ai-ready="dashboard.ai.status === 'ready'"
      :copy-templates="enabledTemplates"
      :accounts="dashboard.accounts"
      @close="taskDialogOpen = false"
      @submit="createTask"
    />
    <TaskDetailDrawer
      :open="taskDrawerOpen"
      :task="selectedTaskDetail"
      :loading="selectedTaskDetail ? isBusy(`task-detail-${selectedTaskDetail.id}`) : false"
      :saving="selectedTaskDetail ? isBusy(`task-save-${selectedTaskDetail.id}`) : false"
      :action-busy="selectedTaskDetail ? isBusy(`task-run-${selectedTaskDetail.id}`) || isBusy(`task-lifecycle-${selectedTaskDetail.id}`) || isBusy(`task-duplicate-${selectedTaskDetail.id}`) : false"
      :can-run="dashboard.session.status === 'ready'"
      :global-ai-ready="dashboard.ai.status === 'ready'"
      :copy-templates="enabledTemplates"
      :accounts="dashboard.accounts"
      @close="taskDrawerOpen = false"
      @save="saveSelectedTask"
      @run="runSelectedTask"
      @lifecycle="setSelectedTaskLifecycle"
      @duplicate="duplicateSelectedTask"
      @archive="toggleSelectedTaskArchive"
      @open-notes="openSelectedTaskNotes"
      @open-comments="openSelectedTaskComments"
    />
    <AiSettingsDialog
      :open="aiSettingsOpen"
      :settings="dashboard.ai"
      @close="aiSettingsOpen = false"
      @changed="loadDashboard(true)"
    />
    <DraftDialog :draft="selectedDraft" :saving="selectedDraft ? isBusy(`draft-${selectedDraft.id}`) : false" @close="selectedDraft = null" @save="saveDraft" />
    <CopyTemplateDialog :open="copyTemplateDialogOpen" :template="selectedCopyTemplate" :saving="isBusy('template-save')" @close="copyTemplateDialogOpen = false; selectedCopyTemplate = null" @save="saveCopyTemplate" />
    <SkipDialog :item="skipTarget?.item || null" :saving="isBusy('opportunity-skip')" @close="skipTarget = null" @save="saveSkipReason" />
    <AccountDialog :open="accountDialogOpen" :saving="isBusy('account-create')" @close="accountDialogOpen = false" @save="createAccount" />
    <KeywordSuggestionsDialog :open="Boolean(keywordSuggestionTask)" :task="keywordSuggestionTask" :result="keywordSuggestionResult" :loading="isBusy('keyword-suggestions')" :applying="isBusy('keyword-suggestions-apply')" @close="keywordSuggestionTask = null" @apply="applyKeywordSuggestions" />
    <PublishBatchDialog :open="publishBatchDialogOpen" :preview="publishBatchPreview" :starting="isBusy('publish-batch-start')" @close="publishBatchDialogOpen = false" @start="startPublishBatch" />
    <HelpDialog :open="Boolean(settingsHelp)" :topic="settingsHelp" @close="settingsHelp = null" />
    <LoginDialog
      :open="loginDialogOpen"
      :phone-masked="dashboard.session.phoneMasked || ''"
      :verifying="isBusy('sms-verify') || isBusy('sms-request')"
      @close="loginDialogOpen = false"
      @verify="verifySmsCode"
      @resend="sendSmsCode"
    />
    <ConfirmDialog
      :open="confirmation.open"
      :title="confirmation.title"
      :description="confirmation.description"
      :confirm-label="confirmation.confirmLabel"
      :tone="confirmation.tone"
      @close="resolveConfirmation(false)"
      @confirm="resolveConfirmation(true)"
    />
  </div>
</template>
