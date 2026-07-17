<script setup>
import { Inbox } from "lucide-vue-next";

defineProps({
  title: { type: String, required: true },
  actionLabel: { type: String, default: "" }
});

defineEmits(["action"]);
</script>

<template>
  <div class="empty-state">
    <div class="empty-state__visual" aria-hidden="true">
      <div class="empty-state__sheet empty-state__sheet--back"></div>
      <div class="empty-state__sheet empty-state__sheet--front">
        <Inbox :size="30" :stroke-width="1.7" />
      </div>
    </div>
    <strong>{{ title }}</strong>
    <button v-if="actionLabel" class="button button--secondary button--compact" type="button" @click="$emit('action')">
      {{ actionLabel }}
    </button>
  </div>
</template>

