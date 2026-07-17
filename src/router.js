import { createRouter, createWebHistory } from "vue-router";

const routeAnchor = { render: () => null };

export const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    { path: "/", redirect: "/overview" },
    { path: "/overview", name: "overview", component: routeAnchor, meta: { view: "overview" } },
    { path: "/tasks", name: "tasks", component: routeAnchor, meta: { view: "tasks" } },
    { path: "/runs", name: "runs", component: routeAnchor, meta: { view: "runs" } },
    { path: "/leads/posts", name: "lead-posts", component: routeAnchor, meta: { view: "notes", leadView: "notes" } },
    { path: "/leads/comments", name: "lead-comments", component: routeAnchor, meta: { view: "notes", leadView: "comments" } },
    { path: "/reviews/queue", name: "review-queue", component: routeAnchor, meta: { view: "drafts", draftView: "queue" } },
    { path: "/reviews/library", name: "review-library", component: routeAnchor, meta: { view: "library", draftView: "library" } },
    { path: "/settings", name: "settings", component: routeAnchor, meta: { view: "settings" } },
    { path: "/:pathMatch(.*)*", redirect: "/overview" }
  ],
  scrollBehavior: () => ({ top: 0 })
});

router.afterEach((to) => {
  const title = {
    overview: "总览",
    tasks: "采集任务",
    runs: "运行记录",
    notes: "线索中心",
    drafts: "发布队列",
    library: "文案库",
    settings: "设置"
  }[to.meta.view] || "红薯工作台";
  document.title = `${title} - 红薯工作台`;
});
