<script setup>
import { reactive, watch } from "vue";
import { X } from "lucide-vue-next";

const props = defineProps({
  open: { type: Boolean, default: false },
  template: { type: Object, default: null },
  saving: { type: Boolean, default: false }
});
const emit = defineEmits(["close", "save"]);

const form = reactive({
  name: "",
  targetType: "both",
  category: "通用",
  content: "",
  lockedSuffix: "",
  defaultNote: false,
  defaultComment: false,
  enabled: true
});
const error = reactive({ message: "" });

watch(() => [props.open, props.template], () => {
  if (!props.open) return;
  Object.assign(form, {
    name: props.template?.name || "",
    targetType: props.template?.targetType || "both",
    category: props.template?.category || "通用",
    content: props.template?.content || "",
    lockedSuffix: props.template?.lockedSuffix || "",
    defaultNote: Boolean(props.template?.defaultNote),
    defaultComment: Boolean(props.template?.defaultComment),
    enabled: props.template?.enabled !== false
  });
  error.message = "";
}, { immediate: true, deep: true });

watch(() => form.enabled, (enabled) => {
  if (enabled) return;
  form.defaultNote = false;
  form.defaultComment = false;
});

function save() {
  if (!form.name.trim()) error.message = "请输入文案名称";
  else if (!form.content.trim()) error.message = "请输入主体文案";
  else if (`${form.content.trim()}${form.lockedSuffix.trim()}`.length > 500) error.message = "主体与固定后缀合计不能超过 500 字";
  else {
    error.message = "";
    emit("save", {
      name: form.name.trim(),
      targetType: form.targetType,
      category: form.category.trim() || "通用",
      content: form.content.trim(),
      lockedSuffix: form.lockedSuffix.trim(),
      defaultNote: ["note", "both"].includes(form.targetType) && form.defaultNote,
      defaultComment: ["comment", "both"].includes(form.targetType) && form.defaultComment,
      enabled: form.enabled
    });
  }
}
</script>

<template>
  <div v-if="open" class="modal-backdrop" @mousedown.self="$emit('close')">
    <section class="modal modal--narrow" role="dialog" aria-modal="true" aria-labelledby="copy-template-title">
      <header class="modal__header">
        <h2 id="copy-template-title">{{ template ? "编辑文案" : "新建文案" }}</h2>
        <button class="icon-button" type="button" title="关闭" aria-label="关闭" @click="$emit('close')"><X :size="20" /></button>
      </header>
      <div class="modal__body form-stack">
        <div class="form-grid">
          <label class="field"><span>文案名称</span><input v-model="form.name" maxlength="40" placeholder="例如 充值介绍" /></label>
          <label class="field"><span>分类</span><input v-model="form.category" maxlength="30" placeholder="例如 价格咨询" /></label>
        </div>
        <label class="field">
          <span>适用位置</span>
          <select v-model="form.targetType">
            <option value="both">帖子评论和用户回复</option>
            <option value="note">仅帖子评论</option>
            <option value="comment">仅用户回复</option>
          </select>
        </label>
        <label class="field"><span>主体文案</span><textarea v-model="form.content" maxlength="500" rows="5" placeholder="可使用 {title}、{author}、{comment}"></textarea></label>
        <label class="field"><span>固定后缀</span><textarea v-model="form.lockedSuffix" maxlength="500" rows="4" placeholder="口令等必须保持不变的内容"></textarea><small>{{ form.content.length + form.lockedSuffix.length }}/500</small></label>
        <div class="setting-list setting-list--compact">
          <label v-if="['note','both'].includes(form.targetType)"><span>设为帖子评论默认</span><input v-model="form.defaultNote" type="checkbox" /></label>
          <label v-if="['comment','both'].includes(form.targetType)"><span>设为用户回复默认</span><input v-model="form.defaultComment" type="checkbox" /></label>
          <label><span>启用</span><input v-model="form.enabled" type="checkbox" /></label>
        </div>
        <p v-if="error.message" class="form-error">{{ error.message }}</p>
      </div>
      <footer class="modal__footer">
        <button class="button button--secondary" type="button" @click="$emit('close')">返回</button>
        <button class="button button--primary" type="button" :disabled="saving" @click="save">{{ saving ? "保存中" : "保存文案" }}</button>
      </footer>
    </section>
  </div>
</template>
