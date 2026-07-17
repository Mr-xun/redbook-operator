<script setup>
import { computed, ref } from "vue";
import { Plus, X } from "lucide-vue-next";

const props = defineProps({
  modelValue: { type: String, default: "" },
  placeholder: { type: String, default: "输入内容" },
  addLabel: { type: String, default: "添加" },
  maxItems: { type: Number, default: 10 },
  maxLength: { type: Number, default: 30 }
});
const emit = defineEmits(["update:modelValue"]);
const input = ref("");
const error = ref("");

const tags = computed(() => splitValues(props.modelValue));

function splitValues(value) {
  return String(value || "")
    .split(/[、,，\r\n]+/u)
    .map((item) => item.trim())
    .filter(Boolean)
    .filter((item, index, values) => values.indexOf(item) === index);
}

function add() {
  const candidate = input.value.trim();
  if (!candidate) {
    error.value = "请输入内容";
    return;
  }
  if (/[、,，\r\n]/u.test(candidate)) {
    error.value = "一次只能添加一条";
    return;
  }
  if (candidate.length > props.maxLength) {
    error.value = `单条不能超过 ${props.maxLength} 个字符`;
    return;
  }
  if (tags.value.includes(candidate)) {
    error.value = "这条内容已经添加";
    return;
  }
  const next = [...tags.value, candidate];
  if (next.length > props.maxItems) {
    error.value = `最多添加 ${props.maxItems} 条`;
    return;
  }
  emit("update:modelValue", next.join("\n"));
  input.value = "";
  error.value = "";
}

function remove(tag) {
  emit("update:modelValue", tags.value.filter((item) => item !== tag).join("\n"));
  error.value = "";
}

function handleKeydown(event) {
  if (event.isComposing) return;
  if (event.key === "Enter") {
    event.preventDefault();
    add();
  } else if (event.key === "Backspace" && !input.value && tags.value.length) {
    remove(tags.value[tags.value.length - 1]);
  }
}
</script>

<template>
  <div class="tag-input">
    <div class="tag-input__control">
      <div v-if="tags.length" class="tag-input__tags">
        <span v-for="tag in tags" :key="tag" class="entry-tag">
          {{ tag }}
          <button type="button" :title="`删除 ${tag}`" :aria-label="`删除 ${tag}`" @click="remove(tag)"><X :size="13" /></button>
        </span>
      </div>
      <div class="tag-input__entry">
        <input v-model="input" :maxlength="maxLength * maxItems" :placeholder="placeholder" @keydown="handleKeydown" />
        <button class="button button--secondary button--small" type="button" :disabled="tags.length >= maxItems" @click="add"><Plus :size="14" />{{ addLabel }}</button>
      </div>
    </div>
    <div class="tag-input__meta"><span v-if="error" class="form-error">{{ error }}</span><small>{{ tags.length }}/{{ maxItems }}</small></div>
  </div>
</template>
