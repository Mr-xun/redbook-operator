<script setup>
import { computed, reactive, ref, watch } from "vue";
import { Archive, Copy, Pause, Play, RotateCcw, X } from "lucide-vue-next";
import { createTaskForm, taskFormPayload, validateTaskForm } from "../task-form.js";
import StatusBadge from "./StatusBadge.vue";
import TaskConfigFields from "./TaskConfigFields.vue";

const props = defineProps({
  open: { type: Boolean, default: false },
  task: { type: Object, default: null },
  loading: { type: Boolean, default: false },
  saving: { type: Boolean, default: false },
  actionBusy: { type: Boolean, default: false },
  canRun: { type: Boolean, default: false },
  globalAiReady: { type: Boolean, default: false },
  copyTemplates: { type: Array, default: () => [] },
  accounts: { type: Array, default: () => [] }
});

const emit = defineEmits(["close", "save", "run", "lifecycle", "duplicate", "archive", "open-notes", "open-comments"]);
const activeTab = ref("settings");
const form = reactive(createTaskForm());
const error = ref("");

watch(() => props.task?.id, () => {
  if (!props.task) return;
  Object.assign(form, createTaskForm(props.task));
  activeTab.value = "settings";
  error.value = "";
}, { immediate: true });

const lifecycleLabel = computed(() => ({
  active: "已启用",
  paused: "已暂停",
  archived: "已归档"
})[props.task?.lifecycleStatus] || "运行中");

function save() {
  error.value = validateTaskForm(form);
  if (error.value) return;
  emit("save", taskFormPayload(form));
}

