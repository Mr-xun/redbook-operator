<script setup>
import { ref, watch } from "vue";
import { X } from "lucide-vue-next";

const props = defineProps({ open: { type: Boolean, default: false }, saving: { type: Boolean, default: false } });
const emit = defineEmits(["close", "save"]);
const name = ref("");
const error = ref("");

watch(() => props.open, (open) => {
  if (!open) return;
  name.value = "";
  error.value = "";
});

function save() {
  if (!name.value.trim()) {
    error.value = "请输入账号名称";
    return;
  }
  emit("save", { name: name.value.trim() });
}
</script>

<template>
  <div v-if="open" class="modal-backdrop" @mousedown.self="$emit('close')">
    <section class="modal modal--narrow" role="dialog" aria-modal="true" aria-labelledby="account-dialog-title">
      <header class="modal__header"><h2 id="account-dialog-title">添加运营账号</h2><button class="icon-button" type="button" title="关闭" aria-label="关闭" @click="$emit('close')"><X :size="20" /></button></header>
      <div class="modal__body">
        <label class="field"><span>账号名称</span><input v-model="name" maxlength="30" placeholder="例如 充值业务主号" @keyup.enter="save" /></label>
        <p v-if="error" class="form-error">{{ error }}</p>
      </div>
      <footer class="modal__footer"><button class="button button--secondary" type="button" @click="$emit('close')">返回</button><button class="button button--primary" type="button" :disabled="saving" @click="save">{{ saving ? "添加中" : "添加账号" }}</button></footer>
    </section>
  </div>
</template>
