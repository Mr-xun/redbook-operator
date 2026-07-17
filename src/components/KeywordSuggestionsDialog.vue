<script setup>
import { ref, watch } from "vue";
import { X } from "lucide-vue-next";
import EmptyState from "./EmptyState.vue";

const props = defineProps({
  open: { type: Boolean, default: false },
  task: { type: Object, default: null },
  result: { type: Object, default: null },
  loading: { type: Boolean, default: false },
  applying: { type: Boolean, default: false }
});
const emit = defineEmits(["close", "apply"]);
const selected = ref([]);

watch(() => props.result, (result) => {
  selected.value = (result?.suggestions || []).map((item) => item.keyword);
}, { immediate: true });

function toggle(keyword, checked) {
  selected.value = checked
    ? [...new Set([...selected.value, keyword])]
    : selected.value.filter((item) => item !== keyword);
}
</script>

<template>
  <div v-if="open" class="modal-backdrop" @mousedown.self="$emit('close')">
    <section class="modal modal--narrow" role="dialog" aria-modal="true" aria-labelledby="keyword-suggestion-title">
      <header class="modal__header"><div><h2 id="keyword-suggestion-title">关键词建议</h2><p class="modal__context">{{ task?.name }}</p></div><button class="icon-button" type="button" title="关闭" aria-label="关闭" @click="$emit('close')"><X :size="20" /></button></header>
      <div class="modal__body">
        <div v-if="loading" class="suggestion-loading"><span class="skeleton skeleton--banner"></span><span class="skeleton skeleton--panel"></span></div>
        <div v-else-if="result?.suggestions?.length" class="suggestion-list">
          <label v-for="item in result.suggestions" :key="item.keyword" class="suggestion-row">
            <input type="checkbox" :checked="selected.includes(item.keyword)" @change="toggle(item.keyword, $event.target.checked)" />
            <span><strong>{{ item.keyword }}</strong><small>{{ item.reason }}</small></span>
          </label>
        </div>
        <EmptyState v-else title="暂无新的关键词建议" />
      </div>
      <footer class="modal__footer"><button class="button button--secondary" type="button" @click="$emit('close')">返回</button><button class="button button--primary" type="button" :disabled="!selected.length || applying" @click="$emit('apply', selected)">{{ applying ? "加入中" : `加入 ${selected.length} 个关键词` }}</button></footer>
    </section>
  </div>
</template>
