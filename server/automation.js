import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import {
  applyOpportunitySignals,
  createDraftVariants,
  evaluateDraftRisk,
  metricValue as parseMetricValue,
  renderTemplate
} from "./content.js";

const XHS_HOME = "https://www.xiaohongshu.com/explore";

export function splitTaskKeywords(value, limit = 10) {
  return String(value || "")
    .split(/[、,，\r\n]+/u)
    .map((keyword) => keyword.trim())
    .filter(Boolean)
    .filter((keyword, index, values) => values.indexOf(keyword) === index)
    .slice(0, limit);
}

export function normalizeXhsUrl(value) {
  const url = new URL(value);
  if (url.protocol !== "https:" || url.hostname !== "www.xiaohongshu.com") {
    throw new Error("仅支持打开小红书网页链接");
  }
  return url.href;
}

export function truncateComment(value, limit = 500) {
  const text = String(value || "");
  if (text.length <= limit) return text;
  const truncated = text.slice(0, limit);
  return /[\uD800-\uDBFF]$/.test(truncated) ? truncated.slice(0, -1) : truncated;
}

export function parseXhsTime(value, referenceDate = new Date()) {
  const text = String(value || "").replace(/\s+/g, "").trim();
  if (!text) return null;
  const date = new Date(referenceDate);

  if (text === "刚刚") return date.toISOString();
  if (text === "今天") {
    date.setHours(12, 0, 0, 0);
    return date.toISOString();
  }
  let match = text.match(/^(\d+)分钟前$/);
  if (match) return new Date(date.getTime() - Number(match[1]) * 60_000).toISOString();
  match = text.match(/^(\d+)小时前$/);
  if (match) return new Date(date.getTime() - Number(match[1]) * 3_600_000).toISOString();
  match = text.match(/^(\d+)天前$/);
  if (match) return new Date(date.getTime() - Number(match[1]) * 86_400_000).toISOString();
  match = text.match(/^昨天(?:(\d{1,2}):(\d{2}))?$/);
  if (match) {
    date.setDate(date.getDate() - 1);
    date.setHours(Number(match[1] || 0), Number(match[2] || 0), 0, 0);
    return date.toISOString();
  }
  match = text.match(/^(?:(\d{4})[-/.])?(\d{1,2})[-/.](\d{1,2})$/);
  if (match) {
    const hasYear = Boolean(match[1]);
    const year = Number(match[1] || date.getFullYear());
    const parsed = new Date(year, Number(match[2]) - 1, Number(match[3]), 12, 0, 0, 0);
    if (!hasYear && parsed.getTime() > date.getTime() + 31 * 86_400_000) {
      parsed.setFullYear(parsed.getFullYear() - 1);
    }
    return parsed.toISOString();
  }
  return null;
}

/**
 * 将搜索结果卡片快照转换成持久化所需的笔记数据。
 * 页面读取与数据清洗分开，便于在页面结构变化时独立验证解析规则。
 */
export function parseSearchResultSnapshots(snapshots, limit, baseUrl) {
  const notes = new Map();
  const normalizedLimit = Math.max(0, Number(limit) || 0);

  for (const snapshot of snapshots) {
    const candidateHrefs = [
      snapshot.titleHref,
      snapshot.coverHref,
      snapshot.exploreHref
    ].filter(Boolean);
    const idMatch = candidateHrefs.join(" ").match(/\/(?:explore|search_result)\/([0-9a-f]{24})/i);
    if (!idMatch) continue;

    const noteId = idMatch[1];
    const tokenHref = candidateHrefs.find((href) => href.includes("xsec_token="));
    const sourceHref = tokenHref || candidateHrefs[0];
    const sourceUrl = new URL(sourceHref, baseUrl).href;
    const authorUrl = snapshot.authorHref ? new URL(snapshot.authorHref, baseUrl).href : null;
    const rawAuthorText = String(snapshot.authorText || "").trim();
    const rawAuthor = (snapshot.authorName || rawAuthorText || "").trim();
    const publishedAtText = rawAuthorText.match(/(?:刚刚|今天|昨天(?:\d{1,2}:\d{2})?|\d{1,2}[-/.]\d{1,2}|\d+\s*(?:分钟前|小时前|天前))\s*$/u)?.[0]?.trim() || null;
    const authorName = rawAuthor
      .replace(/\s*(?:刚刚|今天|昨天(?:\d{1,2}:\d{2})?|\d{1,2}[-/.]\d{1,2}|\d+\s*(?:分钟前|小时前|天前))\s*$/u, "")
      .trim() || "未知作者";
    const title = (snapshot.title || "").replace(/[\r\n]+/g, " ").trim() || "未命名笔记";
    const current = notes.get(noteId);

    notes.set(noteId, {
      noteId,
      title: title.length > 1 ? title.slice(0, 180) : current?.title || "未命名笔记",
      authorName: authorName !== "未知作者" ? authorName : current?.authorName || authorName,
      authorUrl: authorUrl || current?.authorUrl || null,
      sourceUrl: sourceUrl.includes("xsec_token=") ? sourceUrl : current?.sourceUrl || sourceUrl,
      canonicalUrl: `https://www.xiaohongshu.com/explore/${noteId}`,
      coverUrl: snapshot.coverUrl || current?.coverUrl || null,
      metricsText: (snapshot.metricsText || "").trim() || current?.metricsText || null,
      publishedAtText: publishedAtText || current?.publishedAtText || null,
      publishedAt: parseXhsTime(publishedAtText) || current?.publishedAt || null
    });
  }

  return Array.from(notes.values()).slice(0, normalizedLimit);
}

export function parseCommentSnapshots(snapshots, limit, baseUrl, referenceDate = new Date()) {
  const comments = new Map();
  for (const snapshot of snapshots) {
    if (snapshot.isOwn) continue;
    const commentId = String(snapshot.commentId || "").replace(/^comment-/, "");
    const content = String(snapshot.content || "").replace(/\s+/g, " ").trim();
    if (!commentId || !content) continue;
    const likeText = String(snapshot.likeText || "").trim();
    const replyText = String(snapshot.replyText || "").trim();
    comments.set(commentId, {
      commentId,
      parentCommentId: snapshot.parentCommentId?.replace(/^comment-/, "") || null,
      authorId: snapshot.authorId || null,
      authorName: String(snapshot.authorName || "未知用户").trim() || "未知用户",
      authorUrl: snapshot.authorHref ? new URL(snapshot.authorHref, baseUrl).href : null,
      content: content.slice(0, 500),
      publishedAtText: snapshot.publishedAtText || null,
      publishedAt: parseXhsTime(snapshot.publishedAtText, referenceDate),
      location: snapshot.location || null,
      likeCount: /^\d+$/.test(likeText) ? Number(likeText) : 0,
      replyCount: /^\d+$/.test(replyText) ? Number(replyText) : 0,
      isReply: Boolean(snapshot.isReply)
    });
    if (comments.size >= limit) break;
  }
  return Array.from(comments.values());
}

export function classifyCommentIntent(content, noteTitle = "") {
  const text = String(content || "").replace(/\s+/g, " ").trim();
  const context = `${text} ${noteTitle}`;
  let score = 0;
  const reasons = [];
  let category = "irrelevant";

  if (/(求(?:个|一个)?(?:推荐|链接|助|代充|代冲|带充|带冲|充值)|想要|需要|谁有|有渠道|带带|怎么买|怎么充|哪里(?:充|冲|有(?:gpt|chatgpt|plus|会员))|在(?:哪|哪里)找|能充吗|有拼的吗|有(?:没有|无)?(?:代(?:充|冲)|链接)|代(?:充|冲).{0,6}(?:吗|么|有吗))/i.test(text)) {
    score += 60;
    reasons.push("明确需求");
    category = "need";
  }
  if (/(怎么|如何|多少|价格|靠谱吗|可以吗|能不能|吗[？?]?|[？?])/i.test(text)) {
    score += 30;
    reasons.push("主动咨询");
    if (category === "irrelevant") category = "inquiry";
  }
  if (/(失败|拒绝|不能用|用不了|卡住|支付不了|付款不了|订阅不了|充不了|报错)/i.test(text)) {
    score += 50;
    reasons.push("遇到问题");
    category = "problem";
  }
  if (/(充值|代充|订阅|plus|gpt|会员)/i.test(context)) score += 20;
  if (/(已经解决|搞定了|充好了|成功了|自己充上|不用了)/i.test(text)) {
    score = 0;
    reasons.length = 0;
    reasons.push("需求已经解决");
    category = "solved";
  } else if (/(接单|低价代充|加我|私我|主页|只要.{0,8}\d+)/i.test(text)) {
    score = 0;
    reasons.length = 0;
    reasons.push("同行推广");
    category = "peer_promo";
  }

  return {
    leadScore: Math.min(100, Math.max(0, score)),
    leadReason: reasons.join("、") || null,
    leadCategory: category
  };
}

