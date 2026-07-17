<script setup>
import { ref, watch } from "vue";
import { X } from "lucide-vue-next";

const props = defineProps({
  draft: { type: Object, default: null },
  saving: { type: Boolean, default: false }
});
const emit = defineEmits(["close", "save"]);
const content = ref("");
const error = ref("");

watch(() => props.draft, (draft) => {
  content.value = draft?.content || "";
  error.value = "";
}, { immediate: true });

function save() {
  const value = content.value.trim();
  if (!value) {
    error.value = "请输入评论内容";
    return;
  }
  if (value.length > 500) {
    error.value = "评论内容不能超过 500 字";
    return;
  }
  emit("save", value);
}
</script>

<template>
  <div v-if="draft" class="modal-backdrop" @mousedown.self="$emit('close')">
    <section class="modal modal--narrow" role="dialog" aria-modal="true" aria-labelledby="draft-dialog-title">
      <header class="modal__header">
        <div>
          <h2 id="draft-dialog-title">{{ draft.targetType === "comment" ? "编辑用户回复" : "编辑评论" }}</h2>
          <p class="modal__context">{{ draft.targetType === "comment" ? `${draft.authorName}：${draft.targetContent}` : draft.noteTitle }}</p>
        </div>
        <button class="icon-button" type="button" title="关闭" aria-label="关闭" @click="$emit('close')">
          <X :size="20" />
        </button>
      </header>
      <div class="modal__body form-stack">
        <div v-if="draft.variants?.length > 1" class="draft-variants">
          <button v-for="(variant, index) in draft.variants" :key="variant" type="button" :class="{ active: content === variant }" @click="content = variant">版本 {{ index + 1 }}</button>
        </div>
        <label class="field">
          <span>评论内容</span>
          <textarea v-model="content" rows="7" maxlength="500"></textarea>
          <small>{{ content.length }}/500</small>
        </label>
        <div v-if="draft.riskReasons?.length" :class="['risk-notice', `risk-notice--${draft.riskLevel}`]">
          <strong>{{ draft.riskLevel === "high" ? "发布前重点确认" : "发布前检查" }}</strong>
          <span>{{ draft.riskReasons.join("；") }}</span>
        </div>
        <p v-if="error" class="form-error">{{ error }}</p>
      </div>
      <footer class="modal__footer">
        <button class="button button--secondary" type="button" @click="$emit('close')">返回</button>
        <button class="button button--primary" type="button" :disabled="saving" @click="save">
          {{ saving ? "保存中" : "保存" }}
        </button>
      </footer>
    </section>
  </div>
</template>
