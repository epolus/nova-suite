/* SPDX-License-Identifier: AGPL-3.0-only */
import { describe, expect, it } from 'vitest';
import {
  collectKnowledgeArticlesFromMessages,
  enrichKnowledgeAssistantReply,
  knowledgeArticlePath,
  normalizeKnowledgeLinksInText,
} from './knowledge-links';

const articleId = 'bf007ba1-8373-4a44-b9ff-5bf817a7e591';
const path = knowledgeArticlePath(articleId);

describe('normalizeKnowledgeLinksInText', () => {
  it('rewrites markdown knowledge links to an in-app path and title', () => {
    const input = `You can also view the full article here: [Printer Paper jam](${path}).`;
    expect(normalizeKnowledgeLinksInText(input)).toBe(
      `You can also view the full article here: ${path} (Printer Paper jam).`,
    );
  });

  it('rewrites absolute knowledge URLs to the in-app path', () => {
    const input = `See https://nova.example/knowledge?articleId=${articleId}`;
    expect(normalizeKnowledgeLinksInText(input)).toBe(`See ${path}`);
  });
});

describe('enrichKnowledgeAssistantReply', () => {
  const toolMessages = [
    {
      role: 'tool',
      content: JSON.stringify({
        articles: [{ id: articleId, title: 'Printer Paper jam', path }],
      }),
    },
  ];

  it('collects articles from search_knowledge tool output', () => {
    expect(collectKnowledgeArticlesFromMessages(toolMessages)).toEqual([
      { id: articleId, title: 'Printer Paper jam', path },
    ]);
  });

  it('adds the article path when the reply cites the title without a link', () => {
    const reply = enrichKnowledgeAssistantReply(
      'Follow the Printer Paper jam guide to clear the rollers.',
      toolMessages,
    );
    expect(reply).toContain(`${path} (Printer Paper jam)`);
  });
});