/**
 * 基于标题识别明确求助、支付失败和购买意向，过滤成功分享与同行推广。
 * 分数只用于排序和生成草稿，最终是否参与讨论由用户在线索中心决定。
 */
export function classifyLeadIntent(title) {
  const text = (title || "").replace(/\s+/g, " ").trim();
  let score = 0;
  const reasons = [];
  let category = "irrelevant";

  if (/(求|有无|有没有|有人知道|哪里|哪家|谁有|想找|需要|求推荐|求代充)/i.test(text)) {
    score += 3;
    reasons.push("明确需求");
  }
  if (/(失败|不了|不成功|被拒|报错|支付|付款|订阅失败|充值失败)/i.test(text)) {
    score += 2;
    reasons.push("遇到问题");
  }
  if (/(靠谱吗|怎么|如何|多少|吗[？?]?|[？?])/i.test(text)) {
    score += 2;
    reasons.push("主动咨询");
  }
  if (/(充值|代充|订阅|Plus|升级)/i.test(text)) score += 1;
  if (/(终于成功|成功了|已开通|正规开通|自己.{0,8}(?:跑通|直充|充值|订阅)|不想找代充)/i.test(text)) {
    score = 0;
    reasons.length = 0;
    reasons.push("需求已经解决");
    category = "solved";
  } else if (/(只要.{0,8}[0-9０-９]|直接到你账号|接单|升级到Plus)/i.test(text)) {
    score -= 4;
    reasons.push("同行推广");
    category = "peer_promo";
  }

  if (category !== "peer_promo") {
    if (score >= 3) category = "need";
    else if (score >= 2) category = "inquiry";
  }

  return {
    leadScore: Math.min(100, Math.max(0, score) * 20),
    leadReason: reasons.join("、") || null,
    leadCategory: category
  };
}

export class BrowserAutomation {
  constructor({ profileDir, repository, aiService = null, phone = "", sessionCheckTimeoutMs = 8_000 }) {
    this.profileDir = profileDir;
    this.dataDir = resolve(profileDir, "..");
    this.repository = repository;
    this.aiService = aiService;
    this.phone = phone;
    this.context = null;
    this.page = null;
    this.lastError = null;
    this.smsRequested = false;
    this.verificationRequired = false;
    this.runningTasks = new Set();
    this.browserOperation = null;
    this.currentUser = null;
    this.sessionCheckTimeoutMs = sessionCheckTimeoutMs;
  }

  async openSession() {
    if (this.context && this.page && !this.page.isClosed()) {
      await this.page.bringToFront();
      return this.getSessionState();
    }

    const account = this.repository.getActiveAccount();
    this.profileDir = resolve(this.dataDir, account?.profileKey || "browser-profile");
    await mkdir(this.profileDir, { recursive: true });
    this.context = await chromium.launchPersistentContext(this.profileDir, {
      headless: false,
      viewport: { width: 1360, height: 860 },
      locale: "zh-CN"
    });
    this.context.on("close", () => {
      this.context = null;
      this.page = null;
    });

    this.page = this.context.pages()[0] || await this.context.newPage();
    await this.page.goto(XHS_HOME, { waitUntil: "domcontentloaded", timeout: 30_000 });
    try {
      await this.openLoginPanelWhenNeeded();
      await this.prefillPhone();
    } catch {
      // 登录面板可能在首屏资源加载后才可交互，窗口保持打开并允许验证码接口重试。
    }
    this.repository.addAudit("session_opened", "session", null, "已打开小红书登录窗口");
    return this.getSessionState();
  }

  async closeSession() {
    if (this.context) await this.context.close();
    this.context = null;
    this.page = null;
    this.smsRequested = false;
    this.verificationRequired = false;
    this.repository.addAudit("session_closed", "session", null, "已关闭小红书浏览器");
    return this.getSessionState();
  }

  async switchAccount(accountId) {
    if (this.browserOperation) throw new Error(`浏览器正在${this.browserOperation}，请稍后再试`);
    if (!this.repository.getAccount(accountId)) throw new Error("账号不存在");
    if (this.context) await this.closeSession();
    this.currentUser = null;
    const account = this.repository.activateAccount(accountId);
    this.profileDir = resolve(this.dataDir, account.profileKey);
    return account;
  }

  async detectCurrentUserIdentity(page = this.page) {
    if (!page || page.isClosed()) return null;
    return page.evaluate(() => {
      const unwrap = (value) => {
        if (!value || typeof value !== "object") return value;
        return value.value || value._value || value;
      };
      const state = window.__INITIAL_STATE__ || {};
      const candidates = [
        state.user?.userInfo,
        state.user?.loginInfo,
        state.user?.userPageData?.basicInfo,
        unwrap(state.user?.userInfo),
        unwrap(state.user?.loginInfo),
        unwrap(state.user?.userPageData)?.basicInfo
      ].map(unwrap).filter(Boolean);
      let userId = null;
      let userName = null;

      for (const candidate of candidates) {
        userId ||= candidate.userId || candidate.user_id || candidate.userid || candidate.id || null;
        userName ||= candidate.nickname || candidate.nickName || candidate.userName || candidate.name || null;
      }

      const profileLinks = Array.from(document.querySelectorAll('a[href*="/user/profile/"]'));
      const navigationProfile = profileLinks.find((link) => (
        !link.closest("#noteContainer, .note-container, .comments-container, .comment-item")
        && link.closest('header, nav, [class*="side-bar"], [class*="sidebar"], [class*="user-info"], [class*="user-wrapper"]')
      ));
      if (navigationProfile) {
        userId ||= navigationProfile.getAttribute("href")?.match(/\/user\/profile\/([^/?]+)/)?.[1] || null;
        userName ||= navigationProfile.querySelector("img")?.getAttribute("alt")
          || (navigationProfile.textContent || "").trim()
          || null;
      }

      return userId || userName ? {
        userId: userId ? String(userId) : null,
        userName: userName ? String(userName).trim() : null
      } : null;
    });
  }

  rememberCurrentUser(identity) {
    if (!identity?.userId && !identity?.userName) return this.currentUser;
    this.currentUser = {
      userId: identity.userId || this.currentUser?.userId || null,
      userName: identity.userName || this.currentUser?.userName || null
    };
    const account = this.repository?.getActiveAccount();
    if (account) this.repository.updateAccountIdentity(account.id, this.currentUser);
    this.repository?.deleteOwnComments(this.currentUser);
    return this.currentUser;
  }

  async openNote(url, target = null) {
    const targetUrl = normalizeXhsUrl(url);
    if (this.browserOperation) throw new Error(`浏览器正在${this.browserOperation}，请稍后再试`);
    if (!this.context || !this.page || this.page.isClosed()) await this.openSession();

    const session = await this.getSessionState();
    if (session.status !== "ready") throw new Error("请先完成小红书登录");
    this.browserOperation = target?.targetCommentId ? "定位评论" : "打开帖子";

    try {
      await this.page.goto(targetUrl, { waitUntil: "domcontentloaded", timeout: 30_000 });
      if (this.page.url().includes("/404")) throw new Error("笔记链接已失效，请重新采集");
      if (target?.targetCommentId) {
        const comment = await this.locateCommentTarget(target);
        await comment.evaluate((element) => {
          const previousOutline = element.style.outline;
          const previousBackground = element.style.backgroundColor;
          const previousOffset = element.style.outlineOffset;
          element.style.outline = "3px solid #6258f4";
          element.style.outlineOffset = "4px";
          element.style.backgroundColor = "#f0efff";
          window.setTimeout(() => {
            element.style.outline = previousOutline;
            element.style.outlineOffset = previousOffset;
            element.style.backgroundColor = previousBackground;
          }, 5_000);
        });
      }
      await this.page.bringToFront();
      this.repository.addAudit(
        target?.targetCommentId ? "comment_located" : "note_opened",
        target?.targetCommentId ? "comment" : "note",
        target?.targetCommentId || null,
        target?.targetCommentId ? "已在运营浏览器定位原评论" : "已在运营浏览器打开帖子"
      );
      return this.getSessionState();
    } catch (error) {
      throw new Error(this.errorMessage(error));
    } finally {
      this.browserOperation = null;
    }
  }

