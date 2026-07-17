<script setup>
import { reactive, watch } from "vue";
import { X } from "lucide-vue-next";
import { createTaskForm, taskFormPayload, validateTaskForm } from "../task-form.js";
import TaskConfigFields from "./TaskConfigFields.vue";

const props = defineProps({
  open: { type: Boolean, default: false },
  submitting: { type: Boolean, default: false },
  globalAiReady: { type: Boolean, default: false },
  copyTemplates: { type: Array, default: () => [] },
  accounts: { type: Array, default: () => [] }
});
const emit = defineEmits(["close", "submit"]);

const form = reactive(createTaskForm());
const error = reactive({ message: "" });

watch(() => props.open, (open) => {
  if (!open) return;
  const activeAccount = props.accounts.find((account) => account.active);
  const defaultTemplate = props.copyTemplates.find((template) => template.default && template.enabled);
  Object.assign(form, createTaskForm(null, {
    accountId: activeAccount?.id,
    noteTemplateId: defaultTemplate?.id,
    replyTemplateId: defaultTemplate?.id
  }));
  error.message = "";
});

function submit() {
  error.message = validateTaskForm(form);
  if (error.message) return;
  emit("submit", taskFormPayload(form));
}
</script>

<template>
  <div v-if="open" class="modal-backdrop" @mousedown.self="$emit('close')">
    <section class="modal modal--wide" role="dialog" aria-modal="true" aria-labelledby="task-dialog-title">
      <header class="modal__header">
        <h2 id="task-dialog-title">新建采集任务</h2>
        <button class="icon-button" type="button" title="关闭" aria-label="关闭" @click="$emit('close')">
          <X :size="20" />
        </button>
      </header>

      <div class="modal__body">
        <TaskConfigFields :form="form" :global-ai-ready="globalAiReady" :copy-templates="copyTemplates" :accounts="accounts" />
        <p v-if="error.message" class="form-error">{{ error.message }}</p>
      </div>

      <footer class="modal__footer">
        <button class="button button--secondary" type="button" @click="$emit('close')">返回</button>
        <button class="button button--primary" type="button" :disabled="submitting" @click="submit">
          {{ submitting ? "创建中" : "创建任务" }}
        </button>
      </footer>
    </section>
  </div>
</template>
