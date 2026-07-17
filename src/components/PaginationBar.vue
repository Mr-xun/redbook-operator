<script setup>
import { ChevronLeft, ChevronRight } from "lucide-vue-next";

const props = defineProps({
  page: { type: Number, required: true },
  pageSize: { type: Number, required: true },
  total: { type: Number, required: true },
  totalPages: { type: Number, required: true },
  loading: { type: Boolean, default: false }
});
const emit = defineEmits(["update:page", "update:page-size"]);

function changePage(page) {
  if (!props.loading && page >= 1 && page <= props.totalPages && page !== props.page) emit("update:page", page);
}
</script>

<template>
  <footer v-if="total" class="pagination-bar" aria-label="分页">
    <span>共 {{ total }} 条</span>
    <label>
      <span>每页</span>
      <select :value="pageSize" :disabled="loading" @change="$emit('update:page-size', Number($event.target.value))">
        <option :value="20">20 条</option>
        <option :value="50">50 条</option>
        <option :value="100">100 条</option>
      </select>
    </label>
    <div class="pagination-bar__pages">
      <button class="icon-button" type="button" title="上一页" aria-label="上一页" :disabled="loading || page <= 1" @click="changePage(page - 1)"><ChevronLeft :size="17" /></button>
      <strong>{{ page }} / {{ totalPages }}</strong>
      <button class="icon-button" type="button" title="下一页" aria-label="下一页" :disabled="loading || page >= totalPages" @click="changePage(page + 1)"><ChevronRight :size="17" /></button>
    </div>
  </footer>
</template>