  async getSessionState() {
    const checkedAt = new Date().toISOString();
    const account = this.repository?.getActiveAccount?.() || null;
    if (!this.context || !this.page || this.page.isClosed()) {
      return {
        status: this.lastError ? "error" : "idle",
        browserOpen: false,
        currentUrl: null,
        message: this.lastError || "浏览器未打开",
        phoneConfigured: Boolean(this.phone),
        phoneMasked: this.maskPhone(),
        smsRequested: false,
        verificationRequired: false,
        account,
        checkedAt
      };
    }

    try {
      const currentUrl = this.page.url();
      const loginRequired = await this.withTimeout(
        this.page.evaluate(() => {
          const bodyText = document.body?.innerText || "";
          const loginInput = document.querySelector(
            'input[placeholder*="手机号"], input[placeholder*="登录探索更多内容"]'
          );
          return Boolean(loginInput) || bodyText.includes("登录后推荐更懂你的笔记");
        }),
        this.sessionCheckTimeoutMs,
        "检查小红书登录状态超时，请关闭并重新打开浏览器"
      );
      if (!loginRequired && !this.currentUser?.userId) {
        const identity = await this.detectCurrentUserIdentity().catch(() => null);
        if (identity) this.rememberCurrentUser(identity);
      }

      this.lastError = null;
      return {
        status: loginRequired ? "awaiting_login" : "ready",
        browserOpen: true,
        currentUrl,
        message: loginRequired
          ? this.verificationRequired
            ? "请在浏览器完成安全验证"
            : this.smsRequested
              ? "验证码已发送"
              : this.phone
                ? "手机号已填入"
                : "请在浏览器扫码或使用验证码登录"
          : "账号已连接",
        phoneConfigured: Boolean(this.phone),
        phoneMasked: this.maskPhone(),
        smsRequested: loginRequired && this.smsRequested,
        verificationRequired: loginRequired && this.verificationRequired,
        account: this.repository?.getActiveAccount?.() || null,
        checkedAt
      };
    } catch (error) {
      this.lastError = this.errorMessage(error);
      return {
        status: "error",
        browserOpen: true,
        currentUrl: null,
        message: this.lastError,
        phoneConfigured: Boolean(this.phone),
        phoneMasked: this.maskPhone(),
        smsRequested: this.smsRequested,
        verificationRequired: this.verificationRequired,
        account: this.repository?.getActiveAccount?.() || null,
        checkedAt
      };
    }
  }

  async requestSmsCode() {
    if (!this.phone) throw new Error("请先配置登录手机号");
    if (!this.context || !this.page || this.page.isClosed()) await this.openSession();

    await this.openLoginPanelWhenNeeded();
    await this.prefillPhone();

    const trigger = await this.findFirstVisible([
      'button:has-text("获取验证码")',
      '[class*="code"]:has-text("获取验证码")',
      'text="获取验证码"'
    ]);
    if (!trigger) throw new Error("当前登录页未找到验证码入口");

    await trigger.click();
    await this.page.waitForTimeout(700);
    const pageText = await this.page.locator("body").innerText();
    this.verificationRequired = /安全验证|拖动滑块|完成验证|异常验证/.test(pageText);
    this.smsRequested = !this.verificationRequired;
    this.repository.addAudit(
      "sms_requested",
      "session",
      null,
      this.verificationRequired ? "登录需要安全验证" : "已请求登录验证码"
    );
    await this.page.bringToFront();
    return this.getSessionState();
  }

  async submitSmsCode(code) {
    if (!this.context || !this.page || this.page.isClosed()) throw new Error("登录窗口未打开");
    if (this.verificationRequired) throw new Error("请先在浏览器完成安全验证");

    const codeInput = await this.findFirstVisible([
      'input[placeholder*="验证码"]',
      'input[type="number"]'
    ]);
    if (!codeInput) throw new Error("当前登录页未找到验证码输入框");

    await codeInput.fill(code);
    const loginButtons = this.page.getByRole("button", { name: "登录", exact: true });
    const buttonCount = await loginButtons.count();
    const inputBox = await codeInput.boundingBox();
    let targetButton = null;
    let nearestDistance = Number.POSITIVE_INFINITY;

    // 页面同时存在页头登录按钮和弹窗提交按钮，选择离验证码输入框最近的可见按钮。
    for (let index = 0; index < buttonCount; index += 1) {
      const candidate = loginButtons.nth(index);
      if (!await candidate.isVisible() || !await candidate.isEnabled()) continue;
      const box = await candidate.boundingBox();
      const distance = box && inputBox ? Math.abs(box.y - inputBox.y) : index;
      if (distance < nearestDistance) {
        targetButton = candidate;
        nearestDistance = distance;
      }
    }
    if (!targetButton) throw new Error("当前登录页未找到登录按钮");

    await targetButton.click();
    await this.page.waitForTimeout(1_500);
    const state = await this.getSessionState();
    if (state.status !== "ready") throw new Error("验证码无效或登录尚未完成");

    this.smsRequested = false;
    this.verificationRequired = false;
    this.repository.addAudit("session_authenticated", "session", null, "小红书账号登录成功");
    return this.getSessionState();
  }

