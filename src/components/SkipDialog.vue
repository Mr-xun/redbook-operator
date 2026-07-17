<script setup>
import { ref, watch } from "vue";
import { X } from "lucide-vue-next";

const props = defineProps({
  item: { type: Object, default: null },
  saving: { type: Boolean, default: false }
});
const emit = defineEmits(["close", "save"]);
const reasons = ["内容无关", "同行推广", "需求已解决", "发布时间太久", "风险较高", "已经评论", "其他"];
const selected = ref("内容无关");
const custom = ref("");
const error = ref("");

watch(() => props.item, () => {
  selected.value = "内容无关";
  custom.value = "";
  error.value = "";
});

function save() {
  const reason = selected.value === "其他" ? custom.value.trim() : selected.value;
  if (!reason) {
    error.value = "请输入跳过原因";
    return;
  }
  emit("save", reason);
}
</script>

<template>
  <div v-if="item" class="modal-backdrop" @mousedown.self="$emit('close')">
    <section class="modal modal--narrow" role="dialog" aria-modal="true" aria-labelledby="skip-dialog-title">
      <header class="modal__header">
        <div><h2 id="skip-dialog-title">跳过这条内容</h2><p class="modal__context">{{ item.title || item.content }}</p></div>
        <button class="icon-button" type="button" title="关闭" aria-label="关闭" @click="$emit('close')"><X :size="20" /></button>
      </header>
      <div class="modal__body">
        <div class="reason-options">
          <button v-for="reason in reasons" :key="reason" type="button" :class="{ active: selected === reason }" @click="selected = reason">{{ reason }}</button>
        </div>
        <label v-if="selected === '其他'" class="field"><span>原因</span><input v-model="custom" maxlength="60" placeholder="请输入原因" /></label>
        <p v-if="error" class="form-error">{{ error }}</p>
      </div>
      <footer class="modal__footer">
        <button class="button button--secondary" type="button" @click="$emit('close')">返回</button>
        <button class="button button--primary" type="button" :disabled="saving" @click="save">{{ saving ? "处理中" : "确认跳过" }}</button>
      </footer>
    </section>
  </div>
</template>
