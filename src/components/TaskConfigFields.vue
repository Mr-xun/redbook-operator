<script setup>
import { ref } from "vue";
import { CircleHelp } from "lucide-vue-next";
import HelpDialog from "./HelpDialog.vue";
import TagInput from "./TagInput.vue";

defineProps({
  form: { type: Object, required: true },
  globalAiReady: { type: Boolean, default: false },
  copyTemplates: { type: Array, default: () => [] },
  accounts: { type: Array, default: () => [] }
});

const activeHelp = ref(null);
const helpTopics = {
  scope: {
    title: "采集范围",
    intro: "采集范围决定由哪个账号执行、从哪里找帖子、每次读取多少内容，以及哪些结果不进入工作台。",
    steps: [
      "执行账号：任务只能使用绑定账号的独立登录会话运行，切换账号后不会混用发布记录。",
      "关键词：一次输入一个词，按回车或点击添加生成标签；任务会逐个搜索标签，并按帖子 ID 合并去重。",
      "指定帖子：不执行搜索，直接读取粘贴的帖子链接，适合长期观察固定热门帖或重点帖子。",
      "采集数量：限制本次最多读取的帖子总数；多个关键词共同使用这个总数。",
      "排除词：标题命中任一排除标签时不保存；开启只处理新增内容后，旧帖子只刷新数据，不重复调用 AI 或生成草稿。"
    ],
    notes: ["建议先采集 10–20 条观察命中质量，再增加数量。", "排除词不会删除已经保存的数据，已保存内容可在线索中心手动跳过。"]
  },
  analysis: {
    title: "分析与筛选",
    intro: "分析模式结合内容、发布时间和互动量计算回复价值，并标记需求、咨询、问题和风险。",
    steps: ["未配置模型时选择仅本地规则。", "已配置模型时可选 AI 分析，规则回退。", "回复价值阈值建议从 60 分开始，结果太多时调到 80 分。"],
    notes: ["关闭分析后不会计算回复价值。", "AI 补充要求只约束当前任务，适合说明业务偏好。"]
  },
  comments: {
    title: "用户评论采集",
    intro: "进入匹配帖子读取一级评论和楼中楼，并为高回复价值用户生成定向回复草稿。",
    steps: ["抓取帖子数决定进入多少篇帖子。", "每篇评论数决定单篇最多保存多少条。", "并发页面选择 2 可同时读取两篇帖子；网络稳定时再尝试 3。"],
    notes: ["并发只用于读取，不会并发发送回复。", "并发越高越容易触发页面限流，账号首次使用建议保持 1。"]
  },
  noteDrafts: {
    title: "帖子评论草稿",
    intro: "为帖子本身生成评论；它和回复某个用户的评论是两条不同流程。",
    steps: ["开启后可为全部帖子或仅高回复价值帖子生成文案。", "生成后直接进入发布队列，可编辑、删除、单条发布或自动发布。"],
    notes: ["评论文案最长 500 字。", "自动发布会遵守每日上限、同帖上限和发布间隔。"]
  },
  schedule: {
    title: "执行计划",
    intro: "让启用状态的任务按固定间隔自动采集新帖子和评论。",
    steps: ["先手动执行一次确认关键词和规则。", "结果稳定后开启定时执行并选择间隔。", "可在任务详情随时暂停或恢复。"],
    notes: ["定时任务只采集和生成草稿，不会自动发布。", "频率过高会增加平台验证概率，通常建议 3 小时以上。"]
  }
};
</script>