  async runTask(taskId, triggerType = "manual") {
    const task = this.repository.getTask(taskId);
    if (!task) throw new Error("任务不存在");
    if (task.lifecycleStatus !== "active") {
      throw new Error(task.lifecycleStatus === "archived" ? "任务已归档" : "任务已暂停");
    }
    const activeAccount = this.repository.getActiveAccount();
    if (task.accountId !== activeAccount?.id) throw new Error("请先在设置中切换到该任务绑定的小红书账号");
    if (this.runningTasks.has(taskId)) throw new Error("任务正在执行，请稍后再试");
    if (this.browserOperation) throw new Error(`浏览器正在${this.browserOperation}，请稍后再试`);

    const run = this.repository.createTaskRun(taskId, triggerType);
    this.runningTasks.add(taskId);
    this.browserOperation = "执行采集任务";
    let captures = [];

    try {
      const session = await this.getSessionState();
      if (session.status !== "ready") throw new Error("请先完成小红书登录");

      this.repository.updateTaskStatus(taskId, "running");
      this.repository.addAudit("task_started", "task", taskId, `开始执行任务「${task.name}」`);
      captures = task.source === "keyword"
        ? await this.crawlKeyword(task.query, task.maxNotes)
        : await this.crawlLinks(task.urls.slice(0, task.maxNotes));

      if (!captures.length) throw new Error("未读取到可用笔记，请检查登录状态或任务条件");

      const excludeKeywords = (task.excludeKeywords || []).map((keyword) => keyword.toLowerCase());
      if (excludeKeywords.length) {
        captures = captures.filter((capture) => {
          const title = capture.title.toLowerCase();
          return !excludeKeywords.some((keyword) => title.includes(keyword));
        });
      }
      captures = captures.filter((capture) => (
        !this.repository.isOpportunitySuppressed("note", capture.noteId)
      ));
      if (!captures.length) throw new Error("采集结果均被排除词或永久删除记录过滤");

      const newNoteIds = new Set(captures
        .filter((capture) => !this.repository.isTaskNoteKnown(task.id, capture.noteId))
        .map((capture) => capture.noteId));
      const noteAnalysisTargets = task.incrementalOnly
        ? captures.filter((capture) => newNoteIds.has(capture.noteId))
        : captures;
      let aiAnalyses = new Map();
      if (this.aiService && !["off", "rules"].includes(task.aiMode)) {
        try {
          aiAnalyses = await this.aiService.analyzeNotes(
            noteAnalysisTargets,
            task,
            this.resolveDraftTemplate("note", task)
          );
          if (aiAnalyses.size) {
            this.repository.addAudit(
              "ai_analysis_completed",
              "task",
              taskId,
              `AI 已分析 ${aiAnalyses.size} 条笔记`
            );
          }
        } catch (error) {
          this.repository.addAudit(
            "ai_analysis_failed",
            "task",
            taskId,
            `AI 分析失败，已使用本地规则：${this.errorMessage(error)}`
          );
        }
      }

      let highIntentNotes = 0;
      let draftsCreated = 0;
      const storedNotes = new Map();
      const keywordResults = new Map(splitTaskKeywords(task.query).map((keyword) => [keyword, {
        found: 0,
        newCount: 0,
        valuable: 0,
        duplicates: 0
      }]));
      for (const capture of captures) {
        const aiAnalysis = aiAnalyses.get(capture.noteId);
        const existingNote = this.repository.getNoteByExternalId(capture.noteId);
        const preserveExisting = task.incrementalOnly && !newNoteIds.has(capture.noteId) && existingNote;
        const baseLead = task.aiMode === "off"
          ? {
              leadScore: 0,
              leadReason: null,
              leadCategory: null,
              analysisSource: "off",
              analysisModel: null
            }
          : preserveExisting
            ? {
                leadScore: existingNote.leadScore,
                leadReason: existingNote.leadReason,
                leadCategory: existingNote.leadCategory,
                analysisSource: existingNote.analysisSource,
                analysisModel: existingNote.analysisModel,
                valueFactors: existingNote.valueFactors
              }
            : aiAnalysis
              ? {
                  leadScore: Math.round(aiAnalysis.score),
                  leadReason: aiAnalysis.reason,
                  leadCategory: aiAnalysis.category,
                  analysisSource: "ai",
                  analysisModel: aiAnalysis.model
                }
              : { ...classifyLeadIntent(capture.title), analysisSource: "rules" };
        const lead = preserveExisting ? baseLead : applyOpportunitySignals(baseLead, capture);
        const note = this.repository.upsertNote(task.id, { ...capture, ...lead });
        storedNotes.set(capture.noteId, note);
        const isHighIntent = lead.leadScore >= task.leadThreshold;
        if (isHighIntent) highIntentNotes += 1;
        const matchesDraftFilter = task.draftFilter !== "high_intent" || isHighIntent;
        const shouldCreateDraft = task.generateDrafts && matchesDraftFilter
          && (!task.incrementalOnly || newNoteIds.has(capture.noteId));
        if (shouldCreateDraft) {
          const draftPackage = this.createDraftPackage({ targetType: "note", context: note, task, aiDraft: aiAnalysis?.draft });
          this.repository.ensureDraft(note.id, draftPackage.content, null, draftPackage);
          if (!note.draftStatus) draftsCreated += 1;
        }

        for (const keyword of capture.matchedKeywords || []) {
          const stats = keywordResults.get(keyword);
          if (!stats) continue;
          stats.found += 1;
          if (newNoteIds.has(capture.noteId)) stats.newCount += 1;
          else stats.duplicates += 1;
          if (isHighIntent) stats.valuable += 1;
        }
      }
      for (const [keyword, result] of keywordResults) this.repository.recordKeywordStats(task.id, keyword, result);

      const commentsBefore = this.repository.countCommentsForTask(task.id);
      const commentCaptures = [];
      let commentAiAnalyses = new Map();
      let highIntentComments = 0;
      let replyDraftsCreated = 0;
      if (task.captureComments) {
        const targets = [...captures]
          .sort((left, right) => this.metricValue(right.metricsText) - this.metricValue(left.metricsText))
          .slice(0, task.commentNoteLimit);
        const targetResults = Array.from({ length: targets.length }, () => []);
        const workerCount = Math.max(1, Math.min(task.commentConcurrency || 1, targets.length || 1));
        const workerPages = [this.page];
        let nextTargetIndex = 0;

        for (let index = 1; index < workerCount; index += 1) {
          workerPages.push(await this.context.newPage());
        }

        // 每个页面串行处理自己的队列，多个页面共享同一登录上下文并行读取评论。
        const runWorker = async (page) => {
          while (nextTargetIndex < targets.length) {
            const targetIndex = nextTargetIndex;
            nextTargetIndex += 1;
            try {
              targetResults[targetIndex] = await this.crawlComments(
                targets[targetIndex],
                task.maxCommentsPerNote,
                page
              );
            } catch (error) {
              this.repository.addAudit(
                "comment_capture_failed",
                "task",
                taskId,
                `评论抓取失败，已继续下一篇：${this.errorMessage(error)}`
              );
            }
          }
        };

        try {
          await Promise.all(workerPages.map((page) => runWorker(page)));
        } finally {
          await Promise.all(workerPages.slice(1).map((page) => page.close().catch(() => {})));
        }

        for (let index = 0; index < targets.length; index += 1) {
          const note = storedNotes.get(targets[index].noteId);
          for (const comment of targetResults[index]) {
            if (this.repository.isOpportunitySuppressed("comment", comment.commentId)) continue;
            commentCaptures.push({
              ...comment,
              noteDbId: note.id,
              noteTitle: note.title,
              noteUrl: note.sourceUrl
            });
          }
        }

        const newCommentIds = new Set(commentCaptures
          .filter((capture) => !this.repository.getCommentByExternalId(task.id, capture.commentId))
          .map((capture) => capture.commentId));
        const commentAnalysisTargets = task.incrementalOnly
          ? commentCaptures.filter((capture) => newCommentIds.has(capture.commentId))
          : commentCaptures;

        if (this.aiService && !["off", "rules"].includes(task.aiMode)) {
          try {
            for (let index = 0; index < commentAnalysisTargets.length; index += 50) {
              const batch = commentAnalysisTargets.slice(index, index + 50);
              const batchResult = await this.aiService.analyzeComments(
                batch,
                task,
                this.resolveDraftTemplate("comment", task)
              );
              for (const [commentId, analysis] of batchResult) commentAiAnalyses.set(commentId, analysis);
            }
          } catch (error) {
            this.repository.addAudit(
              "comment_ai_analysis_failed",
              "task",
              taskId,
              `评论 AI 分析失败，已使用本地规则：${this.errorMessage(error)}`
            );
            commentAiAnalyses = new Map();
          }
        }

        for (const capture of commentCaptures) {
          const aiAnalysis = commentAiAnalyses.get(capture.commentId);
          const existingComment = this.repository.getCommentByExternalId(task.id, capture.commentId);
          const preserveExisting = task.incrementalOnly && !newCommentIds.has(capture.commentId) && existingComment;
          const baseLead = task.aiMode === "off"
            ? {
                leadScore: 0,
                leadReason: null,
                leadCategory: null,
                analysisSource: "off",
                analysisModel: null
              }
            : preserveExisting
              ? {
                  leadScore: existingComment.leadScore,
                  leadReason: existingComment.leadReason,
                  leadCategory: existingComment.leadCategory,
                  analysisSource: existingComment.analysisSource,
                  analysisModel: existingComment.analysisModel,
                  valueFactors: existingComment.valueFactors
                }
              : aiAnalysis
                ? {
                    leadScore: Math.round(aiAnalysis.score),
                    leadReason: aiAnalysis.reason,
                    leadCategory: aiAnalysis.category,
                    analysisSource: "ai",
                    analysisModel: aiAnalysis.model
                  }
                : { ...classifyCommentIntent(capture.content, capture.noteTitle), analysisSource: "rules" };
          const lead = preserveExisting ? baseLead : applyOpportunitySignals(baseLead, capture);
          const comment = this.repository.upsertComment(
            task.id,
            capture.noteDbId,
            { ...capture, ...lead }
          );
          const isHighIntent = lead.leadScore >= task.leadThreshold;
          if (isHighIntent) highIntentComments += 1;
          const shouldCreateDraft = task.generateReplyDrafts && isHighIntent
            && (!task.incrementalOnly || newCommentIds.has(capture.commentId));
          if (shouldCreateDraft) {
            const draftPackage = this.createDraftPackage({ targetType: "comment", context: comment, task, aiDraft: aiAnalysis?.draft });
            this.repository.ensureDraft(comment.noteDbId, draftPackage.content, comment.id, draftPackage);
            if (!comment.draftStatus) replyDraftsCreated += 1;
          }
        }
      }

      this.repository.updateTaskStatus(taskId, "completed");
      this.repository.addAudit(
        "task_completed",
        "task",
        taskId,
        `任务完成，读取 ${captures.length} 条帖子、${commentCaptures.length} 条评论`
      );
      const completedTask = this.repository.getTask(taskId);
      this.repository.completeTaskRun(run.id, {
        status: "completed",
        notesRead: captures.length,
        newNotes: Math.max(0, completedTask.noteCount - task.noteCount),
        aiAnalyzed: aiAnalyses.size + commentAiAnalyses.size,
        highIntentNotes,
        draftsCreated,
        commentsRead: commentCaptures.length,
        newComments: Math.max(0, this.repository.countCommentsForTask(task.id) - commentsBefore),
        highIntentComments,
        replyDraftsCreated
      });
      return completedTask;
    } catch (error) {
      const message = this.errorMessage(error);
      this.repository.updateTaskStatus(taskId, "failed", message);
      this.repository.addAudit("task_failed", "task", taskId, `任务失败：${message}`);
      this.repository.completeTaskRun(run.id, {
        status: "failed",
        notesRead: captures.length,
        newNotes: 0,
        error: message
      });
      throw new Error(message);
    } finally {
      this.runningTasks.delete(taskId);
      this.browserOperation = null;
    }
  }

