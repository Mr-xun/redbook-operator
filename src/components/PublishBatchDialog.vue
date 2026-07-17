<script setup>
import { AlertTriangle, X } from "lucide-vue-next";

defineProps({
  open: { type: Boolean, default: false },
  preview: { type: Object, default: null },
  starting: { type: Boolean, default: false }
});
defineEmits(["close", "start"]);
</script>

<template>
  <div v-if="open" class="modal-backdrop" @mousedown.self="$emit('close')">
    <section class="modal modal--narrow" role="dialog" aria-modal="true" aria-labelledby="publish-batch-title">
      <header class="modal__header">
        <div><h2 id="publish-batch-title">启动自动发布</h2><p class="modal__context">确认一次后，系统会按发布间隔逐条处理</p></div>
        <button class="icon-button" type="button" title="关闭" aria-label="关闭" @click="$emit('close')"><X :size="20" /></button>
      </header>
      <div v-if="preview" class="modal__body form-stack">
        <dl class="publish-preview-grid">
          <div><dt>可发布</dt><dd>{{ preview.eligibleCount }} 条</dd></div>
          <div><dt>不可发布</dt><dd>{{ preview.excludedCount }} 条</dd></div>
          <div><dt>包含风险提示</dt><dd>{{ preview.riskCount }} 条</dd></div>
          <div><dt>预计等待</dt><dd>{{ preview.estimatedMinutes }} 分钟</dd></div>
          <div><dt>今日已发布</dt><dd>{{ preview.publishedToday }} / {{ preview.dailyLimit }}</dd></div>
          <div><dt>最短间隔</dt><dd>{{ preview.minIntervalMinutes }} 分钟</dd></div>
        </dl>
        <div v-if="preview.riskCount" class="publish-preview-warning"><AlertTriangle :size="18" /><span>队列中有 {{ preview.riskCount }} 条带风险提示的文案，请确认文案内容后再启动。</span></div>
        <div v-if="preview.excluded?.length" class="publish-preview-excluded"><strong>未加入队列</strong><span v-for="item in preview.excluded.slice(0, 5)" :key="item.id">{{ item.reason }}</span></div>
      </div>
      <footer class="modal__footer">
        <button class="button button--secondary" type="button" @click="$emit('close')">返回</button>
        <button class="button button--primary" type="button" :disabled="!preview?.eligibleCount || starting" @click="$emit('start')">{{ starting ? "启动中" : `确认发布 ${preview?.eligibleCount || 0} 条` }}</button>
      </footer>
    </section>
  </div>
</template>