<template>
  <div class="task-config">
    <section class="form-section">
      <div class="form-section__title">
        <h3>采集范围</h3>
        <button class="help-button" type="button" title="查看采集范围说明" aria-label="查看采集范围说明" @click="activeHelp = helpTopics.scope"><CircleHelp :size="17" /></button>
      </div>
      <div class="segmented" aria-label="任务来源">
        <button type="button" :class="{ active: form.source === 'keyword' }" @click="form.source = 'keyword'">关键词</button>
        <button type="button" :class="{ active: form.source === 'links' }" @click="form.source = 'links'">指定帖子</button>
      </div>

      <div class="form-grid">
        <label class="field">
          <span>任务名称</span>
          <input v-model="form.name" maxlength="40" placeholder="例如 ChatGPT 充值线索" />
        </label>

        <label class="field">
          <span>采集数量</span>
          <select v-model="form.maxNotes">
            <option :value="10">10 条</option>
            <option :value="20">20 条</option>
            <option :value="30">30 条</option>
            <option :value="50">50 条</option>
          </select>
        </label>

        <label v-if="accounts.length" class="field">
          <span>执行账号</span>
          <select v-model="form.accountId">
            <option v-for="account in accounts" :key="account.id" :value="account.id">{{ account.name }}</option>
          </select>
        </label>
      </div>

      <div v-if="form.source === 'keyword'" class="field">
        <span>关键词</span>
        <TagInput v-model="form.query" placeholder="输入关键词后按回车" add-label="添加关键词" :max-items="10" :max-length="30" />
      </div>

      <label v-else class="field">
        <span>指定帖子链接</span>
        <textarea v-model="form.linksText" rows="4" placeholder="每行粘贴一个小红书帖子链接"></textarea>
      </label>

      <div class="field">
        <span>排除词</span>
        <TagInput v-model="form.excludeKeywordsText" placeholder="输入排除词后按回车" add-label="添加排除词" :max-items="20" :max-length="30" />
      </div>

      <label class="check-row">
        <input v-model="form.incrementalOnly" type="checkbox" />
        <span>只分析并生成本次新增内容</span>
      </label>
    </section>

    <section class="form-section">
      <div class="form-section__title">
        <h3>分析与筛选</h3>
        <button class="help-button" type="button" title="查看分析与筛选说明" aria-label="查看分析与筛选说明" @click="activeHelp = helpTopics.analysis"><CircleHelp :size="17" /></button>
      </div>
      <div class="form-grid">
        <label class="field">
          <span>分析模式</span>
          <select v-model="form.aiMode">
            <option value="inherit">继承全局设置</option>
            <option value="ai_fallback">AI 分析，规则回退</option>
            <option value="rules">仅本地规则</option>
            <option value="off">关闭分析</option>
          </select>
        </label>

        <label class="field">
          <span>回复价值阈值</span>
          <select v-model="form.leadThreshold" :disabled="form.aiMode === 'off'">
            <option :value="40">40 分</option>
            <option :value="60">60 分</option>
            <option :value="80">80 分</option>
          </select>
        </label>
      </div>

      <p v-if="form.aiMode === 'ai_fallback' && !globalAiReady" class="form-notice">
        全局 AI 尚未启用，任务将使用本地规则。
      </p>

      <label v-if="['inherit','ai_fallback'].includes(form.aiMode)" class="field">
        <span>AI 补充要求</span>
        <textarea v-model="form.aiPrompt" maxlength="500" rows="3" placeholder="例如优先识别正在询价或支付失败的帖子"></textarea>
      </label>
    </section>

    <section class="form-section">
      <div class="form-section__title">
        <h3>用户评论</h3>
        <button class="help-button" type="button" title="查看用户评论采集说明" aria-label="查看用户评论采集说明" @click="activeHelp = helpTopics.comments"><CircleHelp :size="17" /></button>
      </div>
      <label class="check-row">
        <input v-model="form.captureComments" type="checkbox" />
        <span>抓取帖子评论和楼中楼</span>
      </label>

      <div v-if="form.captureComments" class="form-grid">
        <label class="field">
          <span>抓取帖子数</span>
          <select v-model="form.commentNoteLimit">
            <option :value="1">1 篇</option>
            <option :value="3">3 篇</option>
            <option :value="5">5 篇</option>
            <option :value="10">10 篇</option>
          </select>
        </label>
        <label class="field">
          <span>每篇评论数</span>
          <select v-model="form.maxCommentsPerNote">
            <option :value="10">10 条</option>
            <option :value="20">20 条</option>
            <option :value="30">30 条</option>
            <option :value="50">50 条</option>
          </select>
        </label>
        <label class="field">
          <span>并发页面</span>
          <select v-model="form.commentConcurrency">
            <option :value="1">1 个 · 稳定</option>
            <option :value="2">2 个 · 推荐</option>
            <option :value="3">3 个 · 较快</option>
          </select>
        </label>
      </div>

      <label v-if="form.captureComments" class="check-row">
        <input v-model="form.generateReplyDrafts" type="checkbox" />
        <span>为高回复价值评论生成回复草稿</span>
      </label>

      <template v-if="form.captureComments && form.generateReplyDrafts">
        <label class="field">
          <span>回复文案</span>
          <select v-model="form.replyTemplateSelection">
            <option value="default">跟随用户回复默认文案</option>
            <option value="custom">自定义文案</option>
            <option v-for="template in copyTemplates.filter((item) => item.enabled && ['comment','both'].includes(item.targetType))" :key="template.id" :value="`template:${template.id}`">指定：{{ template.name }}</option>
          </select>
        </label>
        <label v-if="form.replyTemplateSelection === 'custom'" class="field">
          <span>自定义回复</span>
          <textarea v-model="form.replyTemplate" maxlength="500" rows="4" placeholder="可使用 {author} 和 {comment}"></textarea>
          <small>{{ form.replyTemplate.length }}/500</small>
        </label>
      </template>
    </section>

    <section class="form-section">
      <div class="form-section__title">
        <h3>帖子评论</h3>
        <button class="help-button" type="button" title="查看帖子评论草稿说明" aria-label="查看帖子评论草稿说明" @click="activeHelp = helpTopics.noteDrafts"><CircleHelp :size="17" /></button>
      </div>
      <label class="check-row">
        <input v-model="form.generateDrafts" type="checkbox" />
        <span>为帖子生成评论草稿</span>
      </label>

      <label v-if="form.generateDrafts" class="check-row">
        <input v-model="form.highIntentOnly" type="checkbox" />
        <span>仅为高回复价值帖子生成</span>
      </label>

      <template v-if="form.generateDrafts">
        <label class="field">
          <span>帖子评论文案</span>
          <select v-model="form.noteTemplateSelection">
            <option value="default">跟随帖子评论默认文案</option>
            <option value="custom">自定义文案</option>
            <option v-for="template in copyTemplates.filter((item) => item.enabled && ['note','both'].includes(item.targetType))" :key="template.id" :value="`template:${template.id}`">指定：{{ template.name }}</option>
          </select>
        </label>
        <label v-if="form.noteTemplateSelection === 'custom'" class="field">
          <span>自定义评论</span>
          <textarea v-model="form.commentTemplate" maxlength="500" rows="4" placeholder="请输入评论内容，可使用 {title}"></textarea>
          <small>{{ form.commentTemplate.length }}/500</small>
        </label>
      </template>
    </section>

    <section class="form-section">
      <div class="form-section__title">
        <h3>执行计划</h3>
        <button class="help-button" type="button" title="查看执行计划说明" aria-label="查看执行计划说明" @click="activeHelp = helpTopics.schedule"><CircleHelp :size="17" /></button>
      </div>
      <label class="check-row">
        <input v-model="form.scheduleEnabled" type="checkbox" />
        <span>定时执行</span>
      </label>

      <label v-if="form.scheduleEnabled" class="field">
        <span>执行间隔</span>
        <select v-model="form.scheduleIntervalMinutes">
          <option :value="30">每 30 分钟</option>
          <option :value="60">每 1 小时</option>
          <option :value="180">每 3 小时</option>
          <option :value="360">每 6 小时</option>
          <option :value="720">每 12 小时</option>
          <option :value="1440">每天</option>
        </select>
      </label>
    </section>

    <HelpDialog :open="Boolean(activeHelp)" :topic="activeHelp" @close="activeHelp = null" />
  </div>
</template>
