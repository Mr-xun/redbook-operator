<script setup>
import { computed, reactive, ref, watch } from "vue";
import { CheckCircle2, Eye, EyeOff, Plus, RefreshCw, Trash2, X } from "lucide-vue-next";
import { api } from "../api.js";
import ConfirmDialog from "./ConfirmDialog.vue";
import StatusBadge from "./StatusBadge.vue";

const props = defineProps({
  open: { type: Boolean, default: false },
  settings: { type: Object, default: () => ({}) }
});
const emit = defineEmits(["close", "changed"]);

const presets = [
  { value: "custom", label: "自定义", apiType: "chat_completions", authMode: "bearer", baseUrl: "", model: "" },
  { value: "openai", label: "OpenAI", apiType: "chat_completions", authMode: "bearer", baseUrl: "https://api.openai.com/v1", model: "" },
  { value: "deepseek", label: "DeepSeek", apiType: "chat_completions", authMode: "bearer", baseUrl: "https://api.deepseek.com", model: "deepseek-v4-flash" },
  { value: "dashscope", label: "通义千问", apiType: "chat_completions", authMode: "bearer", baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1", model: "qwen-plus" },
  { value: "siliconflow", label: "SiliconFlow", apiType: "chat_completions", authMode: "bearer", baseUrl: "https://api.siliconflow.cn/v1", model: "" },
  { value: "anthropic", label: "Anthropic", apiType: "anthropic_messages", authMode: "x_api_key", baseUrl: "https://api.anthropic.com/v1", model: "" },
  { value: "ollama", label: "Ollama", apiType: "chat_completions", authMode: "none", baseUrl: "http://localhost:11434/v1", model: "" }
];
const apiTypes = [
  { value: "chat_completions", label: "Chat Completions" },
  { value: "responses", label: "Responses" },
  { value: "anthropic_messages", label: "Anthropic Messages" }
];
const authModes = [
  { value: "bearer", label: "Bearer Token" },
  { value: "x_api_key", label: "API Key Header" },
  { value: "none", label: "无鉴权" }
];

const providers = ref([]);
const selectedId = ref(null);
const busy = ref("");
const keyLoading = ref(false);
const showApiKey = ref(false);
const deleteConfirmOpen = ref(false);
const feedback = reactive({ type: "", message: "" });
const form = reactive({
  name: "",
  provider: "custom",
  apiType: "chat_completions",
  authMode: "bearer",
  baseUrl: "",
  model: "",
  enabled: false,
  apiKey: "",
  originalApiKey: "",
  keyConfigured: false,
  models: []
});

const selectedProvider = computed(() => providers.value.find((item) => item.id === selectedId.value) || null);
const isNew = computed(() => !selectedId.value);
const needsApiKey = computed(() => form.authMode !== "none");
const currentPreset = computed(() => presets.find((item) => item.value === form.provider) || presets[0]);

watch(() => props.open, (open) => {
  if (!open) {
    form.apiKey = "";
    form.originalApiKey = "";
    showApiKey.value = false;
    deleteConfirmOpen.value = false;
    return;
  }
  providers.value = (props.settings.providers || []).map((item) => ({ ...item, models: [...(item.models || [])] }));
  const target = providers.value.find((item) => item.active) || providers.value[0] || null;
  target ? selectProvider(target.id) : addProvider();
}, { immediate: true });

function setFeedback(message = "", type = "success") {
  feedback.message = message;
  feedback.type = type;
}

function connectionBadgeStatus(status) {
  return status === "ready" ? "completed" : status === "error" ? "error" : "idle";
}

function connectionLabel(status) {
  return status === "ready" ? "已验证" : status === "error" ? "异常" : "未验证";
}

async function selectProvider(id) {
  const provider = providers.value.find((item) => item.id === id);
  if (!provider) return;
  selectedId.value = id;
  Object.assign(form, {
    name: provider.name,
    provider: provider.provider,
    apiType: provider.apiType,
    authMode: provider.authMode,
    baseUrl: provider.baseUrl,
    model: provider.model || "",
    enabled: Boolean(provider.enabled),
    apiKey: "",
    originalApiKey: "",
    keyConfigured: Boolean(provider.keyConfigured),
    models: [...(provider.models || [])]
  });
  showApiKey.value = false;
  setFeedback();
  keyLoading.value = true;
  try {
    const secret = await api.aiProviderKey(id);
    if (selectedId.value !== id || !props.open) return;
    form.apiKey = secret.apiKey || "";
    form.originalApiKey = form.apiKey;
    form.keyConfigured = Boolean(form.apiKey);
  } catch (error) {
    if (selectedId.value === id) setFeedback(`API Key 读取失败：${error.message}`, "error");
  } finally {
    if (selectedId.value === id) keyLoading.value = false;
  }
}

function addProvider() {
  selectedId.value = null;
  Object.assign(form, {
    name: "新模型配置",
    provider: "custom",
    apiType: "chat_completions",
    authMode: "bearer",
    baseUrl: "",
    model: "",
    enabled: false,
    apiKey: "",
    originalApiKey: "",
    keyConfigured: false,
    models: []
  });
  keyLoading.value = false;
  showApiKey.value = false;
  setFeedback();
}

function applyPreset() {
  const preset = currentPreset.value;
  Object.assign(form, {
    name: isNew.value || form.name === "新模型配置" ? preset.label : form.name,
    apiType: preset.apiType,
    authMode: preset.authMode,
    baseUrl: preset.baseUrl,
    model: preset.model,
    models: []
  });
}

function onApiTypeChange() {
  if (form.apiType === "anthropic_messages") form.authMode = "x_api_key";
}

function validate({ requireModel = false } = {}) {
  if (!form.name.trim()) return "请输入配置名称";
  if (!form.baseUrl.trim()) return "请输入接口地址";
  try {
    const url = new URL(form.baseUrl.trim());
    if (!["http:", "https:"].includes(url.protocol)) return "接口地址仅支持 HTTP 或 HTTPS";
  } catch {
    return "请输入正确的接口地址";
  }
  if ((requireModel || form.enabled) && !form.model.trim()) return "请选择或输入模型";
  if ((requireModel || form.enabled) && needsApiKey.value && !form.keyConfigured && !form.apiKey.trim()) return "请输入 API Key";
  return "";
}

function payload() {
  const apiKey = form.apiKey.trim();
  const keyChanged = apiKey !== form.originalApiKey;
  return {
    name: form.name.trim(),
    provider: form.provider,
    apiType: form.apiType,
    authMode: form.authMode,
    baseUrl: form.baseUrl.trim(),
    model: form.model.trim(),
    enabled: Boolean(form.enabled),
    apiKey: keyChanged && apiKey ? apiKey : undefined,
    clearApiKey: keyChanged && !apiKey
  };
}

function replaceLocalProvider(provider) {
  const index = providers.value.findIndex((item) => item.id === provider.id);
  if (index >= 0) providers.value.splice(index, 1, { ...provider });
  else providers.value.push({ ...provider });
  selectedId.value = provider.id;
  form.keyConfigured = Boolean(provider.keyConfigured);
  form.apiKey = form.apiKey.trim();
  form.originalApiKey = form.apiKey;
  showApiKey.value = false;
}

async function saveProvider(options = {}) {
  const message = validate({ requireModel: Boolean(options.requireModel) });
  if (message) {
    setFeedback(message, "error");
    return null;
  }
  busy.value = "save";
  try {
    const saved = selectedId.value
      ? await api.updateAiProvider(selectedId.value, payload())
      : await api.createAiProvider(payload());
    replaceLocalProvider(saved);
    emit("changed");
    if (!options.silent) emit("close");
    return saved;
  } catch (error) {
    setFeedback(error.message, "error");
    return null;
  } finally {
    busy.value = "";
  }
}

async function loadModels() {
  const saved = await saveProvider({ silent: true });
  if (!saved) return;
  busy.value = "models";
  try {
    const result = await api.loadAiModels(saved.id);
    form.models = result.models;
    if (!form.model && result.models.length) form.model = result.models[0];
    const local = providers.value.find((item) => item.id === saved.id);
    if (local) local.models = [...result.models];
    setFeedback(`已加载 ${result.models.length} 个模型`);
    emit("changed");
  } catch (error) {
    setFeedback(error.message, "error");
  } finally {
    busy.value = "";
  }
}

async function testConnection() {
  const saved = await saveProvider({ silent: true, requireModel: true });
  if (!saved) return;
  busy.value = "test";
  try {
    const result = await api.testAiProvider(saved.id);
    const local = providers.value.find((item) => item.id === saved.id);
    if (local) Object.assign(local, { connectionStatus: "ready", connectionMessage: result.message });
    setFeedback(`${result.message} · ${result.model}`);
    emit("changed");
  } catch (error) {
    const local = providers.value.find((item) => item.id === saved.id);
    if (local) Object.assign(local, { connectionStatus: "error", connectionMessage: error.message });
    setFeedback(error.message, "error");
    emit("changed");
  } finally {
    busy.value = "";
  }
}

async function activateProvider() {
  const saved = await saveProvider({ silent: true, requireModel: true });
  if (!saved) return;
  busy.value = "activate";
  try {
    await api.activateAiProvider(saved.id);
    providers.value.forEach((item) => { item.active = item.id === saved.id; });
    setFeedback("已设为当前 AI 配置");
    emit("changed");
  } catch (error) {
    setFeedback(error.message, "error");
  } finally {
    busy.value = "";
  }
}

async function deleteProvider() {
  const provider = selectedProvider.value;
  if (!provider) return;
  deleteConfirmOpen.value = false;
  busy.value = "delete";
  try {
    await api.deleteAiProvider(provider.id);
    providers.value = providers.value.filter((item) => item.id !== provider.id);
    const next = providers.value.find((item) => item.active) || providers.value[0] || null;
    next ? selectProvider(next.id) : addProvider();
    setFeedback("配置已删除");
    emit("changed");
  } catch (error) {
    setFeedback(error.message, "error");
  } finally {
    busy.value = "";
  }
}
</script>

<template>
  <div v-if="open" class="modal-backdrop" @mousedown.self="$emit('close')">
    <section class="modal modal--ai-config" role="dialog" aria-modal="true" aria-labelledby="ai-settings-title">
      <header class="modal__header">
        <div><h2 id="ai-settings-title">AI 模型配置</h2><p class="modal__context">{{ providers.length }} 个服务商配置</p></div>
        <button class="icon-button" type="button" title="关闭" aria-label="关闭" @click="$emit('close')"><X :size="20" /></button>
      </header>

      <div class="ai-config-workbench">
        <aside class="ai-provider-list" aria-label="AI 服务商配置">
          <header><strong>服务商</strong><button class="icon-button icon-button--bordered" type="button" title="新增配置" aria-label="新增配置" @click="addProvider"><Plus :size="17" /></button></header>
          <button
            v-for="provider in providers"
            :key="provider.id"
            type="button"
            :class="['ai-provider-item', { active: provider.id === selectedId }]"
            @click="selectProvider(provider.id)"
          >
            <span><strong>{{ provider.name }}</strong><small>{{ provider.model || "未选择模型" }}</small></span>
            <StatusBadge v-if="provider.active" status="active" label="当前" />
            <StatusBadge v-else :status="connectionBadgeStatus(provider.connectionStatus)" :label="connectionLabel(provider.connectionStatus)" />
          </button>
          <button v-if="!isNew" class="button button--secondary button--small ai-provider-list__add" type="button" @click="addProvider"><Plus :size="15" />新增配置</button>
        </aside>

        <main class="ai-provider-editor">
          <header class="ai-provider-editor__header">
            <div><strong>{{ isNew ? "新增配置" : form.name }}</strong><span>{{ currentPreset.label }} · {{ apiTypes.find((item) => item.value === form.apiType)?.label }}</span></div>
            <StatusBadge v-if="selectedProvider" :status="connectionBadgeStatus(selectedProvider.connectionStatus)" :label="connectionLabel(selectedProvider.connectionStatus)" />
          </header>

          <div class="ai-config-form">
            <label class="field"><span>配置名称</span><input v-model="form.name" maxlength="40" placeholder="例如 OpenAI 主配置" /></label>
            <label class="field"><span>服务商</span><select v-model="form.provider" @change="applyPreset"><option v-for="item in presets" :key="item.value" :value="item.value">{{ item.label }}</option></select></label>
            <label class="field"><span>接口类型</span><select v-model="form.apiType" @change="onApiTypeChange"><option v-for="item in apiTypes" :key="item.value" :value="item.value">{{ item.label }}</option></select></label>
            <label class="field"><span>鉴权方式</span><select v-model="form.authMode"><option v-for="item in authModes" :key="item.value" :value="item.value">{{ item.label }}</option></select></label>
            <label class="field ai-config-form__wide"><span>接口地址</span><input v-model="form.baseUrl" inputmode="url" placeholder="https://api.openai.com/v1" /></label>
            <div class="field ai-config-form__wide">
              <div class="field-label-actions"><label for="ai-model-input">模型</label><button class="text-button" type="button" aria-label="加载模型列表" :disabled="Boolean(busy) || keyLoading" @click="loadModels"><RefreshCw :size="14" />{{ busy === "models" ? "加载中" : "加载模型" }}</button></div>
              <input id="ai-model-input" v-model="form.model" list="ai-model-options" maxlength="100" placeholder="加载列表或手动输入模型名称" />
              <datalist id="ai-model-options"><option v-for="model in form.models" :key="model" :value="model"></option></datalist>
            </div>
            <div class="field ai-config-form__wide">
              <label for="ai-api-key-input">API Key</label>
              <div class="secret-input">
                <input id="ai-api-key-input" v-model="form.apiKey" :type="showApiKey ? 'text' : 'password'" maxlength="500" autocomplete="new-password" :disabled="!needsApiKey || keyLoading" :placeholder="!needsApiKey ? '当前配置不需要密钥' : keyLoading ? '正在读取已保存 Key' : '请输入 API Key'" />
                <button class="secret-input__toggle" type="button" :title="showApiKey ? '隐藏 API Key' : '显示 API Key'" :aria-label="showApiKey ? '隐藏 API Key' : '显示 API Key'" :disabled="!needsApiKey || keyLoading || !form.apiKey" @click="showApiKey = !showApiKey">
                  <EyeOff v-if="showApiKey" :size="17" />
                  <Eye v-else :size="17" />
                </button>
              </div>
            </div>
            <label class="check-row ai-config-form__wide"><input v-model="form.enabled" type="checkbox" /><span>启用此配置</span></label>
          </div>

          <div v-if="feedback.message" :class="['ai-config-feedback', `ai-config-feedback--${feedback.type}`]">
            <CheckCircle2 v-if="feedback.type === 'success'" :size="17" /><span>{{ feedback.message }}</span>
          </div>

          <footer class="ai-provider-editor__actions">
            <button v-if="selectedProvider && providers.length > 1" class="icon-button icon-button--bordered icon-button--danger" type="button" title="删除配置" aria-label="删除配置" :disabled="Boolean(busy)" @click="deleteConfirmOpen = true"><Trash2 :size="16" /></button>
            <span></span>
            <button class="button button--secondary" type="button" :disabled="Boolean(busy) || keyLoading" @click="testConnection">{{ busy === "test" ? "验证中" : "验证连接" }}</button>
            <button v-if="!selectedProvider?.active" class="button button--secondary" type="button" :disabled="Boolean(busy) || keyLoading" @click="activateProvider">设为当前</button>
            <button class="button button--primary" type="button" :disabled="Boolean(busy) || keyLoading" @click="saveProvider()">{{ busy === "save" ? "保存中" : "保存配置" }}</button>
          </footer>
        </main>
      </div>
    </section>
    <ConfirmDialog
      :open="deleteConfirmOpen"
      title="删除 AI 配置"
      :description="`确认删除「${selectedProvider?.name || '当前配置'}」？已保存的 API Key 也会一并删除。`"
      confirm-label="删除配置"
      tone="danger"
      @close="deleteConfirmOpen = false"
      @confirm="deleteProvider"
    />
  </div>
</template>
