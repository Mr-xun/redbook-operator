<script setup>
import { reactive, watch } from "vue";
import { X } from "lucide-vue-next";

const props = defineProps({
  open: { type: Boolean, default: false },
  settings: { type: Object, default: () => ({}) },
  saving: { type: Boolean, default: false },
  testing: { type: Boolean, default: false }
});
const emit = defineEmits(["close", "save", "test"]);

const form = reactive({
  enabled: false,
  baseUrl: "https://api.openai.com/v1",
  model: "",
  apiKey: "",
  clearApiKey: false
});
const error = reactive({ message: "" });

watch(() => props.open, (open) => {
  if (!open) return;
  Object.assign(form, {
    enabled: Boolean(props.settings.enabled),
    baseUrl: props.settings.baseUrl || "https://api.openai.com/v1",
    model: props.settings.model || "",
    apiKey: "",
    clearApiKey: false
  });
  error.message = "";
});

function payload() {
  return {
    enabled: form.enabled,
    baseUrl: form.baseUrl.trim(),
    model: form.model.trim(),
    apiKey: form.apiKey.trim() || undefined,
    clearApiKey: form.clearApiKey
  };
}

function validate(action) {
  if (!form.baseUrl.trim()) return "请输入接口地址";
  const requiresConnection = action === "test" || form.enabled;
  if (requiresConnection && !form.model.trim()) return "请输入模型名称";
  if (requiresConnection && form.clearApiKey) return "启用或测试前请保留 API Key";
  if (requiresConnection && !props.settings.keyConfigured && !form.apiKey.trim()) return "请输入 API Key";
  return "";
}

function submit(action) {
  error.message = validate(action);
  if (error.message) return;
  emit(action, payload());
}
</script>

<template>
  <div v-if="open" class="modal-backdrop" @mousedown.self="$emit('close')">
    <section class="modal modal--narrow" role="dialog" aria-modal="true" aria-labelledby="ai-settings-title">
      <header class="modal__header">
        <h2 id="ai-settings-title">AI 模型配置</h2>
        <button class="icon-button" type="button" title="关闭" aria-label="关闭" @click="$emit('close')">
          <X :size="20" />
        </button>
      </header>

      <div class="modal__body form-stack">
        <label class="check-row">
          <input v-model="form.enabled" type="checkbox" />
          <span>启用 AI 分析</span>
        </label>

        <label class="field">
          <span>接口地址</span>
          <input v-model="form.baseUrl" inputmode="url" placeholder="https://api.openai.com/v1" />
        </label>

        <label class="field">
          <span>模型名称</span>
          <input v-model="form.model" maxlength="100" placeholder="请输入模型名称" />
        </label>

        <label class="field">
          <span>API Key</span>
          <input
            v-model="form.apiKey"
            type="password"
            maxlength="500"
            autocomplete="new-password"
            :placeholder="settings.keyConfigured ? '已保存，留空不修改' : '请输入 API Key'"
          />
        </label>

        <label v-if="settings.keyConfigured" class="check-row">
          <input v-model="form.clearApiKey" type="checkbox" />
          <span>删除已保存密钥</span>
        </label>

        <p v-if="error.message" class="form-error">{{ error.message }}</p>
      </div>

      <footer class="modal__footer modal__footer--three">
        <button class="button button--secondary" type="button" @click="$emit('close')">返回</button>
        <button class="button button--secondary" type="button" :disabled="testing || saving" @click="submit('test')">
          {{ testing ? "测试中" : "测试连接" }}
        </button>
        <button class="button button--primary" type="button" :disabled="saving || testing" @click="submit('save')">
          {{ saving ? "保存中" : "保存" }}
        </button>
      </footer>
    </section>
  </div>
</template>
