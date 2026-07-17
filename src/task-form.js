export const DEFAULT_COMMENT_TEMPLATE = "135元充到本人账号，有售后保障，有需要可以了解。1【全文复制→开启🍠】 8月13日前进入，\"AI低价路子学习分享群\"一起来聊 MU5918 :/#d🍣🍆🥯🥒🧁🐤😗🍓😙🥯🐱🍍";

export function createTaskForm(task = null, defaults = {}) {
  return {
    name: task?.name || "",
    source: task?.source || "keyword",
    query: task?.query || "",
    linksText: (task?.urls || []).join("\n"),
    maxNotes: task?.maxNotes || 20,
    scheduleEnabled: Boolean(task?.scheduleIntervalMinutes),
    scheduleIntervalMinutes: task?.scheduleIntervalMinutes || 60,
    aiMode: task?.aiMode || "inherit",
    leadThreshold: task?.leadThreshold ?? 60,
    excludeKeywordsText: (task?.excludeKeywords || []).join("\n"),
    aiPrompt: task?.aiPrompt || "",
    captureComments: task?.captureComments !== false,
    commentNoteLimit: task?.commentNoteLimit || 3,
    maxCommentsPerNote: task?.maxCommentsPerNote || 20,
    commentConcurrency: task?.commentConcurrency || 1,
    incrementalOnly: task?.incrementalOnly !== false,
    accountId: task?.accountId || defaults.accountId || "default",
    generateReplyDrafts: task?.generateReplyDrafts !== false,
    replyTemplateId: task?.replyTemplateId || defaults.replyTemplateId || "default-promotion",
    replyTemplate: task?.replyTemplate || task?.commentTemplate || DEFAULT_COMMENT_TEMPLATE,
    generateDrafts: task?.generateDrafts !== false,
    highIntentOnly: task?.draftFilter !== "all",
    noteTemplateId: task?.noteTemplateId || defaults.noteTemplateId || "default-promotion",
    commentTemplate: task?.commentTemplate || DEFAULT_COMMENT_TEMPLATE
  };
}

function splitTerms(value) {
  return value
    .split(/[、,，\r\n]+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

export function validateTaskForm(form) {
  const urls = form.linksText.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const keywords = splitTerms(form.query);
  if (!form.name.trim()) return "请输入任务名称";
  if (form.source === "keyword" && !keywords.length) return "请至少输入一个关键词";
  if (form.source === "keyword" && keywords.length > 10) return "关键词最多填写 10 条";
  if (form.source === "links" && !urls.length) return "请至少输入一篇指定帖子链接";
  if (form.generateDrafts && !form.noteTemplateId && !form.commentTemplate.trim()) return "请选择文案或输入评论草稿";
  if (form.captureComments && form.generateReplyDrafts && !form.replyTemplateId && !form.replyTemplate.trim()) return "请选择文案或输入用户回复草稿";
  return "";
}

export function taskFormPayload(form) {
  const urls = form.linksText.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  return {
    name: form.name.trim(),
    source: form.source,
    query: form.source === "keyword" ? splitTerms(form.query).join("\n") : null,
    urls: form.source === "links" ? urls : [],
    maxNotes: Number(form.maxNotes),
    scheduleIntervalMinutes: form.scheduleEnabled ? Number(form.scheduleIntervalMinutes) : null,
    aiMode: form.aiMode,
    leadThreshold: Number(form.leadThreshold),
    excludeKeywords: splitTerms(form.excludeKeywordsText),
    aiPrompt: form.aiPrompt.trim() || null,
    captureComments: form.captureComments,
    commentNoteLimit: Number(form.commentNoteLimit),
    maxCommentsPerNote: Number(form.maxCommentsPerNote),
    commentConcurrency: Number(form.commentConcurrency),
    incrementalOnly: form.incrementalOnly,
    accountId: form.accountId,
    generateReplyDrafts: form.captureComments && form.generateReplyDrafts,
    replyTemplateId: form.captureComments && form.generateReplyDrafts ? form.replyTemplateId || null : null,
    replyTemplate: form.captureComments && form.generateReplyDrafts && !form.replyTemplateId ? form.replyTemplate.trim() : null,
    generateDrafts: form.generateDrafts,
    draftFilter: form.highIntentOnly ? "high_intent" : "all",
    noteTemplateId: form.generateDrafts ? form.noteTemplateId || null : null,
    commentTemplate: form.generateDrafts && !form.noteTemplateId ? form.commentTemplate.trim() : null
  };
}
