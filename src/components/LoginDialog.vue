<script setup>
import { ref, watch } from "vue";
import { X } from "lucide-vue-next";

const props = defineProps({
  open: { type: Boolean, default: false },
  phoneMasked: { type: String, default: "" },
  verifying: { type: Boolean, default: false }
});
const emit = defineEmits(["close", "verify", "resend"]);
const code = ref("");
const error = ref("");

watch(() => props.open, (open) => {
  if (open) {
    code.value = "";
    error.value = "";
  }
});

function verify() {
  const value = code.value.trim();
  if (!/^\d{4,8}$/.test(value)) {
    error.value = "请输入正确的验证码";
    return;
  }
  error.value = "";
  emit("verify", value);
}
</script>

<template>
  <div v-if="open" class="modal-backdrop" @mousedown.self="$emit('close')">
    <section class="modal modal--login" role="dialog" aria-modal="true" aria-labelledby="login-dialog-title">
      <header class="modal__header">
        <div>
          <h2 id="login-dialog-title">输入验证码</h2>
          <p class="modal__context">{{ phoneMasked }}</p>
        </div>
        <button class="icon-button" type="button" title="关闭" aria-label="关闭" @click="$emit('close')">
          <X :size="20" />
        </button>
      </header>
      <div class="modal__body form-stack">
        <label class="field">
          <span>验证码</span>
          <input
            v-model="code"
            inputmode="numeric"
            maxlength="8"
            autocomplete="one-time-code"
            placeholder="请输入短信验证码"
            @keydown.enter.prevent="verify"
          />
        </label>
        <p v-if="error" class="form-error">{{ error }}</p>
        <button class="text-button login-resend" type="button" :disabled="verifying" @click="$emit('resend')">重新发送</button>
      </div>
      <footer class="modal__footer">
        <button class="button button--secondary" type="button" @click="$emit('close')">返回</button>
        <button class="button button--primary" type="button" :disabled="verifying" @click="verify">
          {{ verifying ? "登录中" : "登录" }}
        </button>
      </footer>
    </section>
  </div>
</template>

