/* SPDX-License-Identifier: AGPL-3.0-only */
import {
  normalizeCatalogLinksInText,
  normalizeKnowledgeLinksInText,
} from '@nova-suite/shared';

export type ChatMessagePart =
  | { type: 'text'; value: string }
  | { type: 'link'; to: string; label: string };

const INTERNAL_LINK_RE =
  /\[([^\]]+)\]\((\/(?:catalog\/[a-zA-Z0-9-]+|knowledge\?articleId=[0-9a-fA-F-]{36}))\)|(\/catalog\/[a-zA-Z0-9-]+)(?:\s*\(([^)]+)\))?|(\/knowledge\?articleId=[0-9a-fA-F-]{36})(?:\s*\(([^)]+)\))?/g;

export function normalizeAssistantChatText(content: string): string {
  return normalizeKnowledgeLinksInText(normalizeCatalogLinksInText(content));
}

export function splitAssistantChatLinks(
  content: string,
  labels: { catalog: string; knowledge: string },
): ChatMessagePart[] {
  const normalized = normalizeAssistantChatText(content);
  const parts: ChatMessagePart[] = [];
  let lastIndex = 0;

  for (const match of normalized.matchAll(INTERNAL_LINK_RE)) {
    const index = match.index ?? 0;
    if (index > lastIndex) {
      parts.push({ type: 'text', value: normalized.slice(lastIndex, index) });
    }

    if (match[1] && match[2]) {
      parts.push({ type: 'link', to: match[2], label: match[1] });
    } else if (match[3]) {
      parts.push({ type: 'link', to: match[3], label: match[4] || labels.catalog });
    } else if (match[5]) {
      parts.push({ type: 'link', to: match[5], label: match[6] || labels.knowledge });
    }

    lastIndex = index + match[0].length;
  }

  if (lastIndex < normalized.length) {
    parts.push({ type: 'text', value: normalized.slice(lastIndex) });
  }

  return parts.length > 0 ? parts : [{ type: 'text', value: normalized }];
}