function formatDate(value) {
  if (!value) return "未执行";
  return new Intl.DateTimeFormat("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  }).format(new Date(value));
}

function formatDuration(run) {
  if (!run.finishedAt) return "执行中";
  const seconds = Math.max(1, Math.round((new Date(run.finishedAt) - new Date(run.startedAt)) / 1000));
  return seconds < 60 ? `${seconds} 秒` : `${Math.floor(seconds / 60)} 分 ${seconds % 60} 秒`;
}
</script>

<template>
  <div v-if="open" class="drawer-backdrop" @mousedown.self="$emit('close')">
    <aside class="task-drawer" role="dialog" aria-modal="true" aria-labelledby="task-drawer-title">
      <header class="task-drawer__header">
        <div>
          <div class="section-title-line">
            <h2 id="task-drawer-title">{{ task?.name || "任务详情" }}</h2>
            <StatusBadge v-if="task" :status="task.lifecycleStatus" :label="lifecycleLabel" />
          </div>
          <p v-if="task">{{ task.source === "keyword" ? task.query : `${task.urls.length} 篇指定帖子` }}</p>
        </div>
        <button class="icon-button" type="button" title="关闭" aria-label="关闭" @click="$emit('close')">
          <X :size="20" />
        </button>
      </header>

      <div v-if="loading" class="task-drawer__loading" aria-label="加载任务详情">
        <div class="skeleton skeleton--banner"></div>
        <div class="skeleton skeleton--panel"></div>
      </div>

      <template v-else-if="task">
        <div class="task-drawer__metrics">
          <span><b>{{ task.stats?.noteCount || 0 }}</b>帖子</span>
          <span><b>{{ task.stats?.commentCount || 0 }}</b>用户评论</span>
          <span><b>{{ task.stats?.highIntentCommentCount || 0 }}</b>评论高价值</span>
          <span><b>{{ (task.stats?.aiAnalyzedCount || 0) + (task.stats?.aiAnalyzedCommentCount || 0) }}</b>AI 分析</span>
          <span><b>{{ task.stats?.draftCount || 0 }}</b>草稿</span>
          <span><b>{{ task.stats?.publishedCount || 0 }}</b>已发布</span>
        </div>

        <div class="task-drawer__commands">
          <button class="button button--primary button--compact" type="button" :disabled="!canRun || actionBusy || task.lifecycleStatus !== 'active'" @click="$emit('run')">
            <Play :size="15" />执行任务
          </button>
          <button v-if="task.lifecycleStatus === 'active'" class="button button--secondary button--compact" type="button" :disabled="actionBusy" @click="$emit('lifecycle', 'paused')">
            <Pause :size="15" />暂停
          </button>
          <button v-else class="button button--secondary button--compact" type="button" :disabled="actionBusy" @click="$emit('lifecycle', 'active')">
            <RotateCcw :size="15" />恢复
          </button>
          <button class="icon-button icon-button--bordered" type="button" title="复制任务" aria-label="复制任务" :disabled="actionBusy" @click="$emit('duplicate')">
            <Copy :size="17" />
          </button>
          <button class="icon-button icon-button--bordered" type="button" :title="task.lifecycleStatus === 'archived' ? '恢复任务' : '归档任务'" :aria-label="task.lifecycleStatus === 'archived' ? '恢复任务' : '归档任务'" :disabled="actionBusy" @click="$emit('archive')">
            <RotateCcw v-if="task.lifecycleStatus === 'archived'" :size="17" />
            <Archive v-else :size="17" />
          </button>
        </div>

        <nav class="drawer-tabs" aria-label="任务详情">
          <button type="button" :class="{ active: activeTab === 'settings' }" @click="activeTab = 'settings'">任务设置</button>
          <button type="button" :class="{ active: activeTab === 'runs' }" @click="activeTab = 'runs'">运行记录 {{ task.runs?.length || 0 }}</button>
        </nav>

        <div v-if="activeTab === 'settings'" class="task-drawer__body">
          <TaskConfigFields :form="form" :global-ai-ready="globalAiReady" :copy-templates="copyTemplates" :accounts="accounts" />
          <p v-if="error" class="form-error">{{ error }}</p>
        </div>

        <div v-else class="task-drawer__body task-run-history">
          <div class="task-run-history__summary">
            <span>最近执行 <b>{{ formatDate(task.lastRunAt) }}</b></span>
            <div class="row-actions">
              <button class="text-button" type="button" @click="$emit('open-notes')">帖子线索</button>
              <button class="text-button" type="button" @click="$emit('open-comments')">评论线索</button>
            </div>
          </div>
          <article v-for="run in task.runs" :key="run.id" class="task-run-entry">
            <header>
              <div>
                <strong>{{ run.triggerType === "scheduled" ? "定时执行" : "手动执行" }}</strong>
                <span>{{ formatDate(run.startedAt) }} · {{ formatDuration(run) }}</span>
              </div>
              <StatusBadge :status="run.status" />
            </header>
            <dl>
              <div><dt>读取</dt><dd>{{ run.notesRead }}</dd></div>
              <div><dt>新增</dt><dd>{{ run.newNotes }}</dd></div>
              <div><dt>高回复价值</dt><dd>{{ run.highIntentNotes }}</dd></div>
              <div><dt>AI 分析</dt><dd>{{ run.aiAnalyzed }}</dd></div>
              <div><dt>草稿</dt><dd>{{ run.draftsCreated }}</dd></div>
              <div><dt>评论</dt><dd>{{ run.commentsRead }}</dd></div>
              <div><dt>新增评论</dt><dd>{{ run.newComments }}</dd></div>
              <div><dt>评论高价值</dt><dd>{{ run.highIntentComments }}</dd></div>
              <div><dt>回复草稿</dt><dd>{{ run.replyDraftsCreated }}</dd></div>
            </dl>
            <p v-if="run.error" class="row-error">{{ run.error }}</p>
          </article>
          <p v-if="!task.runs?.length" class="drawer-empty">暂无运行记录</p>
        </div>

        <footer v-if="activeTab === 'settings'" class="task-drawer__footer">
          <button class="button button--secondary" type="button" @click="$emit('close')">返回</button>
          <button class="button button--primary" type="button" :disabled="saving || task.status === 'running' || task.lifecycleStatus === 'archived'" @click="save">
            {{ saving ? "保存中" : "保存修改" }}
          </button>
        </footer>
      </template>
    </aside>
  </div>
</template>
