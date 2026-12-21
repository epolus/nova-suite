/* SPDX-License-Identifier: AGPL-3.0-only */

export interface KnowledgeArticleLink {
  id: string;
  title: string;
  path: string;
}

const ARTICLE_ID =
  /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const ARTICLE_ID_TOKEN = /^[0-9a-f-]{36}$/i;
const KNOWLEDGE_PATH_PREFIX = '/knowledge?articleid=';
const MARKDOWN_HOST = /^[^/\s)]+$/;

export function knowledgeArticlePath(id: string): string {
  return `/knowledge?articleId=${id}`;
}

function addArticle(articles: Map<string, KnowledgeArticleLink>, raw: unknown): void {
  if (!raw || typeof raw !== 'object') return;
  const record = raw as Record<string, unknown>;
  const id = record.id != null ? String(record.id) : '';
  if (!ARTICLE_ID.test(id)) return;
  const title = record.title != null ? String(record.title) : 'Knowledge article';
  const path = record.path != null && String(record.path).startsWith('/knowledge?articleId=')
    ? String(record.path)
    : knowledgeArticlePath(id);
  articles.set(id.toLowerCase(), { id, title, path });
}

/** Knowledge articles returned by search_knowledge / get_article_summary / suggest_kb_for_incident. */
export function collectKnowledgeArticlesFromMessages(
  messages: ReadonlyArray<{ role: string; content: string }>,
): KnowledgeArticleLink[] {
  const byId = new Map<string, KnowledgeArticleLink>();
  for (const message of messages) {
    if (message.role !== 'tool') continue;
    try {
      const data = JSON.parse(message.content) as Record<string, unknown>;
      if (Array.isArray(data.articles)) {
        for (const article of data.articles) addArticle(byId, article);
      }
      if (data.id && (data.title || data.content || data.path)) {
        addArticle(byId, data);
      }
    } catch {
      // ignore non-JSON tool output
    }
  }
  return [...byId.values()];
}

function articlePathForId(
  id: string,
  known?: ReadonlyMap<string, KnowledgeArticleLink>,
): string {
  return known?.get(id.toLowerCase())?.path ?? knowledgeArticlePath(id);
}

function articleIdFromKnowledgePath(path: string): string | null {
  if (path.length !== KNOWLEDGE_PATH_PREFIX.length + 36) return null;
  if (path.slice(0, KNOWLEDGE_PATH_PREFIX.length).toLowerCase() !== KNOWLEDGE_PATH_PREFIX) {
    return null;
  }
  const id = path.slice(KNOWLEDGE_PATH_PREFIX.length);
  return ARTICLE_ID_TOKEN.test(id) ? id : null;
}

function articleIdFromMarkdownKnowledgeHref(href: string): string | null {
  const lower = href.toLowerCase();
  let path = href;
  if (lower.startsWith('https://') || lower.startsWith('http://')) {
    const schemeLen = lower.startsWith('https://') ? 8 : 7;
    const slash = href.indexOf('/', schemeLen);
    if (slash < 0) return null;
    const host = href.slice(schemeLen, slash);
    if (!MARKDOWN_HOST.test(host)) return null;
    path = href.slice(slash);
  }
  return articleIdFromKnowledgePath(path);
}

function createForwardFinder(text: string): (needle: string, from: number) => number {
  const cache = new Map<string, { from: number; index: number }>();
  return (needle, from) => {
    const cached = cache.get(needle);
    if (cached) {
      if (cached.index === -1 && cached.from <= from) return -1;
      if (cached.index >= from) return cached.index;
    }
    const index = text.indexOf(needle, from);
    cache.set(needle, { from, index });
    return index;
  };
}

/** Linear scan so unmatched `[` prefixes cannot trigger polynomial regex backtracking. */
function replaceMarkdownKnowledgeLinks(
  text: string,
  knownArticles?: ReadonlyMap<string, KnowledgeArticleLink>,
): string {
  const find = createForwardFinder(text);
  let out = '';
  let cursor = 0;

  while (cursor < text.length) {
    const open = find('[', cursor);
    if (open < 0) {
      out += text.slice(cursor);
      break;
    }

    const closeLabel = find(']', open + 1);
    if (closeLabel < 0) {
      out += text.slice(cursor);
      break;
    }

    if (closeLabel === open + 1 || text[closeLabel + 1] !== '(') {
      out += text.slice(cursor, open + 1);
      cursor = open + 1;
      continue;
    }

    const closeHref = find(')', closeLabel + 2);
    if (closeHref < 0) {
      out += text.slice(cursor);
      break;
    }

    const id = articleIdFromMarkdownKnowledgeHref(text.slice(closeLabel + 2, closeHref));
    if (!id) {
      out += text.slice(cursor, open + 1);
      cursor = open + 1;
      continue;
    }

    const label = text.slice(open + 1, closeLabel);
    const article = knownArticles?.get(id.toLowerCase());
    out += text.slice(cursor, open);
    out += `${articlePathForId(id, knownArticles)} (${article?.title || label.trim()})`;
    cursor = closeHref + 1;
  }

  return out;
}

/** Rewrite markdown and invented knowledge URLs to in-app `/knowledge?articleId=` paths. */
export function normalizeKnowledgeLinksInText(
  text: string,
  knownArticles?: ReadonlyMap<string, KnowledgeArticleLink>,
): string {
  let out = replaceMarkdownKnowledgeLinks(text, knownArticles);

  out = out.replace(
    /<?https?:\/\/[^/\s<>)"]+\/knowledge\?articleId=([0-9a-f-]{36})>?/gi,
    (_, id: string) => articlePathForId(id, knownArticles),
  );

  return out;
}

/** Normalize assistant text and ensure cited knowledge articles include an in-app path. */
export function enrichKnowledgeAssistantReply(
  text: string,
  messages: ReadonlyArray<{ role: string; content: string }>,
): string {
  const articles = collectKnowledgeArticlesFromMessages(messages);
  const known = new Map(articles.map((article) => [article.id.toLowerCase(), article]));
  let out = normalizeKnowledgeLinksInText(text, known);
  if (articles.length === 0) return out;

  const cited = articles.filter((article) =>
    out.toLowerCase().includes(article.title.toLowerCase()) || out.includes(article.path),
  );
  const missing = (cited.length > 0 ? cited : articles.slice(0, 1))
    .filter((article) => !out.includes(article.path));
  if (missing.length > 0) {
    const block = missing.map((article) => `${article.path} (${article.title})`).join('\n');
    out = `${out}\n\n${block}`.trim();
  }
  return out;
}