  async getPageDiagnostics() {
    if (!this.page || this.page.isClosed()) throw new Error("浏览器未打开");
    const diagnostics = await this.page.evaluate(() => {
      const anchors = Array.from(document.querySelectorAll('a[href*="/explore/"]')).slice(0, 8);
      const noteAnchors = anchors.map((anchor) => {
        const rawHref = anchor.getAttribute("href") || "";
        const ancestors = [];
        let current = anchor;
        for (let depth = 0; depth < 5 && current; depth += 1) {
          ancestors.push({
            tag: current.tagName,
            className: typeof current.className === "string" ? current.className : "",
            text: (current.textContent || "").trim().slice(0, 240),
            links: Array.from(current.querySelectorAll("a")).slice(0, 6).map((link) => ({
              className: typeof link.className === "string" ? link.className : "",
              href: link.getAttribute("href") || "",
              text: (link.textContent || "").trim().slice(0, 120)
            }))
          });
          current = current.parentElement;
        }
        return { rawHref, resolvedHref: anchor.href, ancestors };
      });
      const editableNodes = Array.from(document.querySelectorAll('textarea, input, [contenteditable="true"]'))
        .slice(0, 30)
        .map((node) => ({
          tag: node.tagName,
          className: typeof node.className === "string" ? node.className : "",
          placeholder: node.getAttribute("placeholder") || node.getAttribute("data-placeholder") || "",
          role: node.getAttribute("role") || "",
          contenteditable: node.getAttribute("contenteditable") || "",
          text: (node.textContent || "").trim().slice(0, 120),
          parentClassName: typeof node.parentElement?.className === "string" ? node.parentElement.className : ""
        }));
      const buttons = Array.from(document.querySelectorAll("button")).slice(0, 40).map((button) => ({
        className: typeof button.className === "string" ? button.className : "",
        text: (button.textContent || "").trim().slice(0, 80),
        disabled: button.disabled,
        visible: Boolean(button.offsetWidth || button.offsetHeight || button.getClientRects().length)
      }));
      const noteContainer = document.querySelector("#noteContainer, .note-container, [class*='note-container']");
      const commentCandidates = Array.from(document.querySelectorAll(
        ".comment-item, [class~='comment-item'], [class*='comment-item']"
      )).slice(0, 8).map((node) => ({
        className: typeof node.className === "string" ? node.className : "",
        attributes: Object.fromEntries(Array.from(node.attributes).map((attribute) => [attribute.name, attribute.value])),
        text: (node.innerText || node.textContent || "").trim().slice(0, 600),
        html: node.outerHTML.slice(0, 4_000)
      }));
      const detailCandidates = noteContainer ? {
        titles: Array.from(noteContainer.querySelectorAll("#detail-title, .title, [class~='title']"))
          .slice(0, 8)
          .map((node) => ({ className: node.className || "", text: (node.textContent || "").trim().slice(0, 180) })),
        authors: Array.from(noteContainer.querySelectorAll('a[href*="/user/profile/"]'))
          .slice(0, 8)
          .map((node) => ({ className: node.className || "", href: node.getAttribute("href") || "", text: (node.textContent || "").trim().slice(0, 120) }))
      } : null;
      return {
        currentUrl: window.location.href,
        title: document.title,
        editableNodes,
        buttons,
        commentCandidates,
        detailCandidates,
        bodyText: (document.body?.innerText || "").slice(0, 1200),
        noteAnchors
      };
    });
    return { ...diagnostics, currentUserIdentity: this.currentUser };
  }

  async prepareDraft(draftId) {
    const draft = this.repository.getDraft(draftId);
    if (!draft) throw new Error("评论草稿不存在");
    if (!["ready", "publishing"].includes(draft.status)) {
      throw new Error("只有待发布文案可以执行发布");
    }
    if (draft.accountId !== this.repository.getActiveAccount()?.id) throw new Error("请先切换到草稿绑定的小红书账号");

    const session = await this.getSessionState();
    if (session.status !== "ready") throw new Error("请先完成小红书登录");
    if (this.browserOperation) throw new Error(`浏览器正在${this.browserOperation}，请稍后再试`);
    this.browserOperation = "准备评论";

    try {
      const risk = evaluateDraftRisk(
        draft.content,
        this.repository.recentPublishedContents(draft.accountId)
      );
      this.repository.updateDraft(draftId, { ...risk, status: "publishing", attempted: true, error: null, failureStage: null });
      await this.page.goto(draft.noteUrl, { waitUntil: "domcontentloaded", timeout: 30_000 });
      if (this.page.url().includes("/404")) throw new Error("笔记链接已失效，请重新采集");

      const input = draft.targetType === "comment"
        ? await this.activateReplyTarget(draft)
        : await this.findCommentInput(8_000);
      if (!input) throw new Error("当前页面未找到评论输入框");

      await input.fill(draft.content);
      await this.page.bringToFront();
      return this.repository.updateDraft(draftId, { status: "publishing", error: null, failureStage: null });
    } catch (error) {
      const message = this.errorMessage(error);
      this.repository.updateDraft(draftId, {
        status: "failed",
        error: message,
        failureStage: "prepare",
        incrementRetry: true,
        attempted: true
      });
      throw new Error(message);
    } finally {
      this.browserOperation = null;
    }
  }

