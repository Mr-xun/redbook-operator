let docsDemoPayloadsPromise;

function docsDemoEnabled() {
  return typeof window !== "undefined"
    && new URLSearchParams(window.location.search).get("docsDemo") === "1";
}

async function docsDemoRequest(path, options = {}) {
  if (options.method && options.method !== "GET") {
    throw new Error("演示模式不执行写入操作");
  }
  docsDemoPayloadsPromise ||= fetch("/docs-demo-payloads.json", { cache: "no-store" }).then(async (response) => {
    if (!response.ok) throw new Error("演示数据加载失败");
    return response.json();
  });
  const payloads = await docsDemoPayloadsPromise;
  const pathname = new URL(path, window.location.origin).pathname;
  const mapping = {
    "/api/dashboard": payloads.dashboard,
    "/api/notes": payloads.notes,
    "/api/comments": payloads.comments
  };
  if (!mapping[pathname]) throw new Error("演示模式未配置该操作");
  return JSON.parse(JSON.stringify(mapping[pathname]));
}

async function request(path, options = {}) {
  if (docsDemoEnabled()) return docsDemoRequest(path, options);
  const response = await fetch(path, {
    headers: options.body ? { "Content-Type": "application/json" } : undefined,
    ...options,
    body: options.body ? JSON.stringify(options.body) : undefined
  });

  if (response.status === 204) return null;
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.message || "操作失败");
  return payload;
}

function withQuery(path, query = {}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null && value !== "" && value !== "all") params.set(key, String(value));
  }
  const suffix = params.toString();
  return suffix ? `${path}?${suffix}` : path;
}

export const api = {
  dashboard: () => request("/api/dashboard"),
  openSession: () => request("/api/session/open", { method: "POST" }),
  closeSession: () => request("/api/session/close", { method: "POST" }),
  openNote: (url, target = {}) => request("/api/session/open-note", { method: "POST", body: { url, ...target } }),
  createAccount: (body) => request("/api/accounts", { method: "POST", body }),
  activateAccount: (id) => request(`/api/accounts/${id}/activate`, { method: "POST" }),
  deleteAccount: (id) => request(`/api/accounts/${id}`, { method: "DELETE" }),
  requestSmsCode: () => request("/api/session/request-code", { method: "POST" }),
  verifySmsCode: (code) => request("/api/session/verify-code", { method: "POST", body: { code } }),
  aiProviderKey: (id) => request(`/api/ai/providers/${id}/key`),
  createAiProvider: (body) => request("/api/ai/providers", { method: "POST", body }),
  updateAiProvider: (id, body) => request(`/api/ai/providers/${id}`, { method: "PATCH", body }),
  deleteAiProvider: (id) => request(`/api/ai/providers/${id}`, { method: "DELETE" }),
  activateAiProvider: (id) => request(`/api/ai/providers/${id}/activate`, { method: "POST" }),
  loadAiModels: (id) => request(`/api/ai/providers/${id}/models`, { method: "POST" }),
  testAiProvider: (id) => request(`/api/ai/providers/${id}/test`, { method: "POST" }),
  createCopyTemplate: (body) => request("/api/copy-templates", { method: "POST", body }),
  updateCopyTemplate: (id, body) => request(`/api/copy-templates/${id}`, { method: "PATCH", body }),
  deleteCopyTemplate: (id) => request(`/api/copy-templates/${id}`, { method: "DELETE" }),
  saveOperationSettings: (body) => request("/api/operation-settings", { method: "PUT", body }),
  cleanupData: () => request("/api/data/cleanup", { method: "POST" }),
  createTask: (body) => request("/api/tasks", { method: "POST", body }),
  taskDetail: (id) => request(`/api/tasks/${id}`),
  keywordSuggestions: (id) => request(`/api/tasks/${id}/keyword-suggestions`),
  updateTask: (id, body) => request(`/api/tasks/${id}`, { method: "PATCH", body }),
  updateTaskLifecycle: (id, status) => request(`/api/tasks/${id}/lifecycle`, {
    method: "PATCH",
    body: { status }
  }),
  duplicateTask: (id) => request(`/api/tasks/${id}/duplicate`, { method: "POST" }),
  runTask: (id) => request(`/api/tasks/${id}/run`, { method: "POST" }),
  deleteTask: (id) => request(`/api/tasks/${id}`, { method: "DELETE" }),
  createDraft: (noteId) => request(`/api/notes/${noteId}/draft`, { method: "POST" }),
  createDraftsBatch: (ids) => request("/api/notes/drafts/batch", { method: "POST", body: { ids } }),
  createCommentDraft: (commentId) => request(`/api/comments/${commentId}/draft`, { method: "POST" }),
  createCommentDraftsBatch: (ids) => request("/api/comments/drafts/batch", { method: "POST", body: { ids } }),
  notes: (query) => request(withQuery("/api/notes", query)),
  comments: (query) => request(withQuery("/api/comments", query)),
  deleteNote: (id) => request(`/api/notes/${id}`, { method: "DELETE" }),
  deleteNotesBatch: (ids) => request("/api/notes/delete-batch", { method: "POST", body: { ids } }),
  deleteComment: (id) => request(`/api/comments/${id}`, { method: "DELETE" }),
  deleteCommentsBatch: (ids) => request("/api/comments/delete-batch", { method: "POST", body: { ids } }),
  dismissNote: (id, reason) => request(`/api/notes/${id}/dismiss`, { method: "POST", body: { reason } }),
  restoreNote: (id) => request(`/api/notes/${id}/restore`, { method: "POST" }),
  dismissComment: (id, reason) => request(`/api/comments/${id}/dismiss`, { method: "POST", body: { reason } }),
  restoreComment: (id) => request(`/api/comments/${id}/restore`, { method: "POST" }),
  updateDraft: (id, body) => request(`/api/drafts/${id}`, { method: "PATCH", body }),
  regenerateDraft: (id) => request(`/api/drafts/${id}/regenerate`, { method: "POST" }),
  deleteDraft: (id) => request(`/api/drafts/${id}`, { method: "DELETE" }),
  deleteDraftsBatch: (ids) => request("/api/drafts/delete-batch", { method: "POST", body: { ids } }),
  sendDraft: (id) => request(`/api/drafts/${id}/send`, { method: "POST" }),
  retryDraft: (id) => request(`/api/drafts/${id}/retry`, { method: "POST" }),
  verifyDraft: (id) => request(`/api/drafts/${id}/verify`, { method: "POST" }),
  previewPublishBatch: (ids) => request("/api/publish-batches/preview", { method: "POST", body: { ids } }),
  createPublishBatch: (ids) => request("/api/publish-batches", { method: "POST", body: { ids } }),
  pausePublishBatch: (id) => request(`/api/publish-batches/${id}/pause`, { method: "POST" }),
  resumePublishBatch: (id) => request(`/api/publish-batches/${id}/resume`, { method: "POST" }),
  cancelPublishBatch: (id) => request(`/api/publish-batches/${id}/cancel`, { method: "POST" })
};
