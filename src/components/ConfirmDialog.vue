<script setup>
import { AlertTriangle, CircleHelp, X } from "lucide-vue-next";

defineProps({
  open: { type: Boolean, default: false },
  title: { type: String, default: "确认操作" },
  description: { type: String, default: "" },
  confirmLabel: { type: String, default: "确认" },
  tone: { type: String, default: "primary" }
});

defineEmits(["close", "confirm"]);
</script>

<template>
  <div v-if="open" class="modal-backdrop modal-backdrop--confirm" @mousedown.self="$emit('close')">
    <section class="modal modal--confirm" role="alertdialog" aria-modal="true" aria-labelledby="confirm-dialog-title" aria-describedby="confirm-dialog-description">
      <header class="modal__header">
        <h2 id="confirm-dialog-title">{{ title }}</h2>
        <button class="icon-button" type="button" title="关闭" aria-label="关闭" @click="$emit('close')"><X :size="20" /></button>
      </header>
      <div class="confirm-dialog__body">
        <span :class="['confirm-dialog__icon', { 'confirm-dialog__icon--danger': tone === 'danger' }]">
          <AlertTriangle v-if="tone === 'danger'" :size="22" />
          <CircleHelp v-else :size="22" />
        </span>
        <p id="confirm-dialog-description">{{ description }}</p>
      </div>
      <footer class="modal__footer">
        <button class="button button--secondary" type="button" @click="$emit('close')">取消</button>
        <button :class="['button', tone === 'danger' ? 'button--danger' : 'button--primary']" type="button" @click="$emit('confirm')">{{ confirmLabel }}</button>
      </footer>
    </section>
  </div>
</template>