  async publishDraft(draftId) {
    const draft = this.repository.getDraft(draftId);
    if (!draft) throw new Error("评论草稿不存在");
    if (draft.status !== "publishing") throw new Error("评论尚未进入发布流程");
    if (draft.accountId !== this.repository.getActiveAccount()?.id) throw new Error("请先切换到草稿绑定的小红书账号");
    const guard = this.repository.getPublishGuard(draftId);
    if (!guard.allowed) throw new Error(guard.reason);

    const session = await this.getSessionState();
    if (session.status !== "ready") throw new Error("请先完成小红书登录");
    if (this.browserOperation) throw new Error(`浏览器正在${this.browserOperation}，请稍后再试`);
    this.browserOperation = "发布评论";

    try {
      this.repository.updateDraft(draftId, { attempted: true, error: null, failureStage: null });
      if (!this.page.url().includes(draft.noteId)) {
        await this.page.goto(draft.noteUrl, { waitUntil: "domcontentloaded", timeout: 30_000 });
      }
      if (this.page.url().includes("/404")) throw new Error("笔记链接已失效，请重新采集");

      const input = draft.targetType === "comment"
        ? await this.activateReplyTarget(draft)
        : await this.findCommentInput(8_000);
      if (!input) throw new Error("当前页面未找到评论输入框");
      if (await this.readEditableContent(input) !== draft.content) await input.fill(draft.content);

      const publishButton = await this.findPublishButton(input);
      if (!publishButton) throw new Error("当前页面未找到评论发布按钮");
      const commentResponsePromise = this.page.waitForResponse(
        (response) => response.request().method() === "POST" && /\/comment\/post(?:\?|$)/i.test(response.url()),
        { timeout: 12_000 }
      ).catch(() => null);

      // 详情弹层会覆盖按钮坐标，直接触发按钮节点可避免点击落到遮罩层。
      await publishButton.evaluate((button) => button.click());
      const commentResponse = await commentResponsePromise;
      let responseAccepted = false;
      let platformCommentId = null;
      if (commentResponse) {
        const payload = await commentResponse.json().catch(() => ({}));
        const rejected = !commentResponse.ok()
          || payload?.success === false
          || (payload?.code !== undefined && Number(payload.code) !== 0);
        if (rejected) {
          throw new Error(payload?.msg || payload?.message || "小红书未接受评论，请稍后重试");
        }
        responseAccepted = true;
        platformCommentId = this.extractPlatformCommentId(payload);
      }

      const deadline = Date.now() + 8_000;
      let published = false;
      while (Date.now() < deadline) {
        await this.page.waitForTimeout(400);
        const bodyText = await this.page.locator("body").innerText();
        if (/安全验证|拖动滑块|完成验证|操作频繁|请求过于频繁|账号异常/.test(bodyText)) {
          throw new Error("发布需要安全验证，请在浏览器完成后重试");
        }
        const activeInput = await this.findCommentInput();
        if (!activeInput || !await this.readEditableContent(activeInput)) {
          const pageText = await this.page.locator("body").innerText();
          published = responseAccepted || pageText.includes(draft.content);
          break;
        }
      }
      if (responseAccepted) published = true;
      if (!published) throw new Error("未能确认评论发布结果，请在浏览器检查后重试");

      const remainingInput = await this.findCommentInput();
      if (remainingInput && await this.readEditableContent(remainingInput) === draft.content) {
        await remainingInput.fill("");
      }

      let result = this.repository.updateDraft(draftId, {
        status: "published",
        error: null,
        failureStage: null,
        platformCommentId,
        verificationStatus: "unconfirmed",
        verificationMessage: "小红书已接受发布，等待可见性检查"
      });
      if (this.repository.getOperationSettings().verifyAfterPublish) {
        const visible = await this.isDraftVisible(draft);
        result = this.repository.addPublicationCheck(
          draftId,
          visible ? "visible" : "unconfirmed",
          visible ? "已在当前评论区确认显示" : "当前评论区暂未确认，可能仍在加载或被折叠"
        );
      }
      return result;
    } catch (error) {
      const message = this.errorMessage(error);
      this.repository.updateDraft(draftId, {
        status: "failed",
        error: message,
        failureStage: "publish",
        incrementRetry: true,
        attempted: true
      });
      throw new Error(message);
    } finally {
      this.browserOperation = null;
    }
  }

  async sendDraft(draftId) {
    const draft = this.repository.getDraft(draftId);
    if (!draft) throw new Error("评论草稿不存在");
    if (draft.status !== "ready") throw new Error("只有待发布文案可以执行发布");
    const guard = this.repository.getPublishGuard(draftId);
    if (!guard.allowed) throw new Error(guard.reason);
    this.repository.updateDraft(draftId, { status: "publishing", error: null, failureStage: null });
    await this.prepareDraft(draftId);
    return this.publishDraft(draftId);
  }

  async verifyDraft(draftId) {
    const draft = this.repository.getDraft(draftId);
    if (!draft) throw new Error("评论草稿不存在");
    if (draft.status !== "published") throw new Error("只有已发布评论可以检查显示结果");
    if (draft.accountId !== this.repository.getActiveAccount()?.id) throw new Error("请先切换到草稿绑定的小红书账号");
    const session = await this.getSessionState();
    if (session.status !== "ready") throw new Error("请先完成小红书登录");
    if (this.browserOperation) throw new Error(`浏览器正在${this.browserOperation}，请稍后再试`);
    this.browserOperation = "检查发布结果";
    try {
      await this.page.goto(draft.noteUrl, { waitUntil: "domcontentloaded", timeout: 30_000 });
      if (this.page.url().includes("/404")) {
        return this.repository.addPublicationCheck(draftId, "unavailable", "帖子已失效或无法访问");
      }
      const visible = await this.isDraftVisible(draft);
      return this.repository.addPublicationCheck(
        draftId,
        visible ? "visible" : "unconfirmed",
        visible ? "已在当前评论区确认显示" : "当前评论区未找到该内容，可能被折叠或仍在审核"
      );
    } finally {
      this.browserOperation = null;
    }
  }

  async isDraftVisible(draft) {
    const expected = String(draft.content || "").replace(/\s+/g, " ").trim();
    for (let round = 0; round < 5; round += 1) {
      const visible = await this.page.locator(".comment-item, [class~='comment-item']").evaluateAll((items, text) => (
        items.some((item) => (item.innerText || item.textContent || "").replace(/\s+/g, " ").includes(text))
      ), expected).catch(() => false);
      if (visible) return true;
      await this.page.evaluate(() => {
        const comments = document.querySelector(".comments-container, [class~='comments-container']");
        let scrollable = comments;
        while (scrollable && scrollable.scrollHeight <= scrollable.clientHeight) scrollable = scrollable.parentElement;
        if (scrollable) scrollable.scrollTop = Math.min(scrollable.scrollHeight, scrollable.scrollTop + 800);
      }).catch(() => {});
      await this.page.waitForTimeout(350);
    }
    return false;
  }

  extractPlatformCommentId(payload) {
    const candidates = [
      payload?.data?.comment_id,
      payload?.data?.commentId,
      payload?.data?.comment?.id,
      payload?.comment_id,
      payload?.commentId
    ];
    const value = candidates.find(Boolean);
    return value ? String(value) : null;
  }

  async crawlKeyword(value, maxNotes) {
    const keywords = splitTaskKeywords(value);
    if (!keywords.length) throw new Error("关键词不能为空");
    const captures = new Map();
    const perKeywordLimit = Math.max(1, Math.ceil(maxNotes / keywords.length));

    for (const keyword of keywords) {
      const items = await this.crawlKeywordTerm(keyword, perKeywordLimit);
      for (const item of items) {
        const current = captures.get(item.noteId);
        captures.set(item.noteId, {
          ...current,
          ...item,
          matchedKeywords: [...new Set([...(current?.matchedKeywords || []), keyword])]
        });
      }
    }

    return Array.from(captures.values()).slice(0, maxNotes);
  }

  async crawlKeywordTerm(keyword, maxNotes) {
    const url = `https://www.xiaohongshu.com/search_result?keyword=${encodeURIComponent(keyword)}&source=web_search_result_notes`;
    await this.page.goto(url, { waitUntil: "domcontentloaded", timeout: 30_000 });
    await this.page.waitForTimeout(1_200);

    // 页面采用无限滚动，按目标数量有限加载，不持续翻页或绕过平台限制。
    const scrollCount = Math.min(4, Math.max(1, Math.ceil(maxNotes / 12)));
    for (let index = 0; index < scrollCount; index += 1) {
      await this.page.mouse.wheel(0, 900);
      await this.page.waitForTimeout(700);
    }

    const snapshots = await this.page.locator("section.note-item, article.note-item, [class~='note-item']")
      .evaluateAll((cards) => cards.map((card) => {
        const exploreLink = card.querySelector('a[href*="/explore/"]');
        const titleLink = card.querySelector('a.title[href*="/search_result/"], a[class~="title"][href*="/search_result/"]');
        const coverLink = card.querySelector('a.cover[href*="/search_result/"], a[class~="cover"][href*="/search_result/"]');
        const authorLink = card.querySelector('a.author[href*="/user/profile/"], a[href*="/user/profile/"]');
        const authorNameNode = authorLink?.querySelector('.name, [class~="name"], [class*="author-name"]');
        const image = card.querySelector("img");
        const metricsNode = card.querySelector('.like-wrapper .count, [class*="like"] [class*="count"], span.count');

        return {
          exploreHref: exploreLink?.getAttribute("href") || "",
          titleHref: titleLink?.getAttribute("href") || "",
          coverHref: coverLink?.getAttribute("href") || "",
          title: (titleLink?.textContent || "").trim(),
          authorText: (authorLink?.textContent || "").trim(),
          authorName: (authorNameNode?.textContent || "").trim(),
          authorHref: authorLink?.getAttribute("href") || "",
          coverUrl: image?.currentSrc || image?.src || null,
          metricsText: (metricsNode?.textContent || "").trim()
        };
      }));

    return parseSearchResultSnapshots(snapshots, maxNotes, this.page.url());
  }

