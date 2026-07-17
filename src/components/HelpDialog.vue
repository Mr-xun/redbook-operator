<script setup>
import { X } from "lucide-vue-next";

defineProps({
  open: { type: Boolean, default: false },
  topic: { type: Object, default: null }
});

defineEmits(["close"]);
</script>

<template>
  <div v-if="open && topic" class="modal-backdrop" @mousedown.self="$emit('close')">
    <section class="modal modal--help" role="dialog" aria-modal="true" aria-labelledby="help-dialog-title">
      <header class="modal__header">
        <h2 id="help-dialog-title">{{ topic.title }}</h2>
        <button class="icon-button" type="button" title="关闭" aria-label="关闭" @click="$emit('close')">
          <X :size="20" />
        </button>
      </header>

      <div class="modal__body help-guide">
        <p class="help-guide__intro">{{ topic.intro }}</p>
        <section v-if="topic.steps?.length">
          <h3>怎么设置</h3>
          <ol>
            <li v-for="step in topic.steps" :key="step">{{ step }}</li>
          </ol>
        </section>
        <section v-if="topic.notes?.length">
          <h3>注意事项</h3>
          <ul>
            <li v-for="note in topic.notes" :key="note">{{ note }}</li>
          </ul>
        </section>
      </div>

      <footer class="modal__footer">
        <button class="button button--primary" type="button" @click="$emit('close')">知道了</button>
      </footer>
    </section>
  </div>
</template>
