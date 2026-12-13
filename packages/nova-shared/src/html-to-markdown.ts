/* SPDX-License-Identifier: AGPL-3.0-only */

export type KnowledgeContentFormat = 'auto' | 'markdown' | 'html';

const VOID_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr',
]);

const DROP_TAGS = new Set([
  'script', 'style', 'noscript', 'iframe', 'object', 'embed', 'svg', 'math', 'form', 'template', 'head', 'link', 'meta',
]);

const BLOCK_TAGS = new Set([
  'p', 'div', 'section', 'article', 'header', 'footer', 'main', 'aside', 'figure', 'figcaption',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'pre', 'blockquote', 'table', 'thead',
  'tbody', 'tfoot', 'tr', 'hr', 'dl', 'dt', 'dd',
]);

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '-',
  mdash: '-',
  hellip: '...',
  rsquo: "'",
  lsquo: "'",
  rdquo: '"',
  ldquo: '"',
};

type HtmlNode =
  | { type: 'text'; text: string }
  | { type: 'element'; tag: string; attrs: Record<string, string>; children: HtmlNode[] };

export function looksLikeHtml(value: string): boolean {
  return /<\/?[a-z][a-z0-9]*\b[^>]*>/i.test(value);
}

export function normalizeKnowledgeContent(content: string, format: unknown): string {
  const raw = String(content ?? '');
  const mode = normalizeFormat(format);
  if (mode === 'markdown') return raw.trim();
  if (mode === 'html' || looksLikeHtml(raw)) return htmlToMarkdown(raw);
  return raw.trim();
}