  async crawlLinks(urls) {
    const captures = [];
    for (const url of urls) {
      try {
        await this.page.goto(url, { waitUntil: "domcontentloaded", timeout: 30_000 });
        await this.page.waitForTimeout(700);
        if (this.page.url().includes("/404")) continue;
        const capture = await this.extractCurrentNote(url);
        if (capture) captures.push(capture);
      } catch {
        // 单条链接失败不终止整批任务，最终结果会准确记录成功读取的数量。
      }
    }
    return captures;
  }

  async crawlComments(note, maxComments, page = this.page) {
    await page.goto(note.sourceUrl, { waitUntil: "domcontentloaded", timeout: 30_000 });
    await page.waitForTimeout(900);
    if (page.url().includes("/404")) return [];
    const detectedUser = await this.detectCurrentUserIdentity(page).catch(() => null);
    const currentUser = detectedUser ? this.rememberCurrentUser(detectedUser) : this.currentUser;

    // 评论区使用独立滚动容器；有限滚动并展开当前已加载的楼中楼，不做无限翻页。
    const rounds = Math.min(5, Math.max(1, Math.ceil(maxComments / 10)));
    for (let index = 0; index < rounds; index += 1) {
      const expanders = page.locator(
        '.comments-container [class*="show-more"], .comments-container [class*="expand"], [class*="reply-container"] [class*="show-more"]'
      );
      const expanderCount = Math.min(await expanders.count(), 8);
      for (let expanderIndex = 0; expanderIndex < expanderCount; expanderIndex += 1) {
        const expander = expanders.nth(expanderIndex);
        if (await expander.isVisible().catch(() => false)) {
          await expander.click({ timeout: 2_000 }).catch(() => {});
        }
      }
      await page.evaluate(() => {
        const comments = document.querySelector(".comments-container, [class~='comments-container']");
        let scrollable = comments;
        while (scrollable && scrollable.scrollHeight <= scrollable.clientHeight) {
          scrollable = scrollable.parentElement;
        }
        if (scrollable) scrollable.scrollTop = Math.min(scrollable.scrollHeight, scrollable.scrollTop + 900);
      });
      await page.waitForTimeout(450);
    }

    const snapshots = await page.locator(".comment-item, [class~='comment-item']")
      .evaluateAll((items, ownUser) => items.map((item) => {
        const isReply = item.classList.contains("comment-item-sub");
        let parent = null;
        let container = item.parentElement;
        for (let depth = 0; isReply && depth < 4 && container && !parent; depth += 1) {
          parent = Array.from(container.children).find((child) => (
            child !== item && child.matches?.(".comment-item:not(.comment-item-sub)")
          )) || null;
          container = container.parentElement;
        }
        const author = item.querySelector(".author .name, .author-wrapper .name");
        const authorId = author?.getAttribute("data-user-id") || null;
        const authorName = (author?.textContent || "").trim();
        const date = item.querySelector(".info .date");
        const dateParts = Array.from(date?.querySelectorAll("span") || [])
          .map((node) => (node.textContent || "").trim())
          .filter(Boolean);
        return {
          commentId: item.id || "",
          parentCommentId: parent?.id || null,
          authorId,
          authorName,
          authorHref: author?.getAttribute("href") || "",
          content: (item.querySelector(".content .note-text, .content")?.textContent || "").trim(),
          publishedAtText: dateParts[0] || null,
          location: dateParts[1] || null,
          likeText: (item.querySelector(".info .like .count")?.textContent || "").trim(),
          replyText: (item.querySelector(".info .reply .count")?.textContent || "").trim(),
          isReply,
          isOwn: Boolean(
            (ownUser?.userId && authorId && ownUser.userId === authorId)
            || ((!ownUser?.userId || !authorId) && ownUser?.userName && ownUser.userName === authorName)
          )
        };
      }), currentUser || {});
    return parseCommentSnapshots(snapshots, maxComments, page.url());
  }

  async extractCurrentNote(sourceUrl) {
    const capture = await this.page.evaluate((originalUrl) => {
      const activeUrl = window.location.href;
      const idMatch = `${activeUrl} ${originalUrl}`.match(/\/explore\/([0-9a-f]{24})/i);
      if (!idMatch) return null;

      const noteContainer = document.querySelector("#noteContainer, .note-container, [class*='note-container']");
      const authorContainer = noteContainer?.querySelector(
        ".author-container, .author-wrapper, [class*='author-container'], [class*='author-wrapper']"
      );
      const authorLink = authorContainer?.querySelector('a[href*="/user/profile/"]')
        || noteContainer?.querySelector('a[href*="/user/profile/"]');
      const authorNameNode = authorContainer?.querySelector(
        ".name, [class~='name'], [class*='author-name']"
      );
      const title = noteContainer?.querySelector("#detail-title, .title, [class~='title']")?.textContent?.trim()
        || document.querySelector("meta[property='og:title']")?.content
        || document.title
        || "未命名笔记";
      const cover = document.querySelector("meta[property='og:image']")?.content
        || noteContainer?.querySelector("img")?.currentSrc
        || null;
      const dateNode = Array.from(noteContainer?.querySelectorAll(".date, [class~='date']") || [])
        .find((node) => !node.closest(".comment-item, .comments-container"));
      const publishedAtText = (dateNode?.textContent || "").replace(/编辑于/u, "").trim() || null;

      return {
        noteId: idMatch[1],
        title: title.replace(/\s+-\s+小红书\s*$/u, "").slice(0, 180),
        authorName: (authorNameNode?.textContent || authorLink?.textContent || "未知作者").trim(),
        authorUrl: authorLink?.href || null,
        sourceUrl: activeUrl,
        canonicalUrl: `https://www.xiaohongshu.com/explore/${idMatch[1]}`,
        coverUrl: cover,
        metricsText: null,
        publishedAtText
      };
    }, sourceUrl);
    return capture ? { ...capture, publishedAt: parseXhsTime(capture.publishedAtText) } : null;
  }

  async findCommentInput(timeout = 0) {
    const selectors = [
      'textarea[placeholder*="说点什么"]',
      'input[placeholder*="说点什么"]',
      '[contenteditable="true"][data-placeholder*="说点什么"]',
      'p.content-input[contenteditable="true"]',
      '[class~="content-edit"] [contenteditable="true"]',
      '[class*="comment"] [contenteditable="true"]'
    ];

    const deadline = Date.now() + timeout;
    do {
      for (const selector of selectors) {
        const locator = this.page.locator(selector);
        const count = await locator.count();
        for (let index = 0; index < count; index += 1) {
          const item = locator.nth(index);
          if (await item.isVisible()) return item;
        }
      }
      if (Date.now() < deadline) await this.page.waitForTimeout(300);
    } while (Date.now() < deadline);
    return null;
  }

