import Database from "better-sqlite3";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

const now = () => new Date().toISOString();

export class Repository {
  constructor(filename) {
    if (filename !== ":memory:") mkdirSync(dirname(filename), { recursive: true });
    this.db = new Database(filename);
    this.db.pragma("journal_mode = WAL");
    this.db.pragma("foreign_keys = ON");
    this.migrate();
  }

  migrate() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS accounts (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        profile_key TEXT NOT NULL UNIQUE,
        phone_masked TEXT,
        platform_user_id TEXT,
        platform_user_name TEXT,
        is_active INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS tasks (
        id TEXT PRIMARY KEY,
        account_id TEXT NOT NULL REFERENCES accounts(id),
        name TEXT NOT NULL,
        source TEXT NOT NULL CHECK (source IN ('keyword', 'links')),
        query TEXT,
        urls_json TEXT NOT NULL DEFAULT '[]',
        max_notes INTEGER NOT NULL DEFAULT 20,
        generate_drafts INTEGER NOT NULL DEFAULT 1,
        draft_filter TEXT NOT NULL DEFAULT 'all',
        comment_template TEXT,
        schedule_enabled INTEGER NOT NULL DEFAULT 0,
        schedule_interval_minutes INTEGER,
        next_run_at TEXT,
        lifecycle_status TEXT NOT NULL DEFAULT 'active',
        ai_mode TEXT NOT NULL DEFAULT 'inherit',
        lead_threshold INTEGER NOT NULL DEFAULT 60,
        exclude_keywords_json TEXT NOT NULL DEFAULT '[]',
        ai_prompt TEXT,
        capture_comments INTEGER NOT NULL DEFAULT 1,
        comment_note_limit INTEGER NOT NULL DEFAULT 3,
        max_comments_per_note INTEGER NOT NULL DEFAULT 20,
        comment_concurrency INTEGER NOT NULL DEFAULT 1,
        generate_reply_drafts INTEGER NOT NULL DEFAULT 1,
        reply_template TEXT,
        note_template_id TEXT,
        reply_template_id TEXT,
        incremental_only INTEGER NOT NULL DEFAULT 1,
        archived_at TEXT,
        status TEXT NOT NULL DEFAULT 'pending',
        error TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        last_run_at TEXT
      );

      CREATE TABLE IF NOT EXISTS notes (
        id TEXT PRIMARY KEY,
        note_id TEXT NOT NULL UNIQUE,
        task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        author_name TEXT NOT NULL,
        author_url TEXT,
        source_url TEXT NOT NULL,
        canonical_url TEXT NOT NULL,
        cover_url TEXT,
        metrics_text TEXT,
        lead_score INTEGER NOT NULL DEFAULT 0,
        lead_reason TEXT,
        lead_category TEXT,
        analysis_source TEXT NOT NULL DEFAULT 'rules',
        analysis_model TEXT,
        analyzed_at TEXT,
        published_at_text TEXT,
        published_at TEXT,
        matched_keywords_json TEXT NOT NULL DEFAULT '[]',
        value_factors_json TEXT NOT NULL DEFAULT '[]',
        dismissed_at TEXT,
        dismiss_reason TEXT,
        crawled_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS task_notes (
        task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        note_db_id TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
        first_seen_at TEXT NOT NULL,
        last_seen_at TEXT NOT NULL,
        PRIMARY KEY (task_id, note_db_id)
      );

      CREATE TABLE IF NOT EXISTS comments (
        id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        note_db_id TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
        comment_id TEXT NOT NULL,
        parent_comment_id TEXT,
        author_id TEXT,
        author_name TEXT NOT NULL,
        author_url TEXT,
        content TEXT NOT NULL,
        published_at_text TEXT,
        published_at TEXT,
        location TEXT,
        like_count INTEGER NOT NULL DEFAULT 0,
        reply_count INTEGER NOT NULL DEFAULT 0,
        is_reply INTEGER NOT NULL DEFAULT 0,
        lead_score INTEGER NOT NULL DEFAULT 0,
        lead_reason TEXT,
        lead_category TEXT,
        analysis_source TEXT NOT NULL DEFAULT 'rules',
        analysis_model TEXT,
        analyzed_at TEXT,
        value_factors_json TEXT NOT NULL DEFAULT '[]',
        dismissed_at TEXT,
        dismiss_reason TEXT,
        first_seen_at TEXT NOT NULL,
        captured_at TEXT NOT NULL,
        UNIQUE (task_id, comment_id)
      );

      CREATE TABLE IF NOT EXISTS drafts (
        id TEXT PRIMARY KEY,
        note_db_id TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
        comment_db_id TEXT REFERENCES comments(id) ON DELETE CASCADE,
        account_id TEXT NOT NULL REFERENCES accounts(id),
        template_id TEXT,
        content TEXT NOT NULL,
        variants_json TEXT NOT NULL DEFAULT '[]',
        risk_level TEXT NOT NULL DEFAULT 'low',
        risk_reasons_json TEXT NOT NULL DEFAULT '[]',
        similarity_score REAL NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'ready',
        error TEXT,
        failure_stage TEXT,
        retry_count INTEGER NOT NULL DEFAULT 0,
        last_attempt_at TEXT,
        verification_status TEXT NOT NULL DEFAULT 'not_checked',
        verification_message TEXT,
        platform_comment_id TEXT,
        verified_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        published_at TEXT
      );

      CREATE TABLE IF NOT EXISTS audit_logs (
        id TEXT PRIMARY KEY,
        action TEXT NOT NULL,
        entity_type TEXT NOT NULL,
        entity_id TEXT,
        message TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS task_runs (
        id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        trigger_type TEXT NOT NULL CHECK (trigger_type IN ('manual', 'scheduled')),
        status TEXT NOT NULL CHECK (status IN ('running', 'completed', 'failed')),
        notes_read INTEGER NOT NULL DEFAULT 0,
        new_notes INTEGER NOT NULL DEFAULT 0,
        ai_analyzed INTEGER NOT NULL DEFAULT 0,
        high_intent_notes INTEGER NOT NULL DEFAULT 0,
        drafts_created INTEGER NOT NULL DEFAULT 0,
        comments_read INTEGER NOT NULL DEFAULT 0,
        new_comments INTEGER NOT NULL DEFAULT 0,
        high_intent_comments INTEGER NOT NULL DEFAULT 0,
        reply_drafts_created INTEGER NOT NULL DEFAULT 0,
        error TEXT,
        started_at TEXT NOT NULL,
        finished_at TEXT
      );

      CREATE TABLE IF NOT EXISTS copy_templates (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        target_type TEXT NOT NULL CHECK (target_type IN ('note', 'comment', 'both')),
        category TEXT NOT NULL DEFAULT '通用',
        content TEXT NOT NULL,
        locked_suffix TEXT NOT NULL DEFAULT '',
        is_default INTEGER NOT NULL DEFAULT 0,
        enabled INTEGER NOT NULL DEFAULT 1,
        use_count INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS copy_template_defaults (
        target_type TEXT PRIMARY KEY CHECK (target_type IN ('note', 'comment')),
        template_id TEXT NOT NULL REFERENCES copy_templates(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS operation_settings (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        daily_publish_limit INTEGER NOT NULL DEFAULT 20,
        min_interval_minutes INTEGER NOT NULL DEFAULT 5,
        max_per_note INTEGER NOT NULL DEFAULT 3,
        pause_after_failures INTEGER NOT NULL DEFAULT 3,
        retention_days INTEGER NOT NULL DEFAULT 30,
        stale_opportunity_days INTEGER NOT NULL DEFAULT 30,
        verify_after_publish INTEGER NOT NULL DEFAULT 1,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS task_keyword_stats (
        task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        keyword TEXT NOT NULL,
        runs INTEGER NOT NULL DEFAULT 0,
        found_count INTEGER NOT NULL DEFAULT 0,
        new_count INTEGER NOT NULL DEFAULT 0,
        valuable_count INTEGER NOT NULL DEFAULT 0,
        duplicate_count INTEGER NOT NULL DEFAULT 0,
        last_run_at TEXT NOT NULL,
        PRIMARY KEY (task_id, keyword)
      );

      CREATE TABLE IF NOT EXISTS publication_checks (
        id TEXT PRIMARY KEY,
        draft_id TEXT NOT NULL REFERENCES drafts(id) ON DELETE CASCADE,
        status TEXT NOT NULL,
        message TEXT,
        checked_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS ai_usage (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL,
        model TEXT NOT NULL,
        prompt_tokens INTEGER NOT NULL DEFAULT 0,
        completion_tokens INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS ai_providers (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        provider TEXT NOT NULL,
        api_type TEXT NOT NULL,
        auth_mode TEXT NOT NULL,
        base_url TEXT NOT NULL,
        model TEXT NOT NULL DEFAULT '',
        enabled INTEGER NOT NULL DEFAULT 0,
        is_active INTEGER NOT NULL DEFAULT 0,
        connection_status TEXT NOT NULL DEFAULT 'idle',
        connection_message TEXT,
        models_json TEXT NOT NULL DEFAULT '[]',
        models_loaded_at TEXT,
        last_tested_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS opportunity_suppressions (
        type TEXT NOT NULL CHECK (type IN ('note', 'comment')),
        external_id TEXT NOT NULL,
        deleted_at TEXT NOT NULL,
        PRIMARY KEY (type, external_id)
      );

      CREATE TABLE IF NOT EXISTS publish_batches (
        id TEXT PRIMARY KEY,
        account_id TEXT NOT NULL REFERENCES accounts(id),
        status TEXT NOT NULL,
        total INTEGER NOT NULL,
        succeeded INTEGER NOT NULL DEFAULT 0,
        failed INTEGER NOT NULL DEFAULT 0,
        skipped INTEGER NOT NULL DEFAULT 0,
        risk_count INTEGER NOT NULL DEFAULT 0,
        current_draft_id TEXT,
        error TEXT,
        stop_requested INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        started_at TEXT,
        finished_at TEXT
      );

      CREATE TABLE IF NOT EXISTS publish_batch_items (
        id TEXT PRIMARY KEY,
        batch_id TEXT NOT NULL REFERENCES publish_batches(id) ON DELETE CASCADE,
        draft_id TEXT NOT NULL REFERENCES drafts(id) ON DELETE CASCADE,
        position INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'waiting',
        error TEXT,
        started_at TEXT,
        finished_at TEXT,
        UNIQUE (batch_id, draft_id)
      );

      CREATE INDEX IF NOT EXISTS idx_notes_task_id ON notes(task_id);
      CREATE INDEX IF NOT EXISTS idx_task_notes_note_id ON task_notes(note_db_id);
      CREATE INDEX IF NOT EXISTS idx_comments_task ON comments(task_id, captured_at DESC);
      CREATE INDEX IF NOT EXISTS idx_comments_note ON comments(note_db_id, captured_at DESC);
      CREATE INDEX IF NOT EXISTS idx_comments_intent ON comments(lead_score DESC, published_at DESC);
      CREATE INDEX IF NOT EXISTS idx_drafts_status ON drafts(status);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_drafts_note_target ON drafts(note_db_id) WHERE comment_db_id IS NULL;
      CREATE UNIQUE INDEX IF NOT EXISTS idx_drafts_comment_target ON drafts(comment_db_id) WHERE comment_db_id IS NOT NULL;
      CREATE INDEX IF NOT EXISTS idx_audit_created_at ON audit_logs(created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_task_runs_started_at ON task_runs(started_at DESC);
      CREATE INDEX IF NOT EXISTS idx_tasks_lifecycle ON tasks(lifecycle_status, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_notes_lead_score ON notes(lead_score DESC);
      CREATE INDEX IF NOT EXISTS idx_notes_dismissed ON notes(dismissed_at, crawled_at DESC);
      CREATE INDEX IF NOT EXISTS idx_comments_dismissed ON comments(dismissed_at, captured_at DESC);
      CREATE INDEX IF NOT EXISTS idx_drafts_account_status ON drafts(account_id, status, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_publication_checks_draft ON publication_checks(draft_id, checked_at DESC);
      CREATE INDEX IF NOT EXISTS idx_ai_usage_created ON ai_usage(created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_ai_providers_active ON ai_providers(is_active DESC, created_at ASC);
      CREATE INDEX IF NOT EXISTS idx_publish_batches_created ON publish_batches(created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_publish_batch_items_status ON publish_batch_items(batch_id, status, position);
    `);

    const timestamp = now();

    // 将旧版单一默认文案一次性映射为两个独立默认位置，后续只读取映射表。
    for (const targetType of ["note", "comment"]) {
      this.db.prepare(`
        INSERT OR IGNORE INTO copy_template_defaults (target_type, template_id)
        SELECT ?, id FROM copy_templates
        WHERE is_default = 1 AND enabled = 1 AND target_type IN (?, 'both')
        ORDER BY updated_at DESC LIMIT 1
      `).run(targetType, targetType);
    }
    this.db.prepare("UPDATE copy_templates SET is_default = 0 WHERE is_default <> 0").run();

    // 发布中断时无法确认平台是否已接收，保留为失败记录，避免服务重启后重复发送。
    this.db.prepare(`
      UPDATE drafts
      SET status = 'failed', error = '服务在发布过程中中断，请先到小红书确认结果后再重试',
          failure_stage = 'interrupted', updated_at = ?
      WHERE status = 'publishing'
    `).run(timestamp);
    this.db.prepare(`
      UPDATE publish_batch_items
      SET status = 'failed', error = '服务在发布过程中中断，请先确认平台结果', finished_at = ?
      WHERE status = 'running'
    `).run(timestamp);
    this.db.prepare(`
      UPDATE publish_batches
      SET status = 'paused', error = '服务已重启，请确认中断项后继续', current_draft_id = NULL,
          stop_requested = 0,
          succeeded = (SELECT COUNT(*) FROM publish_batch_items i WHERE i.batch_id = publish_batches.id AND i.status = 'published'),
          failed = (SELECT COUNT(*) FROM publish_batch_items i WHERE i.batch_id = publish_batches.id AND i.status = 'failed'),
          skipped = (SELECT COUNT(*) FROM publish_batch_items i WHERE i.batch_id = publish_batches.id AND i.status = 'skipped'),
          updated_at = ?
      WHERE status IN ('queued', 'running', 'waiting')
    `).run(timestamp);
    this.db.prepare(`
      INSERT OR IGNORE INTO accounts (id, name, profile_key, is_active, created_at, updated_at)
      VALUES ('default', '主运营账号', 'browser-profile', 1, ?, ?)
    `).run(timestamp, timestamp);

    this.db.prepare(`
      INSERT OR IGNORE INTO operation_settings (id, updated_at)
      VALUES (1, ?)
    `).run(timestamp);

    this.db.prepare(`
      INSERT OR IGNORE INTO ai_providers (
        id, name, provider, api_type, auth_mode, base_url, model,
        enabled, is_active, created_at, updated_at
      ) VALUES ('default-openai', 'OpenAI', 'openai', 'chat_completions', 'bearer',
        'https://api.openai.com/v1', '', 0, 1, ?, ?)
    `).run(timestamp, timestamp);

  }

  close() {
    this.db.close();
  }

  listAccounts() {
    return this.db.prepare("SELECT * FROM accounts ORDER BY is_active DESC, created_at ASC").all().map((row) => ({
      id: row.id,
      name: row.name,
      profileKey: row.profile_key,
      phoneMasked: row.phone_masked || null,
      platformUserId: row.platform_user_id || null,
      platformUserName: row.platform_user_name || null,
      active: Boolean(row.is_active),
      createdAt: row.created_at,
      updatedAt: row.updated_at
    }));
  }

  getAccount(id) {
    return this.listAccounts().find((account) => account.id === id) || null;
  }

  getActiveAccount() {
    return this.listAccounts().find((account) => account.active) || this.getAccount("default");
  }

  createAccount(input) {
    const id = randomUUID();
    const timestamp = now();
    this.db.prepare(`
      INSERT INTO accounts (id, name, profile_key, phone_masked, is_active, created_at, updated_at)
      VALUES (?, ?, ?, ?, 0, ?, ?)
    `).run(id, input.name.trim(), `browser-profiles/${id}`, input.phoneMasked || null, timestamp, timestamp);
    this.addAudit("account_created", "account", id, `已添加账号「${input.name.trim()}」`);
    return this.getAccount(id);
  }

  activateAccount(id) {
    const account = this.getAccount(id);
    if (!account) return null;
    const transaction = this.db.transaction(() => {
      this.db.prepare("UPDATE accounts SET is_active = 0").run();
      this.db.prepare("UPDATE accounts SET is_active = 1, updated_at = ? WHERE id = ?").run(now(), id);
    });
    transaction();
    this.addAudit("account_activated", "account", id, `已切换账号「${account.name}」`);
    return this.getAccount(id);
  }

  updateAccountIdentity(id, identity = {}) {
    const account = this.getAccount(id);
    if (!account) return null;
    this.db.prepare(`
      UPDATE accounts
      SET platform_user_id = COALESCE(?, platform_user_id),
          platform_user_name = COALESCE(?, platform_user_name), updated_at = ?
      WHERE id = ?
    `).run(identity.userId || null, identity.userName || null, now(), id);
    return this.getAccount(id);
  }

  deleteAccount(id) {
    if (id === "default" || this.getActiveAccount()?.id === id) return false;
    const account = this.getAccount(id);
    if (!account) return false;
    const taskCount = Number(this.db.prepare("SELECT COUNT(*) AS count FROM tasks WHERE account_id = ?").get(id).count);
    if (taskCount) throw new Error("该账号仍有关联任务，不能删除");
    this.db.prepare("DELETE FROM accounts WHERE id = ?").run(id);
    this.addAudit("account_deleted", "account", id, `已删除账号「${account.name}」`);
    return true;
  }

  listCopyTemplates() {
    return this.db.prepare(`
      SELECT ct.*,
             MAX(CASE WHEN d.target_type = 'note' THEN 1 ELSE 0 END) AS is_default_note,
             MAX(CASE WHEN d.target_type = 'comment' THEN 1 ELSE 0 END) AS is_default_comment
      FROM copy_templates ct
      LEFT JOIN copy_template_defaults d ON d.template_id = ct.id
      GROUP BY ct.id
      ORDER BY (is_default_note + is_default_comment) DESC, ct.updated_at DESC
    `).all().map((row) => ({
      id: row.id,
      name: row.name,
      targetType: row.target_type,
      category: row.category,
      content: row.content,
      lockedSuffix: row.locked_suffix,
      defaultNote: Boolean(row.is_default_note),
      defaultComment: Boolean(row.is_default_comment),
      enabled: Boolean(row.enabled),
      useCount: Number(row.use_count || 0),
      createdAt: row.created_at,
      updatedAt: row.updated_at
    }));
  }

  getCopyTemplate(id) {
    return this.listCopyTemplates().find((template) => template.id === id) || null;
  }

  getDefaultCopyTemplate(targetType) {
    const mapping = this.db.prepare("SELECT template_id FROM copy_template_defaults WHERE target_type = ?").get(targetType);
    const template = mapping ? this.getCopyTemplate(mapping.template_id) : null;
    return template?.enabled && [targetType, "both"].includes(template.targetType) ? template : null;
  }

  updateCopyTemplateDefaults(id, input) {
    for (const [targetType, field] of [["note", "defaultNote"], ["comment", "defaultComment"]]) {
      if (input[field]) {
        this.db.prepare(`
          INSERT INTO copy_template_defaults (target_type, template_id) VALUES (?, ?)
          ON CONFLICT(target_type) DO UPDATE SET template_id = excluded.template_id
        `).run(targetType, id);
      } else {
        this.db.prepare("DELETE FROM copy_template_defaults WHERE target_type = ? AND template_id = ?").run(targetType, id);
      }
    }
  }

  createCopyTemplate(input) {
    const id = randomUUID();
    const timestamp = now();
    const transaction = this.db.transaction(() => {
      this.db.prepare(`
        INSERT INTO copy_templates (
          id, name, target_type, category, content, locked_suffix, is_default, enabled, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        id,
        input.name.trim(),
        input.targetType,
        input.category?.trim() || "通用",
        input.content.trim(),
        input.lockedSuffix?.trim() || "",
        0,
        input.enabled === false ? 0 : 1,
        timestamp,
        timestamp
      );
      this.updateCopyTemplateDefaults(id, input);
    });
    transaction();
    this.addAudit("template_created", "template", id, `已创建文案「${input.name.trim()}」`);
    return this.getCopyTemplate(id);
  }

  updateCopyTemplate(id, changes) {
    const current = this.getCopyTemplate(id);
    if (!current) return null;
    const next = { ...current, ...changes };
    const transaction = this.db.transaction(() => {
      this.db.prepare(`
        UPDATE copy_templates
        SET name = ?, target_type = ?, category = ?, content = ?, locked_suffix = ?,
            is_default = ?, enabled = ?, updated_at = ?
        WHERE id = ?
      `).run(
        next.name.trim(),
        next.targetType,
        next.category?.trim() || "通用",
        next.content.trim(),
        next.lockedSuffix?.trim() || "",
        0,
        next.enabled ? 1 : 0,
        now(),
        id
      );
      this.updateCopyTemplateDefaults(id, next);
    });
    transaction();
    this.addAudit("template_updated", "template", id, `已更新文案「${next.name.trim()}」`);
    return this.getCopyTemplate(id);
  }

  deleteCopyTemplate(id) {
    const template = this.getCopyTemplate(id);
    if (!template) return false;
    if (template.defaultNote || template.defaultComment) throw new Error("默认文案不能删除，请先设置其他默认文案");
    this.db.prepare("DELETE FROM copy_templates WHERE id = ?").run(id);
    this.addAudit("template_deleted", "template", id, `已删除文案「${template.name}」`);
    return true;
  }

  incrementTemplateUse(id) {
    if (id) this.db.prepare("UPDATE copy_templates SET use_count = use_count + 1 WHERE id = ?").run(id);
  }

  getOperationSettings() {
    const row = this.db.prepare("SELECT * FROM operation_settings WHERE id = 1").get();
    return {
      dailyPublishLimit: Number(row.daily_publish_limit),
      minIntervalMinutes: Number(row.min_interval_minutes),
      maxPerNote: Number(row.max_per_note),
      pauseAfterFailures: Number(row.pause_after_failures),
      retentionDays: Number(row.retention_days),
      staleOpportunityDays: Number(row.stale_opportunity_days),
      verifyAfterPublish: Boolean(row.verify_after_publish),
      updatedAt: row.updated_at
    };
  }

  updateOperationSettings(input) {
    this.db.prepare(`
      UPDATE operation_settings
      SET daily_publish_limit = ?, min_interval_minutes = ?, max_per_note = ?,
          pause_after_failures = ?, retention_days = ?, stale_opportunity_days = ?,
          verify_after_publish = ?, updated_at = ?
      WHERE id = 1
    `).run(
      input.dailyPublishLimit,
      input.minIntervalMinutes,
      input.maxPerNote,
      input.pauseAfterFailures,
      input.retentionDays,
      input.staleOpportunityDays,
      input.verifyAfterPublish ? 1 : 0,
      now()
    );
    this.addAudit("operation_settings_updated", "settings", "operation", "执行规则已更新");
    return this.getOperationSettings();
  }

  createTask(input) {
    const id = randomUUID();
    const timestamp = now();
    const accountId = input.accountId || this.getActiveAccount()?.id || "default";
    const query = input.query?.trim() || null;
    const queryTerms = (query || "").split(/[、,，\r\n]+/u).map((item) => item.trim()).filter(Boolean);
    const urls = (input.urls || []).map((url) => url.trim()).filter(Boolean);
    const defaultName = input.source === "keyword"
      ? queryTerms.length > 1 ? `${queryTerms[0]} 等 ${queryTerms.length} 个关键词` : queryTerms[0] || "关键词任务"
      : `${urls.length} 篇指定帖子`;
    const scheduleInterval = input.scheduleIntervalMinutes || null;
    const nextRunAt = scheduleInterval
      ? new Date(Date.now() + scheduleInterval * 60_000).toISOString()
      : null;

    this.db.prepare(`
      INSERT INTO tasks (
        id, account_id, name, source, query, urls_json, max_notes, generate_drafts, draft_filter, comment_template,
        schedule_enabled, schedule_interval_minutes, next_run_at, lifecycle_status, ai_mode,
        lead_threshold, exclude_keywords_json, ai_prompt, capture_comments, comment_note_limit,
        max_comments_per_note, comment_concurrency, generate_reply_drafts, reply_template,
        note_template_id, reply_template_id, incremental_only, status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)
    `).run(
      id,
      accountId,
      input.name?.trim() || defaultName,
      input.source,
      query,
      JSON.stringify(urls),
      input.maxNotes || 20,
      input.generateDrafts === false ? 0 : 1,
      input.draftFilter || "all",
      input.commentTemplate?.trim() || null,
      scheduleInterval ? 1 : 0,
      scheduleInterval,
      nextRunAt,
      input.aiMode || "inherit",
      input.leadThreshold ?? 60,
      JSON.stringify(input.excludeKeywords || []),
      input.aiPrompt?.trim() || null,
      input.captureComments === false ? 0 : 1,
      input.commentNoteLimit ?? 3,
      input.maxCommentsPerNote ?? 20,
      input.commentConcurrency ?? 1,
      input.generateReplyDrafts === false ? 0 : 1,
      input.replyTemplate?.trim() || null,
      input.noteTemplateId || null,
      input.replyTemplateId || null,
      input.incrementalOnly === false ? 0 : 1,
      timestamp,
      timestamp
    );

    this.addAudit("task_created", "task", id, `已创建任务「${input.name?.trim() || defaultName}」`);
    return this.getTask(id);
  }

  getTask(id) {
    const row = this.db.prepare(`
      SELECT t.*, COUNT(tn.note_db_id) AS note_count,
             (SELECT COUNT(*) FROM comments c WHERE c.task_id = t.id) AS comment_count
      FROM tasks t LEFT JOIN task_notes tn ON tn.task_id = t.id
      WHERE t.id = ? GROUP BY t.id
    `).get(id);
    return row ? this.mapTask(row) : null;
  }

  listTasks(limit = 100, { includeArchived = true } = {}) {
    return this.db.prepare(`
      SELECT t.*, COUNT(tn.note_db_id) AS note_count,
             (SELECT COUNT(*) FROM comments c WHERE c.task_id = t.id) AS comment_count
      FROM tasks t LEFT JOIN task_notes tn ON tn.task_id = t.id
      ${includeArchived ? "" : "WHERE t.lifecycle_status <> 'archived'"}
      GROUP BY t.id ORDER BY t.created_at DESC LIMIT ?
    `).all(limit).map((row) => this.mapTask(row));
  }

  updateTaskStatus(id, status, error = null) {
    const timestamp = now();
    this.db.prepare(`
      UPDATE tasks
      SET status = ?, error = ?, updated_at = ?,
          last_run_at = CASE WHEN ? = 'running' THEN ? ELSE last_run_at END
      WHERE id = ?
    `).run(status, error, timestamp, status, timestamp, id);
  }

  updateTask(id, changes) {
    const task = this.getTask(id);
    if (!task) return null;
    const timestamp = now();
    const name = changes.name === undefined ? task.name : changes.name.trim();
    const source = changes.source || task.source;
    const query = changes.query === undefined ? task.query : changes.query?.trim() || null;
    const urls = changes.urls === undefined
      ? task.urls
      : changes.urls.map((url) => url.trim()).filter(Boolean);
    const maxNotes = changes.maxNotes ?? task.maxNotes;
    const commentTemplate = changes.commentTemplate === undefined
      ? task.commentTemplate
      : changes.commentTemplate?.trim() || null;
    const draftFilter = changes.draftFilter || task.draftFilter;
    const generateDrafts = changes.generateDrafts === undefined
      ? task.generateDrafts
      : changes.generateDrafts;
    const aiMode = changes.aiMode || task.aiMode;
    const leadThreshold = changes.leadThreshold ?? task.leadThreshold;
    const excludeKeywords = changes.excludeKeywords === undefined
      ? task.excludeKeywords
      : changes.excludeKeywords.map((keyword) => keyword.trim()).filter(Boolean);
    const aiPrompt = changes.aiPrompt === undefined
      ? task.aiPrompt
      : changes.aiPrompt?.trim() || null;
    const captureComments = changes.captureComments === undefined
      ? task.captureComments
      : changes.captureComments;
    const commentNoteLimit = changes.commentNoteLimit ?? task.commentNoteLimit;
    const maxCommentsPerNote = changes.maxCommentsPerNote ?? task.maxCommentsPerNote;
    const commentConcurrency = changes.commentConcurrency ?? task.commentConcurrency;
    const generateReplyDrafts = changes.generateReplyDrafts === undefined
      ? task.generateReplyDrafts
      : changes.generateReplyDrafts;
    const replyTemplate = changes.replyTemplate === undefined
      ? task.replyTemplate
      : changes.replyTemplate?.trim() || null;
    const noteTemplateId = changes.noteTemplateId === undefined ? task.noteTemplateId : changes.noteTemplateId || null;
    const replyTemplateId = changes.replyTemplateId === undefined ? task.replyTemplateId : changes.replyTemplateId || null;
    const incrementalOnly = changes.incrementalOnly === undefined ? task.incrementalOnly : changes.incrementalOnly;
    const scheduleInterval = changes.scheduleIntervalMinutes === undefined
      ? task.scheduleIntervalMinutes
      : changes.scheduleIntervalMinutes || null;
    const scheduleEnabled = task.lifecycleStatus === "active" && Boolean(scheduleInterval);
    const nextRunAt = scheduleEnabled
      ? task.scheduleIntervalMinutes === scheduleInterval && task.nextRunAt
        ? task.nextRunAt
        : new Date(Date.now() + scheduleInterval * 60_000).toISOString()
      : null;

    this.db.prepare(`
      UPDATE tasks
      SET name = ?, source = ?, query = ?, urls_json = ?, max_notes = ?,
          comment_template = ?, draft_filter = ?, generate_drafts = ?, ai_mode = ?,
          lead_threshold = ?, exclude_keywords_json = ?, ai_prompt = ?,
          capture_comments = ?, comment_note_limit = ?, max_comments_per_note = ?,
          comment_concurrency = ?, generate_reply_drafts = ?, reply_template = ?,
          note_template_id = ?, reply_template_id = ?, incremental_only = ?,
          schedule_enabled = ?, schedule_interval_minutes = ?, next_run_at = ?, updated_at = ?
      WHERE id = ?
    `).run(
      name,
      source,
      query,
      JSON.stringify(urls),
      maxNotes,
      commentTemplate,
      draftFilter,
      generateDrafts ? 1 : 0,
      aiMode,
      leadThreshold,
      JSON.stringify(excludeKeywords),
      aiPrompt,
      captureComments ? 1 : 0,
      commentNoteLimit,
      maxCommentsPerNote,
      commentConcurrency,
      generateReplyDrafts ? 1 : 0,
      replyTemplate,
      noteTemplateId,
      replyTemplateId,
      incrementalOnly ? 1 : 0,
      scheduleEnabled ? 1 : 0,
      scheduleInterval,
      nextRunAt,
      timestamp,
      id
    );
    this.addAudit("task_updated", "task", id, `已更新任务「${name}」`);
    return this.getTask(id);
  }

  updateTaskLifecycle(id, lifecycleStatus) {
    const task = this.getTask(id);
    if (!task) return null;
    const timestamp = now();
    const scheduleEnabled = lifecycleStatus === "active" && Boolean(task.scheduleIntervalMinutes);
    const nextRunAt = scheduleEnabled
      ? new Date(Date.now() + task.scheduleIntervalMinutes * 60_000).toISOString()
      : null;
    const archivedAt = lifecycleStatus === "archived" ? timestamp : null;
    this.db.prepare(`
      UPDATE tasks
      SET lifecycle_status = ?, schedule_enabled = ?, next_run_at = ?, archived_at = ?, updated_at = ?
      WHERE id = ?
    `).run(lifecycleStatus, scheduleEnabled ? 1 : 0, nextRunAt, archivedAt, timestamp, id);
    const messages = {
      active: `已恢复任务「${task.name}」`,
      paused: `已暂停任务「${task.name}」`,
      archived: `已归档任务「${task.name}」`
    };
    this.addAudit(`task_${lifecycleStatus}`, "task", id, messages[lifecycleStatus]);
    return this.getTask(id);
  }

  duplicateTask(id) {
    const task = this.getTask(id);
    if (!task) return null;
    return this.createTask({
      ...task,
      name: `${task.name} 副本`,
      scheduleIntervalMinutes: null
    });
  }

  getTaskDetail(id) {
    const task = this.getTask(id);
    if (!task) return null;
    const stats = this.db.prepare(`
      SELECT
        COUNT(DISTINCT tn.note_db_id) AS note_count,
        COUNT(DISTINCT CASE WHEN n.lead_score >= t.lead_threshold THEN n.id END) AS high_intent_count,
        COUNT(DISTINCT d.id) AS draft_count,
        COUNT(DISTINCT c.id) AS comment_count,
        COUNT(DISTINCT CASE WHEN c.lead_score >= t.lead_threshold THEN c.id END) AS high_intent_comment_count,
        COUNT(DISTINCT CASE WHEN d.comment_db_id IS NOT NULL THEN d.id END) AS reply_draft_count,
        COUNT(DISTINCT CASE WHEN d.status = 'published' THEN d.id END) AS published_count,
        COUNT(DISTINCT CASE WHEN n.analysis_source = 'ai' THEN n.id END) AS ai_analyzed_count,
        COUNT(DISTINCT CASE WHEN c.analysis_source = 'ai' THEN c.id END) AS ai_analyzed_comment_count
      FROM tasks t
      LEFT JOIN task_notes tn ON tn.task_id = t.id
      LEFT JOIN notes n ON n.id = tn.note_db_id
      LEFT JOIN comments c ON c.task_id = t.id AND c.note_db_id = n.id
      LEFT JOIN drafts d ON d.note_db_id = n.id
      WHERE t.id = ?
    `).get(id);
    return {
      ...task,
      stats: {
        noteCount: Number(stats.note_count || 0),
        highIntentCount: Number(stats.high_intent_count || 0),
        draftCount: Number(stats.draft_count || 0),
        commentCount: Number(stats.comment_count || 0),
        highIntentCommentCount: Number(stats.high_intent_comment_count || 0),
        replyDraftCount: Number(stats.reply_draft_count || 0),
        publishedCount: Number(stats.published_count || 0),
        aiAnalyzedCount: Number(stats.ai_analyzed_count || 0),
        aiAnalyzedCommentCount: Number(stats.ai_analyzed_comment_count || 0)
      },
      runs: this.listTaskRuns(20, id)
    };
  }

  deleteTask(id) {
    const task = this.getTask(id);
    if (!task) return false;

    // 若帖子还属于其他任务，先转移其来源任务，避免级联删除共享帖子和草稿。
    const ownedNotes = this.db.prepare("SELECT id FROM notes WHERE task_id = ?").all(id);
    const replacementQuery = this.db.prepare(`
      SELECT task_id FROM task_notes
      WHERE note_db_id = ? AND task_id <> ?
      ORDER BY first_seen_at ASC LIMIT 1
    `);
    const updateOrigin = this.db.prepare("UPDATE notes SET task_id = ? WHERE id = ?");
    for (const note of ownedNotes) {
      const replacement = replacementQuery.get(note.id, id);
      if (replacement) updateOrigin.run(replacement.task_id, note.id);
    }
    this.db.prepare("DELETE FROM tasks WHERE id = ?").run(id);
    this.addAudit("task_deleted", "task", id, `已删除任务「${task.name}」`);
    return true;
  }

  upsertNote(taskId, note) {
    const timestamp = now();
    const existing = this.db.prepare("SELECT id, task_id FROM notes WHERE note_id = ?").get(note.noteId);
    const id = existing?.id || randomUUID();

    // 笔记 ID 是幂等键，重复采集只刷新内容和来源，不产生重复发布文案。
    this.db.prepare(`
      INSERT INTO notes (
        id, note_id, task_id, title, author_name, author_url, source_url,
        canonical_url, cover_url, metrics_text, lead_score, lead_reason, lead_category,
        analysis_source, analysis_model, analyzed_at, published_at_text, published_at,
        matched_keywords_json, value_factors_json, crawled_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(note_id) DO UPDATE SET
        title = CASE WHEN excluded.title = '未命名笔记' THEN notes.title ELSE excluded.title END,
        author_name = CASE WHEN excluded.author_name = '未知作者' THEN notes.author_name ELSE excluded.author_name END,
        author_url = COALESCE(excluded.author_url, notes.author_url),
        source_url = excluded.source_url,
        canonical_url = excluded.canonical_url,
        cover_url = COALESCE(excluded.cover_url, notes.cover_url),
        metrics_text = COALESCE(excluded.metrics_text, notes.metrics_text),
        lead_score = excluded.lead_score,
        lead_reason = excluded.lead_reason,
        lead_category = excluded.lead_category,
        analysis_source = excluded.analysis_source,
        analysis_model = excluded.analysis_model,
        analyzed_at = excluded.analyzed_at,
        published_at_text = COALESCE(excluded.published_at_text, notes.published_at_text),
        published_at = COALESCE(excluded.published_at, notes.published_at),
        matched_keywords_json = excluded.matched_keywords_json,
        value_factors_json = excluded.value_factors_json,
        crawled_at = excluded.crawled_at
    `).run(
      id,
      note.noteId,
      taskId,
      note.title,
      note.authorName,
      note.authorUrl,
      note.sourceUrl,
      note.canonicalUrl,
      note.coverUrl,
      note.metricsText,
      note.leadScore || 0,
      note.leadReason || null,
      note.leadCategory || null,
      note.analysisSource || "rules",
      note.analysisModel || null,
      note.analysisSource === "off" ? null : timestamp,
      note.publishedAtText || null,
      note.publishedAt || null,
      JSON.stringify(note.matchedKeywords || []),
      JSON.stringify(note.valueFactors || []),
      timestamp
    );

    this.db.prepare(`
      INSERT INTO task_notes (task_id, note_db_id, first_seen_at, last_seen_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(task_id, note_db_id) DO UPDATE SET last_seen_at = excluded.last_seen_at
    `).run(taskId, id, timestamp, timestamp);

    return this.getNote(id);
  }

  getNote(id) {
    const row = this.db.prepare(this.noteSelect("WHERE n.id = ?")).get(id);
    return row ? this.mapNote(row) : null;
  }

  getNoteByExternalId(noteId) {
    const row = this.db.prepare(this.noteSelect("WHERE n.note_id = ?")).get(noteId);
    return row ? this.mapNote(row) : null;
  }

  isTaskNoteKnown(taskId, noteId) {
    return Boolean(this.db.prepare(`
      SELECT 1 FROM task_notes tn JOIN notes n ON n.id = tn.note_db_id
      WHERE tn.task_id = ? AND n.note_id = ?
    `).get(taskId, noteId));
  }

  listNotes(limit = 200) {
    return this.db.prepare(this.noteSelect("", "ORDER BY n.crawled_at DESC LIMIT ?"))
      .all(limit)
      .map((row) => this.mapNote(row));
  }

  paginateNotes(filters = {}) {
    const page = Math.max(1, Number(filters.page) || 1);
    const pageSize = [20, 50, 100].includes(Number(filters.pageSize)) ? Number(filters.pageSize) : 20;
    const conditions = [];
    const parameters = [];
    const keyword = String(filters.search || "").trim();
    if (keyword) {
      const pattern = `%${keyword}%`;
      conditions.push(`(
        n.title LIKE ? OR n.author_name LIKE ? OR EXISTS (
          SELECT 1 FROM task_notes stn JOIN tasks st ON st.id = stn.task_id
          WHERE stn.note_db_id = n.id AND st.name LIKE ?
        )
      )`);
      parameters.push(pattern, pattern, pattern);
    }
    if (filters.taskId && filters.taskId !== "all") {
      conditions.push("EXISTS (SELECT 1 FROM task_notes ftn WHERE ftn.note_db_id = n.id AND ftn.task_id = ?)");
      parameters.push(filters.taskId);
    }
    if (filters.intent === "high") conditions.push("n.lead_score >= 60");
    else if (filters.intent && filters.intent !== "all") {
      conditions.push("n.lead_category = ?");
      parameters.push(filters.intent);
    }
    if (filters.state === "active") conditions.push("n.dismissed_at IS NULL");
    else if (filters.state === "skipped") conditions.push("n.dismissed_at IS NOT NULL");
    if ([1, 3, 7, 30].includes(Number(filters.days))) {
      conditions.push("COALESCE(n.published_at, n.crawled_at) >= ?");
      parameters.push(new Date(Date.now() - Number(filters.days) * 86_400_000).toISOString());
    }
    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const orderBy = filters.sort === "newest"
      ? "COALESCE(n.published_at, n.crawled_at) DESC"
      : filters.sort === "engagement"
        ? "CASE WHEN lower(COALESCE(n.metrics_text, '')) LIKE '%万%' OR lower(COALESCE(n.metrics_text, '')) LIKE '%w%' THEN CAST(REPLACE(REPLACE(lower(n.metrics_text), '万', ''), 'w', '') AS REAL) * 10000 ELSE CAST(COALESCE(n.metrics_text, '0') AS REAL) END DESC"
        : "n.lead_score DESC, COALESCE(n.published_at, n.crawled_at) DESC";
    const total = Number(this.db.prepare(`SELECT COUNT(*) AS count FROM notes n ${where}`).get(...parameters).count);
    const items = this.db.prepare(this.noteSelect(
      where,
      `ORDER BY ${orderBy} LIMIT ? OFFSET ?`
    )).all(...parameters, pageSize, (page - 1) * pageSize).map((row) => this.mapNote(row));
    return { items, page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) };
  }

  upsertComment(taskId, noteDbId, comment) {
    const timestamp = now();
    const id = randomUUID();
    this.db.prepare(`
      INSERT INTO comments (
        id, task_id, note_db_id, comment_id, parent_comment_id, author_id, author_name,
        author_url, content, published_at_text, published_at, location, like_count,
        reply_count, is_reply, lead_score, lead_reason, lead_category, analysis_source,
        analysis_model, analyzed_at, value_factors_json, first_seen_at, captured_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(task_id, comment_id) DO UPDATE SET
        parent_comment_id = excluded.parent_comment_id,
        author_id = COALESCE(excluded.author_id, comments.author_id),
        author_name = excluded.author_name,
        author_url = COALESCE(excluded.author_url, comments.author_url),
        content = excluded.content,
        published_at_text = COALESCE(excluded.published_at_text, comments.published_at_text),
        published_at = COALESCE(excluded.published_at, comments.published_at),
        location = COALESCE(excluded.location, comments.location),
        like_count = excluded.like_count,
        reply_count = excluded.reply_count,
        is_reply = excluded.is_reply,
        lead_score = excluded.lead_score,
        lead_reason = excluded.lead_reason,
        lead_category = excluded.lead_category,
        analysis_source = excluded.analysis_source,
        analysis_model = excluded.analysis_model,
        analyzed_at = excluded.analyzed_at,
        value_factors_json = excluded.value_factors_json,
        captured_at = excluded.captured_at
    `).run(
      id,
      taskId,
      noteDbId,
      comment.commentId,
      comment.parentCommentId || null,
      comment.authorId || null,
      comment.authorName,
      comment.authorUrl || null,
      comment.content,
      comment.publishedAtText || null,
      comment.publishedAt || null,
      comment.location || null,
      comment.likeCount || 0,
      comment.replyCount || 0,
      comment.isReply ? 1 : 0,
      comment.leadScore || 0,
      comment.leadReason || null,
      comment.leadCategory || null,
      comment.analysisSource || "rules",
      comment.analysisModel || null,
      comment.analysisSource === "off" ? null : timestamp,
      JSON.stringify(comment.valueFactors || []),
      timestamp,
      timestamp
    );
    return this.getCommentByExternalId(taskId, comment.commentId);
  }

  getComment(id) {
    const row = this.db.prepare(this.commentSelect("WHERE c.id = ?")).get(id);
    return row ? this.mapComment(row) : null;
  }

  getCommentByExternalId(taskId, commentId) {
    const row = this.db.prepare(this.commentSelect("WHERE c.task_id = ? AND c.comment_id = ?"))
      .get(taskId, commentId);
    return row ? this.mapComment(row) : null;
  }

  listComments(limit = 500) {
    return this.db.prepare(this.commentSelect("ORDER BY COALESCE(c.published_at, c.captured_at) DESC LIMIT ?"))
      .all(limit)
      .map((row) => this.mapComment(row));
  }

  paginateComments(filters = {}) {
    const page = Math.max(1, Number(filters.page) || 1);
    const pageSize = [20, 50, 100].includes(Number(filters.pageSize)) ? Number(filters.pageSize) : 20;
    const conditions = [];
    const parameters = [];
    const keyword = String(filters.search || "").trim();
    if (keyword) {
      const pattern = `%${keyword}%`;
      conditions.push("(c.content LIKE ? OR c.author_name LIKE ? OR n.title LIKE ?)");
      parameters.push(pattern, pattern, pattern);
    }
    if (filters.taskId && filters.taskId !== "all") {
      conditions.push("c.task_id = ?");
      parameters.push(filters.taskId);
    }
    if (filters.intent === "high") conditions.push("c.lead_score >= 60");
    else if (filters.intent && filters.intent !== "all") {
      conditions.push("c.lead_category = ?");
      parameters.push(filters.intent);
    }
    if (filters.state === "active") conditions.push("c.dismissed_at IS NULL");
    else if (filters.state === "skipped") conditions.push("c.dismissed_at IS NOT NULL");
    if ([1, 3, 7, 30].includes(Number(filters.days))) {
      conditions.push("COALESCE(c.published_at, c.captured_at) >= ?");
      parameters.push(new Date(Date.now() - Number(filters.days) * 86_400_000).toISOString());
    }
    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const orderBy = filters.sort === "newest"
      ? "COALESCE(c.published_at, c.captured_at) DESC"
      : filters.sort === "engagement"
        ? "(c.like_count + c.reply_count * 2) DESC, COALESCE(c.published_at, c.captured_at) DESC"
        : "c.lead_score DESC, COALESCE(c.published_at, c.captured_at) DESC";
    const total = Number(this.db.prepare(`
      SELECT COUNT(*) AS count FROM comments c
      JOIN notes n ON n.id = c.note_db_id
      ${where}
    `).get(...parameters).count);
    const items = this.db.prepare(this.commentSelect(
      `${where} ORDER BY ${orderBy} LIMIT ? OFFSET ?`
    )).all(...parameters, pageSize, (page - 1) * pageSize).map((row) => this.mapComment(row));
    return { items, page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) };
  }

  countCommentsForTask(taskId) {
    return Number(this.db.prepare("SELECT COUNT(*) AS count FROM comments WHERE task_id = ?").get(taskId).count);
  }

  dismissOpportunity(type, id, reason) {
    const table = type === "comment" ? "comments" : "notes";
    const result = this.db.prepare(`
      UPDATE ${table} SET dismissed_at = ?, dismiss_reason = ? WHERE id = ?
    `).run(now(), reason.trim(), id);
    if (!result.changes) return null;
    this.addAudit("opportunity_dismissed", type, id, `已跳过：${reason.trim()}`);
    return type === "comment" ? this.getComment(id) : this.getNote(id);
  }

  restoreOpportunity(type, id) {
    const table = type === "comment" ? "comments" : "notes";
    const result = this.db.prepare(`
      UPDATE ${table} SET dismissed_at = NULL, dismiss_reason = NULL WHERE id = ?
    `).run(id);
    if (!result.changes) return null;
    this.addAudit("opportunity_restored", type, id, "已恢复评论机会");
    return type === "comment" ? this.getComment(id) : this.getNote(id);
  }

  isOpportunitySuppressed(type, externalId) {
    return Boolean(this.db.prepare(`
      SELECT 1 FROM opportunity_suppressions WHERE type = ? AND external_id = ?
    `).get(type, externalId));
  }

  deleteOpportunities(type, ids) {
    const uniqueIds = [...new Set(ids)].slice(0, 100);
    const result = { requested: uniqueIds.length, deleted: 0, commentsDeleted: 0, draftsDeleted: 0, blocked: [] };
    const transaction = this.db.transaction(() => {
      for (const id of uniqueIds) {
        const item = type === "comment" ? this.getComment(id) : this.getNote(id);
        if (!item) continue;
        const draftScope = type === "comment" ? "comment_db_id = ?" : "note_db_id = ?";
        const protectedCount = Number(this.db.prepare(`
          SELECT COUNT(*) AS count FROM drafts
          WHERE ${draftScope} AND status IN ('publishing', 'published')
        `).get(id).count);
        if (protectedCount) {
          result.blocked.push({ id, reason: "存在发布中或已发布记录" });
          continue;
        }
        const commentsDeleted = type === "note"
          ? Number(this.db.prepare("SELECT COUNT(*) AS count FROM comments WHERE note_db_id = ?").get(id).count)
          : 1;
        const draftsDeleted = Number(this.db.prepare(`SELECT COUNT(*) AS count FROM drafts WHERE ${draftScope}`).get(id).count);
        this.db.prepare(`
          INSERT INTO opportunity_suppressions (type, external_id, deleted_at)
          VALUES (?, ?, ?)
          ON CONFLICT(type, external_id) DO UPDATE SET deleted_at = excluded.deleted_at
        `).run(type, type === "comment" ? item.commentId : item.noteId, now());
        this.db.prepare(`DELETE FROM ${type === "comment" ? "comments" : "notes"} WHERE id = ?`).run(id);
        result.deleted += 1;
        result.commentsDeleted += commentsDeleted;
        result.draftsDeleted += draftsDeleted;
      }
    });
    transaction();
    if (result.deleted) {
      this.addAudit(
        "opportunity_deleted",
        type,
        null,
        `已永久删除 ${result.deleted} 条${type === "comment" ? "评论" : "帖子"}线索`
      );
    }
    return result;
  }

  recordKeywordStats(taskId, keyword, result) {
    this.db.prepare(`
      INSERT INTO task_keyword_stats (
        task_id, keyword, runs, found_count, new_count, valuable_count, duplicate_count, last_run_at
      ) VALUES (?, ?, 1, ?, ?, ?, ?, ?)
      ON CONFLICT(task_id, keyword) DO UPDATE SET
        runs = task_keyword_stats.runs + 1,
        found_count = task_keyword_stats.found_count + excluded.found_count,
        new_count = task_keyword_stats.new_count + excluded.new_count,
        valuable_count = task_keyword_stats.valuable_count + excluded.valuable_count,
        duplicate_count = task_keyword_stats.duplicate_count + excluded.duplicate_count,
        last_run_at = excluded.last_run_at
    `).run(
      taskId,
      keyword,
      result.found || 0,
      result.newCount || 0,
      result.valuable || 0,
      result.duplicates || 0,
      now()
    );
  }

  listKeywordStats(taskId = null) {
    const rows = taskId
      ? this.db.prepare("SELECT * FROM task_keyword_stats WHERE task_id = ? ORDER BY valuable_count DESC, found_count DESC").all(taskId)
      : this.db.prepare(`
          SELECT s.*, t.name AS task_name FROM task_keyword_stats s
          JOIN tasks t ON t.id = s.task_id
          ORDER BY s.last_run_at DESC
        `).all();
    return rows.map((row) => ({
      taskId: row.task_id,
      taskName: row.task_name || null,
      keyword: row.keyword,
      runs: Number(row.runs),
      foundCount: Number(row.found_count),
      newCount: Number(row.new_count),
      valuableCount: Number(row.valuable_count),
      duplicateCount: Number(row.duplicate_count),
      valueRate: row.found_count ? Math.round((row.valuable_count / row.found_count) * 100) : 0,
      lastRunAt: row.last_run_at
    }));
  }

  listTaskOpportunityTitles(taskId, limit = 20) {
    return this.db.prepare(`
      SELECT n.title FROM task_notes tn
      JOIN notes n ON n.id = tn.note_db_id
      WHERE tn.task_id = ? AND n.dismissed_at IS NULL
      ORDER BY n.lead_score DESC, COALESCE(n.published_at, n.crawled_at) DESC
      LIMIT ?
    `).all(taskId, limit).map((row) => row.title);
  }

  deleteOwnComments({ userId = null, userName = null } = {}) {
    let result = { changes: 0 };
    if (userId) {
      result = this.db.prepare("DELETE FROM comments WHERE author_id = ?").run(userId);
    } else if (userName) {
      result = this.db.prepare("DELETE FROM comments WHERE author_name = ?").run(userName);
    }
    if (result.changes) {
      this.addAudit(
        "own_comments_removed",
        "comment",
        userId,
        `已过滤 ${result.changes} 条当前账号评论`
      );
    }
    return Number(result.changes || 0);
  }

  ensureDraft(noteDbId, content, commentDbId = null, options = {}) {
    const existing = commentDbId
      ? this.db.prepare("SELECT id FROM drafts WHERE comment_db_id = ?").get(commentDbId)
      : this.db.prepare("SELECT id FROM drafts WHERE note_db_id = ? AND comment_db_id IS NULL").get(noteDbId);
    if (existing) return this.getDraft(existing.id);

    const id = randomUUID();
    const timestamp = now();
    const accountId = options.accountId || this.getActiveAccount()?.id || "default";
    this.db.prepare(`
      INSERT INTO drafts (
        id, note_db_id, comment_db_id, account_id, template_id, content, variants_json,
        risk_level, risk_reasons_json, similarity_score, status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ready', ?, ?)
    `).run(
      id,
      noteDbId,
      commentDbId,
      accountId,
      options.templateId || null,
      content,
      JSON.stringify(options.variants || [content]),
      options.riskLevel || "low",
      JSON.stringify(options.riskReasons || []),
      options.similarityScore || 0,
      timestamp,
      timestamp
    );
    this.incrementTemplateUse(options.templateId);
    this.addAudit(
      "draft_created",
      "draft",
      id,
      commentDbId ? "已生成用户回复草稿" : "已生成帖子评论草稿"
    );
    return this.getDraft(id);
  }

  getDraft(id) {
    const row = this.db.prepare(this.draftSelect("WHERE d.id = ?")).get(id);
    return row ? this.mapDraft(row) : null;
  }

  listDrafts(limit = 200) {
    return this.db.prepare(this.draftSelect("ORDER BY d.created_at DESC LIMIT ?"))
      .all(limit)
      .map((row) => this.mapDraft(row));
  }

  updateDraft(id, changes) {
    const draft = this.getDraft(id);
    if (!draft) return null;

    const content = changes.content?.trim() || draft.content;
    const status = changes.status || draft.status;
    const timestamp = now();
    const publishedAt = status === "published" ? draft.publishedAt || timestamp : draft.publishedAt;
    const lastAttemptAt = changes.attempted ? timestamp : draft.lastAttemptAt;
    const retryCount = changes.incrementRetry ? draft.retryCount + 1 : draft.retryCount;

    this.db.prepare(`
      UPDATE drafts
      SET content = ?, variants_json = ?, risk_level = ?, risk_reasons_json = ?, similarity_score = ?,
          status = ?, error = ?, failure_stage = ?, retry_count = ?, last_attempt_at = ?,
          verification_status = ?, verification_message = ?, platform_comment_id = ?, verified_at = ?,
          updated_at = ?, published_at = ?
      WHERE id = ?
    `).run(
      content,
      JSON.stringify(changes.variants || draft.variants),
      changes.riskLevel || draft.riskLevel,
      JSON.stringify(changes.riskReasons || draft.riskReasons),
      changes.similarityScore ?? draft.similarityScore,
      status,
      changes.error === undefined ? draft.error : changes.error,
      changes.failureStage === undefined ? draft.failureStage : changes.failureStage,
      retryCount,
      lastAttemptAt,
      changes.verificationStatus || draft.verificationStatus,
      changes.verificationMessage === undefined ? draft.verificationMessage : changes.verificationMessage,
      changes.platformCommentId || draft.platformCommentId,
      changes.verifiedAt === undefined ? draft.verifiedAt : changes.verifiedAt,
      timestamp,
      publishedAt,
      id
    );

    const statusMessages = {
      ready: "评论已进入待发布队列",
      publishing: "评论正在发布",
      published: "评论已标记为发布",
      failed: "评论处理失败",
      skipped: "评论已跳过"
    };
    this.addAudit(`draft_${status}`, "draft", id, statusMessages[status] || "评论草稿已更新");
    return this.getDraft(id);
  }

  regenerateDraft(id, draftPackage) {
    const draft = this.getDraft(id);
    if (!draft) return null;
    const content = draftPackage.content.trim();
    this.db.prepare(`
      UPDATE drafts
      SET account_id = ?, template_id = ?, content = ?, variants_json = ?,
          risk_level = ?, risk_reasons_json = ?, similarity_score = ?, status = 'ready',
          error = NULL, failure_stage = NULL, updated_at = ?
      WHERE id = ?
    `).run(
      draftPackage.accountId || draft.accountId,
      draftPackage.templateId || null,
      content,
      JSON.stringify(draftPackage.variants || [content]),
      draftPackage.riskLevel || "low",
      JSON.stringify(draftPackage.riskReasons || []),
      draftPackage.similarityScore || 0,
      now(),
      id
    );
    this.incrementTemplateUse(draftPackage.templateId);
    this.addAudit("draft_regenerated", "draft", id, "已按当前任务配置重新生成待发布文案");
    return this.getDraft(id);
  }

  deleteDrafts(ids) {
    const uniqueIds = [...new Set(ids)].slice(0, 100);
    const result = { requested: uniqueIds.length, deleted: 0, blocked: [] };
    const transaction = this.db.transaction(() => {
      for (const id of uniqueIds) {
        const draft = this.getDraft(id);
        if (!draft) continue;
        if (["publishing", "published"].includes(draft.status)) {
          result.blocked.push({ id, reason: "发布中或已发布记录不能删除" });
          continue;
        }
        this.db.prepare("DELETE FROM drafts WHERE id = ?").run(id);
        result.deleted += 1;
      }
    });
    transaction();
    if (result.deleted) this.addAudit("draft_deleted", "draft", null, `已删除 ${result.deleted} 条待发布文案`);
    return result;
  }

  previewPublishBatch(ids) {
    const uniqueIds = [...new Set(ids)].slice(0, 100);
    const settings = this.getOperationSettings();
    const activeAccount = this.getActiveAccount();
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);
    const publishedToday = activeAccount ? Number(this.db.prepare(`
      SELECT COUNT(*) AS count FROM drafts
      WHERE account_id = ? AND status = 'published' AND published_at >= ?
    `).get(activeAccount.id, startOfDay.toISOString()).count) : 0;
    const remainingDaily = Math.max(0, settings.dailyPublishLimit - publishedToday);
    const eligible = [];
    const excluded = [];
    const selectedPerNote = new Map();
    for (const id of uniqueIds) {
      const draft = this.getDraft(id);
      if (!draft) {
        excluded.push({ id, reason: "文案不存在" });
        continue;
      }
      if (draft.status !== "ready") {
        excluded.push({ id, reason: "仅待发布文案可以加入自动发布" });
        continue;
      }
      if (!activeAccount || draft.accountId !== activeAccount.id) {
        excluded.push({ id, reason: "文案不属于当前账号" });
        continue;
      }
      if (eligible.length >= remainingDaily) {
        excluded.push({ id, reason: "超过当前账号今日剩余额度" });
        continue;
      }
      const publishedForNote = Number(this.db.prepare(`
        SELECT COUNT(*) AS count FROM drafts
        WHERE account_id = ? AND note_db_id = ? AND status = 'published'
      `).get(draft.accountId, draft.noteDbId).count);
      const selectedCount = selectedPerNote.get(draft.noteDbId) || 0;
      if (publishedForNote + selectedCount >= settings.maxPerNote) {
        excluded.push({ id, reason: "超过同帖发布上限" });
        continue;
      }
      selectedPerNote.set(draft.noteDbId, selectedCount + 1);
      eligible.push(draft);
    }
    return {
      requested: uniqueIds.length,
      eligibleIds: eligible.map((draft) => draft.id),
      eligibleCount: eligible.length,
      excluded,
      excludedCount: excluded.length,
      riskCount: eligible.filter((draft) => draft.riskReasons.length > 0).length,
      dailyLimit: settings.dailyPublishLimit,
      publishedToday,
      remainingDaily,
      minIntervalMinutes: settings.minIntervalMinutes,
      estimatedMinutes: eligible.length > 1 ? (eligible.length - 1) * settings.minIntervalMinutes : 0
    };
  }

  createPublishBatch(ids) {
    if (this.getActivePublishBatch()) throw new Error("已有自动发布任务正在执行或等待处理");
    const preview = this.previewPublishBatch(ids);
    if (!preview.eligibleCount) throw new Error("没有符合自动发布条件的文案");
    const id = randomUUID();
    const accountId = this.getActiveAccount().id;
    const timestamp = now();
    const transaction = this.db.transaction(() => {
      this.db.prepare(`
        INSERT INTO publish_batches (
          id, account_id, status, total, risk_count, created_at, updated_at
        ) VALUES (?, ?, 'queued', ?, ?, ?, ?)
      `).run(id, accountId, preview.eligibleCount, preview.riskCount, timestamp, timestamp);
      const insertItem = this.db.prepare(`
        INSERT INTO publish_batch_items (id, batch_id, draft_id, position, status)
        VALUES (?, ?, ?, ?, 'waiting')
      `);
      preview.eligibleIds.forEach((draftId, index) => insertItem.run(randomUUID(), id, draftId, index));
    });
    transaction();
    this.addAudit("publish_batch_created", "publish_batch", id, `已创建 ${preview.eligibleCount} 条自动发布任务`);
    return { batch: this.getPublishBatch(id), preview };
  }

  getPublishBatch(id) {
    const row = this.db.prepare(`
      SELECT b.*, a.name AS account_name FROM publish_batches b
      JOIN accounts a ON a.id = b.account_id WHERE b.id = ?
    `).get(id);
    if (!row) return null;
    return this.mapPublishBatch(row);
  }

  listPublishBatches(limit = 20) {
    return this.db.prepare(`
      SELECT b.*, a.name AS account_name FROM publish_batches b
      JOIN accounts a ON a.id = b.account_id
      ORDER BY b.created_at DESC LIMIT ?
    `).all(limit).map((row) => this.mapPublishBatch(row));
  }

  getActivePublishBatch() {
    const row = this.db.prepare(`
      SELECT b.*, a.name AS account_name FROM publish_batches b
      JOIN accounts a ON a.id = b.account_id
      WHERE b.status IN ('queued', 'running', 'waiting', 'paused')
      ORDER BY b.created_at DESC LIMIT 1
    `).get();
    return row ? this.mapPublishBatch(row) : null;
  }

  getNextPublishBatchItem(batchId) {
    return this.db.prepare(`
      SELECT i.*, d.status AS draft_status FROM publish_batch_items i
      JOIN drafts d ON d.id = i.draft_id
      WHERE i.batch_id = ? AND i.status = 'waiting'
      ORDER BY i.position ASC LIMIT 1
    `).get(batchId) || null;
  }

  updatePublishBatch(id, changes = {}) {
    const batch = this.getPublishBatch(id);
    if (!batch) return null;
    const next = { ...batch, ...changes };
    this.db.prepare(`
      UPDATE publish_batches SET status = ?, succeeded = ?, failed = ?, skipped = ?,
        current_draft_id = ?, error = ?, stop_requested = ?, updated_at = ?,
        started_at = ?, finished_at = ? WHERE id = ?
    `).run(
      next.status,
      Number(next.succeeded || 0),
      Number(next.failed || 0),
      Number(next.skipped || 0),
      next.currentDraftId || null,
      next.error || null,
      next.stopRequested ? 1 : 0,
      now(),
      next.startedAt || null,
      next.finishedAt || null,
      id
    );
    return this.getPublishBatch(id);
  }

  updatePublishBatchItem(id, changes = {}) {
    const current = this.db.prepare("SELECT * FROM publish_batch_items WHERE id = ?").get(id);
    if (!current) return null;
    this.db.prepare(`
      UPDATE publish_batch_items SET status = ?, error = ?, started_at = ?, finished_at = ?
      WHERE id = ?
    `).run(
      changes.status || current.status,
      changes.error === undefined ? current.error : changes.error,
      changes.startedAt === undefined ? current.started_at : changes.startedAt,
      changes.finishedAt === undefined ? current.finished_at : changes.finishedAt,
      id
    );
    return this.db.prepare("SELECT * FROM publish_batch_items WHERE id = ?").get(id);
  }

  skipWaitingPublishBatchItems(batchId, reason) {
    const result = this.db.prepare(`
      UPDATE publish_batch_items SET status = 'skipped', error = ?, finished_at = ?
      WHERE batch_id = ? AND status = 'waiting'
    `).run(reason, now(), batchId);
    return Number(result.changes || 0);
  }

  recentPublishedContents(accountId, limit = 30) {
    return this.db.prepare(`
      SELECT content FROM drafts
      WHERE account_id = ? AND status = 'published'
      ORDER BY published_at DESC LIMIT ?
    `).all(accountId, limit).map((row) => row.content);
  }

  getPublishGuard(draftId, referenceDate = new Date()) {
    const draft = this.getDraft(draftId);
    if (!draft) return { allowed: false, reason: "评论草稿不存在" };
    const settings = this.getOperationSettings();
    const startOfDay = new Date(referenceDate);
    startOfDay.setHours(0, 0, 0, 0);
    const publishedToday = Number(this.db.prepare(`
      SELECT COUNT(*) AS count FROM drafts
      WHERE account_id = ? AND status = 'published' AND published_at >= ?
    `).get(draft.accountId, startOfDay.toISOString()).count);
    if (publishedToday >= settings.dailyPublishLimit) {
      return { allowed: false, reason: `今日已达到 ${settings.dailyPublishLimit} 条发布上限` };
    }

    const lastPublished = this.db.prepare(`
      SELECT published_at FROM drafts
      WHERE account_id = ? AND status = 'published' AND published_at IS NOT NULL
      ORDER BY published_at DESC LIMIT 1
    `).get(draft.accountId);
    if (lastPublished?.published_at && settings.minIntervalMinutes > 0) {
      const retryAt = new Date(new Date(lastPublished.published_at).getTime() + settings.minIntervalMinutes * 60_000);
      if (retryAt > referenceDate) {
        return { allowed: false, reason: `距离上一条发布不足 ${settings.minIntervalMinutes} 分钟`, retryAt: retryAt.toISOString() };
      }
    }

    const notePublished = Number(this.db.prepare(`
      SELECT COUNT(*) AS count FROM drafts
      WHERE account_id = ? AND note_db_id = ? AND status = 'published'
    `).get(draft.accountId, draft.noteDbId).count);
    if (notePublished >= settings.maxPerNote) {
      return { allowed: false, reason: `同一帖子最多发布 ${settings.maxPerNote} 条评论或回复` };
    }

    const recentStatuses = this.db.prepare(`
      SELECT status FROM drafts WHERE account_id = ? AND last_attempt_at IS NOT NULL
      ORDER BY last_attempt_at DESC LIMIT ?
    `).all(draft.accountId, settings.pauseAfterFailures);
    if (recentStatuses.length >= settings.pauseAfterFailures && recentStatuses.every((item) => item.status === "failed")) {
      return { allowed: false, reason: `连续失败 ${settings.pauseAfterFailures} 次，已暂停发布，请先检查账号和页面` };
    }
    return { allowed: true, publishedToday, dailyLimit: settings.dailyPublishLimit };
  }

  addPublicationCheck(draftId, status, message = null) {
    const checkedAt = now();
    this.db.prepare(`
      INSERT INTO publication_checks (id, draft_id, status, message, checked_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(randomUUID(), draftId, status, message, checkedAt);
    this.updateDraft(draftId, {
      verificationStatus: status,
      verificationMessage: message,
      verifiedAt: checkedAt
    });
    return this.getDraft(draftId);
  }

  addAudit(action, entityType, entityId, message) {
    this.db.prepare(`
      INSERT INTO audit_logs (id, action, entity_type, entity_id, message, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(randomUUID(), action, entityType, entityId, message, now());
  }

  listAuditLogs(limit = 30) {
    return this.db.prepare("SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT ?")
      .all(limit)
      .map((row) => ({
        id: row.id,
        action: row.action,
        entityType: row.entity_type,
        entityId: row.entity_id,
        message: row.message,
        createdAt: row.created_at
      }));
  }

  createTaskRun(taskId, triggerType) {
    const id = randomUUID();
    this.db.prepare(`
      INSERT INTO task_runs (id, task_id, trigger_type, status, started_at)
      VALUES (?, ?, ?, 'running', ?)
    `).run(id, taskId, triggerType, now());
    return this.getTaskRun(id);
  }

  completeTaskRun(id, result) {
    this.db.prepare(`
      UPDATE task_runs
      SET status = ?, notes_read = ?, new_notes = ?, ai_analyzed = ?,
          high_intent_notes = ?, drafts_created = ?, comments_read = ?, new_comments = ?,
          high_intent_comments = ?, reply_drafts_created = ?, error = ?, finished_at = ?
      WHERE id = ?
    `).run(
      result.status,
      result.notesRead || 0,
      result.newNotes || 0,
      result.aiAnalyzed || 0,
      result.highIntentNotes || 0,
      result.draftsCreated || 0,
      result.commentsRead || 0,
      result.newComments || 0,
      result.highIntentComments || 0,
      result.replyDraftsCreated || 0,
      result.error || null,
      now(),
      id
    );
    return this.getTaskRun(id);
  }

  getTaskRun(id) {
    const row = this.db.prepare(this.taskRunSelect("WHERE r.id = ?")).get(id);
    return row ? this.mapTaskRun(row) : null;
  }

  listTaskRuns(limit = 100, taskId = null) {
    const filter = taskId ? "WHERE r.task_id = ? " : "";
    const parameters = taskId ? [taskId, limit] : [limit];
    return this.db.prepare(this.taskRunSelect(`${filter}ORDER BY r.started_at DESC LIMIT ?`))
      .all(...parameters)
      .map((row) => this.mapTaskRun(row));
  }

  listDueTasks(timestamp = now()) {
    return this.db.prepare(`
      SELECT t.*, COUNT(tn.note_db_id) AS note_count,
             (SELECT COUNT(*) FROM comments c WHERE c.task_id = t.id) AS comment_count
      FROM tasks t LEFT JOIN task_notes tn ON tn.task_id = t.id
      WHERE t.lifecycle_status = 'active' AND t.schedule_enabled = 1
        AND t.next_run_at IS NOT NULL AND t.next_run_at <= ?
      GROUP BY t.id ORDER BY t.next_run_at ASC
    `).all(timestamp).map((row) => this.mapTask(row));
  }

  advanceTaskSchedule(id) {
    const task = this.getTask(id);
    if (!task?.scheduleEnabled || !task.scheduleIntervalMinutes) return task;
    const nextRunAt = new Date(Date.now() + task.scheduleIntervalMinutes * 60_000).toISOString();
    this.db.prepare("UPDATE tasks SET next_run_at = ?, updated_at = ? WHERE id = ?")
      .run(nextRunAt, now(), id);
    return this.getTask(id);
  }

  listAiProviders() {
    return this.db.prepare(`
      SELECT * FROM ai_providers ORDER BY is_active DESC, created_at ASC
    `).all().map((row) => this.mapAiProvider(row));
  }

  getAiProvider(id) {
    const row = this.db.prepare("SELECT * FROM ai_providers WHERE id = ?").get(id);
    return row ? this.mapAiProvider(row) : null;
  }

  getActiveAiProvider() {
    const row = this.db.prepare(`
      SELECT * FROM ai_providers ORDER BY is_active DESC, created_at ASC LIMIT 1
    `).get();
    return row ? this.mapAiProvider(row) : null;
  }

  createAiProvider(input) {
    const id = randomUUID();
    const timestamp = now();
    const shouldActivate = input.active || !this.getActiveAiProvider();
    const transaction = this.db.transaction(() => {
      if (shouldActivate) this.db.prepare("UPDATE ai_providers SET is_active = 0").run();
      this.db.prepare(`
        INSERT INTO ai_providers (
          id, name, provider, api_type, auth_mode, base_url, model, enabled,
          is_active, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        id,
        input.name.trim(),
        input.provider,
        input.apiType,
        input.authMode,
        input.baseUrl.trim(),
        input.model.trim(),
        input.enabled ? 1 : 0,
        shouldActivate ? 1 : 0,
        timestamp,
        timestamp
      );
    });
    transaction();
    this.addAudit("ai_provider_created", "ai_provider", id, `已添加 AI 配置「${input.name.trim()}」`);
    return this.getAiProvider(id);
  }

  updateAiProvider(id, input) {
    const current = this.getAiProvider(id);
    if (!current) return null;
    const next = { ...current, ...input };
    const transaction = this.db.transaction(() => {
      if (input.active) this.db.prepare("UPDATE ai_providers SET is_active = 0 WHERE id <> ?").run(id);
      this.db.prepare(`
        UPDATE ai_providers
        SET name = ?, provider = ?, api_type = ?, auth_mode = ?, base_url = ?, model = ?,
            enabled = ?, is_active = ?, connection_status = ?, connection_message = ?, updated_at = ?
        WHERE id = ?
      `).run(
        next.name.trim(),
        next.provider,
        next.apiType,
        next.authMode,
        next.baseUrl.trim(),
        next.model.trim(),
        next.enabled ? 1 : 0,
        input.active ? 1 : current.active ? 1 : 0,
        input.resetConnection ? "idle" : current.connectionStatus,
        input.resetConnection ? null : current.connectionMessage,
        now(),
        id
      );
    });
    transaction();
    this.addAudit("ai_provider_updated", "ai_provider", id, `已更新 AI 配置「${next.name.trim()}」`);
    return this.getAiProvider(id);
  }

  activateAiProvider(id) {
    if (!this.getAiProvider(id)) return null;
    const transaction = this.db.transaction(() => {
      this.db.prepare("UPDATE ai_providers SET is_active = 0").run();
      this.db.prepare("UPDATE ai_providers SET is_active = 1, updated_at = ? WHERE id = ?").run(now(), id);
    });
    transaction();
    this.addAudit("ai_provider_activated", "ai_provider", id, "已切换当前 AI 配置");
    return this.getAiProvider(id);
  }

  updateAiProviderState(id, input = {}) {
    const current = this.getAiProvider(id);
    if (!current) return null;
    const models = input.models || current.models;
    this.db.prepare(`
      UPDATE ai_providers
      SET connection_status = ?, connection_message = ?, models_json = ?,
          models_loaded_at = ?, last_tested_at = ?, updated_at = ?
      WHERE id = ?
    `).run(
      input.connectionStatus || current.connectionStatus,
      input.connectionMessage === undefined ? current.connectionMessage : input.connectionMessage,
      JSON.stringify(models),
      input.models ? now() : current.modelsLoadedAt,
      input.tested ? now() : current.lastTestedAt,
      now(),
      id
    );
    return this.getAiProvider(id);
  }

  deleteAiProvider(id) {
    const current = this.getAiProvider(id);
    if (!current) return null;
    const providerCount = Number(this.db.prepare("SELECT COUNT(*) AS count FROM ai_providers").get().count);
    if (providerCount <= 1) {
      const error = new Error("至少保留一个 AI 配置，可关闭后继续保留");
      error.statusCode = 409;
      throw error;
    }
    const transaction = this.db.transaction(() => {
      this.db.prepare("DELETE FROM ai_providers WHERE id = ?").run(id);
      if (current.active) {
        const replacement = this.db.prepare("SELECT id FROM ai_providers ORDER BY created_at ASC LIMIT 1").get();
        if (replacement) this.db.prepare("UPDATE ai_providers SET is_active = 1, updated_at = ? WHERE id = ?").run(now(), replacement.id);
      }
    });
    transaction();
    this.addAudit("ai_provider_deleted", "ai_provider", id, `已删除 AI 配置「${current.name}」`);
    return current;
  }

  recordAiUsage(kind, payload = {}) {
    this.db.prepare(`
      INSERT INTO ai_usage (id, kind, model, prompt_tokens, completion_tokens, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      randomUUID(),
      kind,
      payload.model || "unknown",
      Number(payload.promptTokens || 0),
      Number(payload.completionTokens || 0),
      now()
    );
  }

  cleanBusinessData() {
    const settings = this.getOperationSettings();
    const logCutoff = new Date(Date.now() - settings.retentionDays * 86_400_000).toISOString();
    const staleCutoff = new Date(Date.now() - settings.staleOpportunityDays * 86_400_000).toISOString();
    const result = {};
    const transaction = this.db.transaction(() => {
      result.auditLogs = this.db.prepare("DELETE FROM audit_logs WHERE created_at < ?").run(logCutoff).changes;
      result.runs = this.db.prepare("DELETE FROM task_runs WHERE finished_at IS NOT NULL AND finished_at < ?").run(logCutoff).changes;
      result.checks = this.db.prepare("DELETE FROM publication_checks WHERE checked_at < ?").run(logCutoff).changes;
      result.aiUsage = this.db.prepare("DELETE FROM ai_usage WHERE created_at < ?").run(logCutoff).changes;
      result.comments = this.db.prepare(`
        DELETE FROM comments
        WHERE dismissed_at IS NOT NULL AND dismissed_at < ?
          AND id NOT IN (SELECT comment_db_id FROM drafts WHERE comment_db_id IS NOT NULL)
      `).run(staleCutoff).changes;
      result.notes = this.db.prepare(`
        DELETE FROM notes
        WHERE dismissed_at IS NOT NULL AND dismissed_at < ?
          AND id NOT IN (SELECT note_db_id FROM drafts)
      `).run(staleCutoff).changes;
    });
    transaction();
    this.addAudit("business_data_cleaned", "settings", "data", "已清理过期业务数据");
    return result;
  }

  getStats() {
    const count = (sql) => Number(this.db.prepare(sql).get().count);
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);
    const today = startOfDay.toISOString();
    const publication = this.db.prepare(`
      SELECT
        COUNT(*) AS published_count,
        SUM(CASE WHEN verification_status = 'visible' THEN 1 ELSE 0 END) AS visible_count,
        AVG(CASE WHEN published_at IS NOT NULL THEN (julianday(published_at) - julianday(created_at)) * 1440 END) AS avg_minutes
      FROM drafts WHERE status = 'published'
    `).get();
    const aiTokens = this.db.prepare(`
      SELECT COALESCE(SUM(prompt_tokens + completion_tokens), 0) AS tokens FROM ai_usage
    `).get();
    return {
      taskCount: count("SELECT COUNT(*) AS count FROM tasks WHERE lifecycle_status <> 'archived'"),
      pausedTaskCount: count("SELECT COUNT(*) AS count FROM tasks WHERE lifecycle_status = 'paused'"),
      noteCount: count("SELECT COUNT(*) AS count FROM notes"),
      highIntentNoteCount: count("SELECT COUNT(*) AS count FROM notes WHERE lead_score >= 60"),
      commentCount: count("SELECT COUNT(*) AS count FROM comments"),
      highIntentCommentCount: count("SELECT COUNT(*) AS count FROM comments WHERE lead_score >= 60"),
      pendingDraftCount: count("SELECT COUNT(*) AS count FROM drafts WHERE status IN ('ready', 'publishing', 'failed')"),
      publishedCount: count("SELECT COUNT(*) AS count FROM drafts WHERE status = 'published'"),
      todayOpportunityCount: Number(this.db.prepare(`
        SELECT
          (SELECT COUNT(*) FROM notes WHERE dismissed_at IS NULL AND crawled_at >= ?) +
          (SELECT COUNT(*) FROM comments WHERE dismissed_at IS NULL AND first_seen_at >= ?) AS count
      `).get(today, today).count),
      todayPublishedCount: Number(this.db.prepare(`
        SELECT COUNT(*) AS count FROM drafts WHERE status = 'published' AND published_at >= ?
      `).get(today).count),
      skippedCount: count("SELECT (SELECT COUNT(*) FROM notes WHERE dismissed_at IS NOT NULL) + (SELECT COUNT(*) FROM comments WHERE dismissed_at IS NOT NULL) AS count"),
      riskDraftCount: count("SELECT COUNT(*) AS count FROM drafts WHERE risk_level = 'high' AND status NOT IN ('published', 'skipped')"),
      visiblePublishedCount: Number(publication.visible_count || 0),
      publicationVisibleRate: publication.published_count
        ? Math.round((Number(publication.visible_count || 0) / Number(publication.published_count)) * 100)
        : 0,
      averageProcessingMinutes: publication.avg_minutes ? Math.round(Number(publication.avg_minutes)) : 0,
      aiTokens: Number(aiTokens.tokens || 0)
    };
  }

  noteSelect(where = "", tail = "") {
    return `
      SELECT n.*, GROUP_CONCAT(DISTINCT t.id) AS task_ids,
             GROUP_CONCAT(DISTINCT t.name) AS task_name,
             d.status AS draft_status
      FROM notes n
      JOIN task_notes tn ON tn.note_db_id = n.id
      JOIN tasks t ON t.id = tn.task_id
      LEFT JOIN drafts d ON d.note_db_id = n.id AND d.comment_db_id IS NULL
      ${where}
      GROUP BY n.id
      ${tail}
    `;
  }

  commentSelect(suffix) {
    return `
      SELECT c.*, n.note_id, n.title AS note_title, n.source_url AS note_url,
             t.name AS task_name, d.status AS draft_status
      FROM comments c
      JOIN notes n ON n.id = c.note_db_id
      JOIN tasks t ON t.id = c.task_id
      LEFT JOIN drafts d ON d.comment_db_id = c.id
      ${suffix}
    `;
  }

  draftSelect(suffix) {
    return `
      SELECT d.*, n.note_id, n.title AS note_title, n.author_name AS note_author_name,
             n.source_url AS note_url, c.comment_id AS target_comment_id,
             c.parent_comment_id, c.author_name AS target_author_name,
             c.content AS target_content, c.is_reply AS target_is_reply,
             a.name AS account_name, ct.name AS template_name
      FROM drafts d
      JOIN notes n ON n.id = d.note_db_id
      LEFT JOIN comments c ON c.id = d.comment_db_id
      JOIN accounts a ON a.id = d.account_id
      LEFT JOIN copy_templates ct ON ct.id = d.template_id
      ${suffix}
    `;
  }

  taskRunSelect(suffix) {
    return `
      SELECT r.*, t.name AS task_name
      FROM task_runs r JOIN tasks t ON t.id = r.task_id
      ${suffix}
    `;
  }

  mapTask(row) {
    return {
      id: row.id,
      accountId: row.account_id || "default",
      name: row.name,
      source: row.source,
      query: row.query,
      urls: JSON.parse(row.urls_json || "[]"),
      maxNotes: Number(row.max_notes),
      generateDrafts: Boolean(row.generate_drafts),
      draftFilter: row.draft_filter || "all",
      commentTemplate: row.comment_template || null,
      lifecycleStatus: row.lifecycle_status || "active",
      aiMode: row.ai_mode || "inherit",
      leadThreshold: Number(row.lead_threshold ?? 60),
      excludeKeywords: JSON.parse(row.exclude_keywords_json || "[]"),
      aiPrompt: row.ai_prompt || null,
      captureComments: Boolean(row.capture_comments),
      commentNoteLimit: Number(row.comment_note_limit || 3),
      maxCommentsPerNote: Number(row.max_comments_per_note || 20),
      commentConcurrency: Number(row.comment_concurrency || 1),
      generateReplyDrafts: Boolean(row.generate_reply_drafts),
      replyTemplate: row.reply_template || null,
      noteTemplateId: row.note_template_id || null,
      replyTemplateId: row.reply_template_id || null,
      incrementalOnly: row.incremental_only !== 0,
      archivedAt: row.archived_at || null,
      scheduleEnabled: Boolean(row.schedule_enabled),
      scheduleIntervalMinutes: row.schedule_interval_minutes ? Number(row.schedule_interval_minutes) : null,
      nextRunAt: row.next_run_at || null,
      status: row.status,
      noteCount: Number(row.note_count || 0),
      commentCount: Number(row.comment_count || 0),
      error: row.error,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      lastRunAt: row.last_run_at
    };
  }

  mapNote(row) {
    return {
      id: row.id,
      noteId: row.note_id,
      taskId: row.task_id,
      taskIds: (row.task_ids || row.task_id || "").split(",").filter(Boolean),
      taskName: row.task_name,
      title: row.title,
      authorName: row.author_name,
      authorUrl: row.author_url,
      sourceUrl: row.source_url,
      canonicalUrl: row.canonical_url,
      coverUrl: row.cover_url,
      metricsText: row.metrics_text,
      leadScore: Number(row.lead_score || 0),
      leadReason: row.lead_reason || null,
      leadCategory: row.lead_category || null,
      analysisSource: row.analysis_source || "rules",
      analysisModel: row.analysis_model || null,
      analyzedAt: row.analyzed_at || null,
      publishedAtText: row.published_at_text || null,
      publishedAt: row.published_at || null,
      matchedKeywords: JSON.parse(row.matched_keywords_json || "[]"),
      valueFactors: JSON.parse(row.value_factors_json || "[]"),
      dismissedAt: row.dismissed_at || null,
      dismissReason: row.dismiss_reason || null,
      crawledAt: row.crawled_at,
      draftStatus: row.draft_status || null
    };
  }

  mapComment(row) {
    return {
      id: row.id,
      taskId: row.task_id,
      taskName: row.task_name,
      noteDbId: row.note_db_id,
      noteId: row.note_id,
      noteTitle: row.note_title,
      noteUrl: row.note_url,
      commentId: row.comment_id,
      parentCommentId: row.parent_comment_id || null,
      authorId: row.author_id || null,
      authorName: row.author_name,
      authorUrl: row.author_url || null,
      content: row.content,
      publishedAtText: row.published_at_text || null,
      publishedAt: row.published_at || null,
      location: row.location || null,
      likeCount: Number(row.like_count || 0),
      replyCount: Number(row.reply_count || 0),
      isReply: Boolean(row.is_reply),
      leadScore: Number(row.lead_score || 0),
      leadReason: row.lead_reason || null,
      leadCategory: row.lead_category || null,
      analysisSource: row.analysis_source || "rules",
      analysisModel: row.analysis_model || null,
      analyzedAt: row.analyzed_at || null,
      valueFactors: JSON.parse(row.value_factors_json || "[]"),
      dismissedAt: row.dismissed_at || null,
      dismissReason: row.dismiss_reason || null,
      firstSeenAt: row.first_seen_at,
      capturedAt: row.captured_at,
      draftStatus: row.draft_status || null
    };
  }

  mapDraft(row) {
    return {
      id: row.id,
      accountId: row.account_id,
      accountName: row.account_name,
      templateId: row.template_id || null,
      templateName: row.template_name || null,
      noteDbId: row.note_db_id,
      noteId: row.note_id,
      noteTitle: row.note_title,
      authorName: row.target_author_name || row.note_author_name,
      noteAuthorName: row.note_author_name,
      noteUrl: row.note_url,
      targetType: row.comment_db_id ? "comment" : "note",
      commentDbId: row.comment_db_id || null,
      targetCommentId: row.target_comment_id || null,
      parentCommentId: row.parent_comment_id || null,
      targetContent: row.target_content || null,
      targetIsReply: Boolean(row.target_is_reply),
      content: row.content,
      variants: JSON.parse(row.variants_json || "[]"),
      riskLevel: row.risk_level || "low",
      riskReasons: JSON.parse(row.risk_reasons_json || "[]"),
      similarityScore: Number(row.similarity_score || 0),
      status: row.status,
      error: row.error,
      failureStage: row.failure_stage || null,
      retryCount: Number(row.retry_count || 0),
      lastAttemptAt: row.last_attempt_at || null,
      verificationStatus: row.verification_status || "not_checked",
      verificationMessage: row.verification_message || null,
      platformCommentId: row.platform_comment_id || null,
      verifiedAt: row.verified_at || null,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      publishedAt: row.published_at
    };
  }

  mapPublishBatch(row) {
    const total = Number(row.total || 0);
    const succeeded = Number(row.succeeded || 0);
    const failed = Number(row.failed || 0);
    const skipped = Number(row.skipped || 0);
    return {
      id: row.id,
      accountId: row.account_id,
      accountName: row.account_name,
      status: row.status,
      total,
      succeeded,
      failed,
      skipped,
      completed: succeeded + failed + skipped,
      riskCount: Number(row.risk_count || 0),
      currentDraftId: row.current_draft_id || null,
      error: row.error || null,
      stopRequested: Boolean(row.stop_requested),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      startedAt: row.started_at || null,
      finishedAt: row.finished_at || null
    };
  }

  mapAiProvider(row) {
    return {
      id: row.id,
      name: row.name,
      provider: row.provider,
      apiType: row.api_type,
      authMode: row.auth_mode,
      baseUrl: row.base_url,
      model: row.model || "",
      enabled: Boolean(row.enabled),
      active: Boolean(row.is_active),
      connectionStatus: row.connection_status || "idle",
      connectionMessage: row.connection_message || null,
      models: JSON.parse(row.models_json || "[]"),
      modelsLoadedAt: row.models_loaded_at || null,
      lastTestedAt: row.last_tested_at || null,
      createdAt: row.created_at,
      updatedAt: row.updated_at
    };
  }

  mapTaskRun(row) {
    return {
      id: row.id,
      taskId: row.task_id,
      taskName: row.task_name,
      triggerType: row.trigger_type,
      status: row.status,
      notesRead: Number(row.notes_read || 0),
      newNotes: Number(row.new_notes || 0),
      aiAnalyzed: Number(row.ai_analyzed || 0),
      highIntentNotes: Number(row.high_intent_notes || 0),
      draftsCreated: Number(row.drafts_created || 0),
      commentsRead: Number(row.comments_read || 0),
      newComments: Number(row.new_comments || 0),
      highIntentComments: Number(row.high_intent_comments || 0),
      replyDraftsCreated: Number(row.reply_drafts_created || 0),
      error: row.error,
      startedAt: row.started_at,
      finishedAt: row.finished_at
    };
  }
}
