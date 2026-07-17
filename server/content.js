const MAX_COMMENT_LENGTH = 500;

function clamp(value, min = 0, max = 100) {
  return Math.min(max, Math.max(min, value));
}

function compact(value, limit = MAX_COMMENT_LENGTH) {
  return String(value || "").replace(/\s+/g, " ").trim().slice(0, limit);
}

function appendReason(reasons, reason) {
  if (reason && !reasons.includes(reason)) reasons.push(reason);
}

export function metricValue(value) {
  const text = String(value || "").trim().toLowerCase();
  const number = Number.parseFloat(text.replace(/[^\d.]/g, "")) || 0;
  if (text.includes("万") || text.includes("w")) return number * 10_000;
  return number;
}

/**
 * 在语义评分上叠加时效与互动信号，得到更适合日常排序的回复价值分。
 */
export function applyOpportunitySignals(base, item = {}, referenceDate = new Date()) {
  const category = base.leadCategory || "irrelevant";
  const reasons = String(base.leadReason || "").split("、").filter(Boolean);
  const factors = [];
  let score = Number(base.leadScore || 0);

  if (["solved", "peer_promo", "irrelevant", "risk"].includes(category)) {
    return {
      ...base,
      leadScore: clamp(score),
      leadReason: reasons.join("、") || null,
      valueFactors: factors
    };
  }

  if (item.publishedAt) {
    const ageHours = (referenceDate.getTime() - new Date(item.publishedAt).getTime()) / 3_600_000;
    if (Number.isFinite(ageHours) && ageHours >= 0) {
      if (ageHours <= 24) {
        score += 15;
        factors.push("24小时内发布");
        appendReason(reasons, "发布较新");
      } else if (ageHours <= 72) {
        score += 10;
        factors.push("3天内发布");
        appendReason(reasons, "发布较新");
      } else if (ageHours <= 168) {
        score += 5;
        factors.push("7天内发布");
      } else if (ageHours > 720) {
        score -= 20;
        factors.push("发布时间超过30天");
        appendReason(reasons, "内容较旧");
      }
    }
  }

  const engagement = metricValue(item.metricsText) + Number(item.likeCount || 0) + Number(item.replyCount || 0) * 2;
  if (engagement >= 1_000) {
    score += 10;
    factors.push("互动量较高");
    appendReason(reasons, "互动量较高");
  } else if (engagement >= 100) {
    score += 7;
    factors.push("已有明显互动");
    appendReason(reasons, "已有互动");
  } else if (engagement >= 10) {
    score += 3;
    factors.push("已有互动");
  }

  if (item.isReply) {
    score -= 3;
    factors.push("楼中楼回复");
  }

  return {
    ...base,
    leadScore: clamp(Math.round(score)),
    leadReason: reasons.join("、") || null,
    valueFactors: factors
  };
}

export function renderTemplate(template, context = {}, lockedSuffix = "") {
  const replacements = {
    title: compact(context.title || "这条内容", 60),
    author: compact(context.authorName || "这位用户", 24),
    comment: compact(context.content || "", 80)
  };
  let content = String(template || "").trim();
  for (const [key, value] of Object.entries(replacements)) {
    content = content.replaceAll(`{${key}}`, value);
  }
  return compact([content, String(lockedSuffix || "").trim()].filter(Boolean).join(""));
}

export function createDraftVariants({ targetType, context = {}, template = "", lockedSuffix = "", aiDraft = "" }) {
  const rendered = renderTemplate(template, context, lockedSuffix);
  const title = compact(context.title, 28);
  const excerpt = compact(context.content, 36);
  const author = compact(context.authorName, 18);
  const candidates = [aiDraft ? renderTemplate(aiDraft, context, lockedSuffix) : "", rendered];

  if (targetType === "comment") {
    candidates.push(renderTemplate(
      `${author ? `${author}，` : ""}${excerpt ? `关于你提到的“${excerpt}”，` : ""}${template}`,
      context,
      lockedSuffix
    ));
    candidates.push(renderTemplate(
      `${excerpt ? `看到你在问“${excerpt}”。` : "看到你的问题。"}${template}`,
      context,
      lockedSuffix
    ));
  } else {
    candidates.push(renderTemplate(
      `${title ? `看到你分享的“${title}”。` : "看了这篇分享。"}${template}`,
      context,
      lockedSuffix
    ));
    candidates.push(renderTemplate(
      `${title ? `关于“${title}”，` : "关于这个话题，"}${template}`,
      context,
      lockedSuffix
    ));
  }

  return [...new Set(candidates.filter(Boolean))].slice(0, 3);
}

function ngrams(value) {
  const text = compact(value).toLowerCase().replace(/[\s，。！？、,.!?：:“”"'‘’（）()【】\[\]]/g, "");
  const values = new Set();
  for (let index = 0; index < text.length - 1; index += 1) values.add(text.slice(index, index + 2));
  return values;
}

export function contentSimilarity(left, right) {
  const a = ngrams(left);
  const b = ngrams(right);
  if (!a.size || !b.size) return compact(left) === compact(right) ? 1 : 0;
  let overlap = 0;
  for (const value of a) if (b.has(value)) overlap += 1;
  return overlap / Math.max(a.size, b.size);
}

/**
 * 风险结果只做发布前提醒，不替用户决定是否发布。
 */
export function evaluateDraftRisk(content, recentContents = []) {
  const text = compact(content);
  const reasons = [];
  let riskLevel = "low";

  if (!text) reasons.push("文案为空");
  if (text.length > MAX_COMMENT_LENGTH) reasons.push(`超过${MAX_COMMENT_LENGTH}字`);
  if (/(?:微信|vx|v信|QQ|手机号|电话|加我|私我|私信我)/i.test(text)) reasons.push("包含站外联系引导");
  if (/(?:全文复制|开启🍠|群|口令|:\/#)/u.test(text)) reasons.push("包含群口令或复制跳转内容");
  if (/(?:百分百|保证成功|绝对安全|永久有效|官方渠道)/u.test(text)) reasons.push("包含绝对化承诺");
  if (/^我是\s*\d+\s*元.*充到本人账号/u.test(text)) reasons.push("身份表达容易被理解为买家体验");

  const similarityScore = recentContents.reduce(
    (highest, item) => Math.max(highest, contentSimilarity(text, item)),
    0
  );
  if (similarityScore >= 0.9) reasons.push("与近期已发布文案高度重复");
  else if (similarityScore >= 0.75) reasons.push("与近期已发布文案较为相似");

  if (reasons.some((reason) => /站外|群口令|绝对化|高度重复/.test(reason))) riskLevel = "high";
  else if (reasons.length || similarityScore >= 0.75) riskLevel = "medium";

  return {
    riskLevel,
    riskReasons: reasons,
    similarityScore: Number(similarityScore.toFixed(2))
  };
}

export const contentLimits = Object.freeze({ commentLength: MAX_COMMENT_LENGTH });
