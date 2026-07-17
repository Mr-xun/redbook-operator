<script setup>
defineProps({
  status: { type: String, required: true },
  label: { type: String, default: "" }
});

const labels = {
  idle: "未连接",
  awaiting_login: "待登录",
  error: "异常",
  active: "已启用",
  paused: "已暂停",
  archived: "已归档",
  pending: "待处理",
  queued: "等待开始",
  waiting: "等待间隔",
  running: "执行中",
  completed: "已完成",
  failed: "失败",
  ready: "待发布",
  publishing: "发布中",
  cancelled: "已停止",
  published: "已发布",
  skipped: "已跳过",
  qualified: "高回复价值"
};
</script>

<template>
  <span class="status-badge" :class="`status-badge--${status}`">
    <span class="status-badge__dot" aria-hidden="true"></span>
    {{ label || labels[status] || status }}
  </span>
</template>