  async locateCommentTarget(targetInfo) {
    const selector = `#comment-${targetInfo.targetCommentId}`;
    const parentSelector = targetInfo.parentCommentId ? `#comment-${targetInfo.parentCommentId}` : null;
    await this.page.locator(".comments-container, [class~='comments-container']")
      .first()
      .waitFor({ state: "attached", timeout: 8_000 })
      .catch(() => {});

    let target = this.page.locator(selector);
    for (let round = 0; round < 12 && await target.count() === 0; round += 1) {
      const parent = parentSelector ? this.page.locator(parentSelector) : null;
      if (parent && await parent.count() > 0) {
        await parent.first().scrollIntoViewIfNeeded().catch(() => {});
      }

      // 楼中楼默认折叠；优先展开父楼附近的入口，再处理当前评论区内可见的展开入口。
      const expanderSelectors = [
        '[class*="show-more"]',
        '[class*="expand"]',
        '[class*="view-more"]'
      ].join(", ");
      const scopedExpanders = parent && await parent.count() > 0
        ? parent.first().locator("xpath=..").locator(expanderSelectors)
        : null;
      const pageExpanders = this.page.locator(`.comments-container ${expanderSelectors}`);
      for (const expanders of [scopedExpanders, pageExpanders].filter(Boolean)) {
        const count = Math.min(await expanders.count(), 12);
        for (let index = 0; index < count && await target.count() === 0; index += 1) {
          const expander = expanders.nth(index);
          if (!await expander.isVisible().catch(() => false)) continue;
          const text = (await expander.textContent().catch(() => "") || "").trim();
          if (!/(?:展开|查看|更多).*(?:回复|评论)|(?:回复|评论).*(?:展开|更多)/u.test(text)) continue;
          await expander.click({ timeout: 2_000 }).catch(() => {});
          await this.page.waitForTimeout(180);
          target = this.page.locator(selector);
        }
      }

      await this.page.evaluate(() => {
        const comments = document.querySelector(".comments-container, [class~='comments-container']");
        let scrollable = comments;
        while (scrollable && scrollable.scrollHeight <= scrollable.clientHeight) {
          scrollable = scrollable.parentElement;
        }
        if (scrollable) scrollable.scrollTop = Math.min(scrollable.scrollHeight, scrollable.scrollTop + 1_000);
      });
      await this.page.waitForTimeout(400);
      target = this.page.locator(selector);
    }
    if (await target.count() !== 1) throw new Error("未找到原评论，可能已被删除或折叠");
    await target.scrollIntoViewIfNeeded();
    return target;
  }

  async activateReplyTarget(draft) {
    const target = await this.locateCommentTarget(draft);
    const replyTrigger = target.locator(
      ":scope > .comment-inner-container .info .reply.icon-container, :scope > .comment-inner-container .info .reply"
    );
    if (await replyTrigger.count() < 1) throw new Error("原评论暂时不能回复");
    const visibleTrigger = replyTrigger.first();
    if (!await visibleTrigger.isVisible()) throw new Error("原评论回复入口不可见");
    await visibleTrigger.click();
    const input = await this.findCommentInput(5_000);
    if (!input) throw new Error("当前页面未找到回复输入框");
    return input;
  }

  async findPublishButton(input) {
    const inputBox = await input.boundingBox();
    let target = null;
    let nearestDistance = Number.POSITIVE_INFINITY;

    for (const name of ["发送", "发布"]) {
      const buttons = this.page.getByRole("button", { name, exact: true });
      const count = await buttons.count();
      for (let index = 0; index < count; index += 1) {
        const candidate = buttons.nth(index);
        if (!await candidate.isVisible() || !await candidate.isEnabled()) continue;
        const box = await candidate.boundingBox();
        const distance = box && inputBox ? Math.abs(box.y - inputBox.y) : index;
        if (distance < nearestDistance) {
          target = candidate;
          nearestDistance = distance;
        }
      }
    }
    return target;
  }

  async readEditableContent(locator) {
    return locator.evaluate((element) => {
      const value = "value" in element ? element.value : element.textContent;
      return (value || "").trim();
    });
  }

  async openLoginPanelWhenNeeded() {
    const phoneInput = await this.findFirstVisible([
      'input[placeholder*="输入手机号"]',
      'input[placeholder*="手机号"]'
    ]);
    if (phoneInput) return;

    const state = await this.getSessionState();
    if (state.status !== "awaiting_login") return;
    const loginButton = this.page.getByRole("button", { name: "登录", exact: true });
    if (await loginButton.count() === 1) await loginButton.click({ timeout: 5_000 });
  }

  async prefillPhone() {
    if (!this.phone || !this.page || this.page.isClosed()) return;
    const input = await this.findFirstVisible([
      'input[placeholder*="输入手机号"]',
      'input[placeholder*="手机号"]'
    ]);
    if (input) await input.fill(this.phone, { timeout: 5_000 });
  }

  async findFirstVisible(selectors) {
    for (const selector of selectors) {
      const locator = this.page.locator(selector);
      const count = await locator.count();
      for (let index = 0; index < count; index += 1) {
        const item = locator.nth(index);
        if (await item.isVisible()) return item;
      }
    }
    return null;
  }

  async withTimeout(operation, timeoutMs, message) {
    let timeout;
    try {
      return await Promise.race([
        operation,
        new Promise((_, reject) => {
          timeout = setTimeout(() => reject(new Error(message)), timeoutMs);
        })
      ]);
    } finally {
      clearTimeout(timeout);
    }
  }

  maskPhone() {
    if (!this.phone) return null;
    return this.phone.length >= 7
      ? `${this.phone.slice(0, 3)}****${this.phone.slice(-4)}`
      : "已配置";
  }

  createDraft(title, template = "") {
    const subject = title.replace(/[\r\n]+/g, " ").trim().slice(0, 28);
    if (template?.trim()) {
      return truncateComment(template.trim().replaceAll("{title}", subject || "这条内容"));
    }
    return subject
      ? `你提到的“${subject}”很有共鸣，感谢分享这个细节。`
      : "这个分享很有共鸣，感谢记录这些细节。";
  }

  resolveDraftTemplate(targetType, task = {}) {
    const configuredTemplateId = targetType === "comment" ? task.replyTemplateId : task.noteTemplateId;
    const taskTemplate = targetType === "comment" ? task.replyTemplate : task.commentTemplate;
    const selectedTemplate = configuredTemplateId ? this.repository.getCopyTemplate(configuredTemplateId) : null;
    const selectedTemplateReady = Boolean(
      selectedTemplate?.enabled && [targetType, "both"].includes(selectedTemplate.targetType)
    );
    const libraryTemplate = selectedTemplateReady
      ? selectedTemplate
      : taskTemplate
        ? null
        : this.repository.getDefaultCopyTemplate(targetType);
    return {
      content: libraryTemplate?.content || taskTemplate || "",
      lockedSuffix: libraryTemplate?.lockedSuffix || "",
      templateId: libraryTemplate?.id || null,
      source: selectedTemplateReady ? "selected" : libraryTemplate ? "default" : taskTemplate ? "custom" : "empty"
    };
  }

  createDraftPackage({ targetType, context, task = {}, aiDraft = "" }) {
    const resolvedTemplate = this.resolveDraftTemplate(targetType, task);
    const normalizedContext = targetType === "comment"
      ? {
          title: context.noteTitle,
          authorName: context.authorName,
          content: context.content
        }
      : {
          title: context.title,
          authorName: context.authorName,
          content: ""
        };
    const variants = createDraftVariants({
      targetType,
      context: normalizedContext,
      template: resolvedTemplate.content,
      lockedSuffix: resolvedTemplate.lockedSuffix,
      aiDraft
    });
    const content = variants[0] || renderTemplate(
      resolvedTemplate.content,
      normalizedContext,
      resolvedTemplate.lockedSuffix
    );
    const accountId = task.accountId || this.repository.getActiveAccount()?.id || "default";
    const risk = evaluateDraftRisk(content, this.repository.recentPublishedContents(accountId));
    return {
      content,
      variants,
      templateId: resolvedTemplate.templateId,
      accountId,
      ...risk
    };
  }

  createReplyDraft(comment, template = "") {
    const author = String(comment.authorName || "这位用户").replace(/[\r\n]+/g, " ").trim().slice(0, 20);
    const excerpt = String(comment.content || "").replace(/[\r\n]+/g, " ").trim().slice(0, 36);
    if (template?.trim()) {
      return truncateComment(template.trim()
        .replaceAll("{author}", author)
        .replaceAll("{comment}", excerpt));
    }
    return truncateComment(`回复 ${author}：看到你提到“${excerpt}”，有需要可以具体了解。`);
  }

  metricValue(value) {
    return parseMetricValue(value);
  }

  errorMessage(error) {
    if (!(error instanceof Error)) return "操作失败";
    return error.message.split("\n")[0].trim() || "操作失败";
  }
}