export function htmlToMarkdown(html: string): string {
  if (!html) return '';
  const nodes = parseHtml(html);
  return renderNodes(nodes, { inPre: false, listKind: null, listIndex: 0 })
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function normalizeFormat(format: unknown): KnowledgeContentFormat {
  const value = String(format ?? 'auto').trim().toLowerCase();
  if (value === 'html' || value === 'markdown' || value === 'auto') return value;
  return 'auto';
}

function decodeEntities(value: string): string {
  return value.replace(/&(#x?[0-9a-f]+|[a-z][a-z0-9]+);/gi, (match, body: string) => {
    if (body[0] === '#') {
      const hex = body[1] === 'x' || body[1] === 'X';
      const code = Number.parseInt(hex ? body.slice(2) : body.slice(1), hex ? 16 : 10);
      if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return '';
      try {
        return String.fromCodePoint(code);
      } catch {
        return '';
      }
    }
    return NAMED_ENTITIES[body.toLowerCase()] ?? match;
  });
}

function parseHtml(html: string): HtmlNode[] {
  const root: HtmlNode[] = [];
  const stack: { tag: string; children: HtmlNode[] }[] = [{ tag: '', children: root }];
  let i = 0;

  const current = () => stack[stack.length - 1]!.children;

  while (i < html.length) {
    if (html.startsWith('<!--', i)) {
      const end = html.indexOf('-->', i + 4);
      i = end < 0 ? html.length : end + 3;
      continue;
    }

    if (html[i] !== '<') {
      const next = html.indexOf('<', i);
      const text = html.slice(i, next < 0 ? html.length : next);
      if (text) current().push({ type: 'text', text: decodeEntities(text) });
      i = next < 0 ? html.length : next;
      continue;
    }

    if (html.startsWith('</', i)) {
      const end = html.indexOf('>', i + 2);
      if (end < 0) break;
      const tag = html.slice(i + 2, end).trim().toLowerCase().split(/\s+/)[0] ?? '';
      for (let depth = stack.length - 1; depth > 0; depth--) {
        if (stack[depth]!.tag === tag) {
          stack.length = depth;
          break;
        }
      }
      i = end + 1;
      continue;
    }

    const parsed = readOpenTag(html, i);
    if (!parsed) {
      current().push({ type: 'text', text: '<' });
      i += 1;
      continue;
    }
    i = parsed.next;
    const node: HtmlNode = { type: 'element', tag: parsed.tag, attrs: parsed.attrs, children: [] };
    current().push(node);
    if (!parsed.selfClosing && !VOID_TAGS.has(parsed.tag)) {
      if (DROP_TAGS.has(parsed.tag)) {
        i = skipDropped(html, i, parsed.tag);
        node.children = [];
      } else {
        stack.push({ tag: parsed.tag, children: node.children });
      }
    }
  }

  return root;
}

function readOpenTag(html: string, start: number): {
  tag: string;
  attrs: Record<string, string>;
  selfClosing: boolean;
  next: number;
} | null {
  if (html[start] !== '<' || !/[a-zA-Z]/.test(html[start + 1] ?? '')) return null;
  let i = start + 1;
  const nameStart = i;
  while (i < html.length && /[a-zA-Z0-9:-]/.test(html[i]!)) i++;
  const tag = html.slice(nameStart, i).toLowerCase();
  const attrs: Record<string, string> = {};
  let selfClosing = false;

  while (i < html.length) {
    while (i < html.length && /\s/.test(html[i]!)) i++;
    if (html[i] === '>') {
      i++;
      break;
    }
    if (html[i] === '/' && html[i + 1] === '>') {
      selfClosing = true;
      i += 2;
      break;
    }
    if (i >= html.length) break;
    const attrStart = i;
    while (i < html.length && !/[\s=/>]/.test(html[i]!)) i++;
    const name = html.slice(attrStart, i).toLowerCase();
    while (i < html.length && /\s/.test(html[i]!)) i++;
    let value = '';
    if (html[i] === '=') {
      i++;
      while (i < html.length && /\s/.test(html[i]!)) i++;
      const quote = html[i];
      if (quote === '"' || quote === "'") {
        i++;
        const end = html.indexOf(quote, i);
        value = end < 0 ? html.slice(i) : html.slice(i, end);
        i = end < 0 ? html.length : end + 1;
      } else {
        const valueStart = i;
        while (i < html.length && !/[\s>]/.test(html[i]!)) i++;
        value = html.slice(valueStart, i);
      }
    }
    if (name) attrs[name] = decodeEntities(value);
  }

  return { tag, attrs, selfClosing, next: i };
}

function skipDropped(html: string, start: number, tag: string): number {
  const close = new RegExp(`</\\s*${tag}\\s*>`, 'i');
  const rest = html.slice(start);
  const match = close.exec(rest);
  if (!match) return html.length;
  return start + match.index + match[0].length;
}

function safeUrl(raw: string | undefined): string | null {
  const value = String(raw ?? '').trim();
  if (!value || value.startsWith('//')) return null;
  const lower = value.toLowerCase();
  if (lower.startsWith('javascript:') || lower.startsWith('data:') || lower.startsWith('vbscript:')) return null;
  if (value.startsWith('/') || value.startsWith('./') || value.startsWith('../') || value.startsWith('#') || value.startsWith('attachment:')) {
    return value;
  }
  try {
    const parsed = new URL(value);
    const protocol = parsed.protocol.toLowerCase();
    if (protocol === 'http:' || protocol === 'https:' || protocol === 'mailto:' || protocol === 'tel:') return value;
  } catch {
    return null;
  }
  return null;
}

interface RenderCtx {
  inPre: boolean;
  listKind: 'ul' | 'ol' | null;
  listIndex: number;
}

function renderNodes(nodes: HtmlNode[], ctx: RenderCtx): string {
  return nodes.map((node) => renderNode(node, ctx)).join('');
}

function renderNode(node: HtmlNode, ctx: RenderCtx): string {
  if (node.type === 'text') {
    if (ctx.inPre) return node.text;
    return node.text.replace(/\s+/g, ' ');
  }
  if (DROP_TAGS.has(node.tag)) return '';

  const inner = () => renderNodes(node.children, ctx);
  const inlineText = () => renderNodes(node.children, ctx).replace(/\s+/g, ' ').trim();

  switch (node.tag) {
    case 'br':
      return '\n';
    case 'hr':
      return '\n\n---\n\n';
    case 'h1':
    case 'h2':
    case 'h3':
    case 'h4':
    case 'h5':
    case 'h6': {
      const level = node.tag === 'h1' ? 1 : node.tag === 'h2' ? 2 : 3;
      const text = inlineText();
      return text ? `\n\n${'#'.repeat(level)} ${text}\n\n` : '';
    }
    case 'p':
    case 'div':
    case 'section':
    case 'article':
    case 'header':
    case 'footer':
    case 'main':
    case 'aside':
    case 'figure':
    case 'figcaption':
    case 'dl':
    case 'dt':
    case 'dd': {
      const text = inner().trim();
      return text ? `\n\n${text}\n\n` : '';
    }
    case 'blockquote': {
      const text = inner().trim();
      return text ? `\n\n${text}\n\n` : '';
    }
    case 'strong':
    case 'b': {
      const text = inlineText();
      return text ? `**${text}**` : '';
    }
    case 'em':
    case 'i': {
      const text = inlineText();
      return text ? `*${text}*` : '';
    }
    case 'code': {
      if (ctx.inPre) return textContent(node);
      const text = textContent(node).replace(/`/g, '');
      return text ? `\`${text}\`` : '';
    }
    case 'pre': {
      const text = textContent(node).replace(/\n$/, '');
      return text ? `\n\n\`\`\`\n${text}\n\`\`\`\n\n` : '';
    }
    case 'a': {
      const label = inlineText() || node.attrs.href || '';
      const href = safeUrl(node.attrs.href);
      if (!href) return label;
      return `[${label}](${href})`;
    }
    case 'img': {
      const src = safeUrl(node.attrs.src);
      const alt = (node.attrs.alt || 'image').replace(/[\[\]]/g, '');
      if (!src) return alt ? `[image not available: ${alt}]` : '';
      return `![${alt}](${src})`;
    }
    case 'ul':
    case 'ol':
      return `\n\n${renderList(node, node.tag)}\n\n`;
    case 'li':
      return renderNodes(node.children, ctx).trim();
    case 'table':
      return `\n\n${renderTable(node)}\n\n`;
    case 'thead':
    case 'tbody':
    case 'tfoot':
    case 'tr':
    case 'td':
    case 'th':
      return inner();
    default:
      return BLOCK_TAGS.has(node.tag) ? `\n\n${inner().trim()}\n\n` : inner();
  }
}

function renderList(node: Extract<HtmlNode, { type: 'element' }>, kind: 'ul' | 'ol'): string {
  const items: string[] = [];
  let index = 1;
  const walk = (children: HtmlNode[]) => {
    for (const child of children) {
      if (child.type !== 'element') continue;
      if (child.tag === 'li') {
        const body = renderListItem(child);
        if (body) {
          items.push(kind === 'ol' ? `${index}. ${body}` : `- ${body}`);
          index++;
        }
        for (const nested of child.children) {
          if (nested.type === 'element' && (nested.tag === 'ul' || nested.tag === 'ol')) {
            const nestedText = renderList(nested, nested.tag);
            if (nestedText) items.push(...nestedText.split('\n').filter(Boolean));
          }
        }
      } else if (child.tag === 'ul' || child.tag === 'ol') {
        const nestedText = renderList(child, child.tag);
        if (nestedText) items.push(...nestedText.split('\n').filter(Boolean));
      }
    }
  };
  walk(node.children);
  return items.join('\n');
}

function renderListItem(node: Extract<HtmlNode, { type: 'element' }>): string {
  const parts: string[] = [];
  for (const child of node.children) {
    if (child.type === 'element' && (child.tag === 'ul' || child.tag === 'ol')) continue;
    parts.push(renderNode(child, { inPre: false, listKind: null, listIndex: 0 }));
  }
  return parts.join('').replace(/\s+/g, ' ').trim();
}

function renderTable(node: Extract<HtmlNode, { type: 'element' }>): string {
  const rows: string[] = [];
  const walk = (children: HtmlNode[]) => {
    for (const child of children) {
      if (child.type !== 'element') continue;
      if (child.tag === 'tr') {
        const cells = child.children
          .filter((cell): cell is Extract<HtmlNode, { type: 'element' }> => cell.type === 'element' && (cell.tag === 'td' || cell.tag === 'th'))
          .map((cell) => renderNodes(cell.children, { inPre: false, listKind: null, listIndex: 0 }).replace(/\s+/g, ' ').trim())
          .filter((cell) => cell.length > 0);
        if (cells.length > 0) rows.push(cells.join(' | '));
      } else {
        walk(child.children);
      }
    }
  };
  walk(node.children);
  return rows.join('\n');
}

function textContent(node: HtmlNode): string {
  if (node.type === 'text') return node.text;
  if (DROP_TAGS.has(node.tag)) return '';
  if (node.tag === 'br') return '\n';
  return node.children.map(textContent).join('');
}
