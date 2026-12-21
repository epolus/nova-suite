/* SPDX-License-Identifier: AGPL-3.0-only */
import { describe, expect, it } from 'vitest';
import { splitAssistantChatLinks } from './chatMessageLinks';

const labels = { catalog: 'Open in catalog', knowledge: 'Open article' };
const articleId = 'bf007ba1-8373-4a44-b9ff-5bf817a7e591';

describe('splitAssistantChatLinks', () => {
  it('turns a markdown knowledge link into an in-app article link', () => {
    expect(splitAssistantChatLinks(
      `You can also view the full article here: [Printer Paper jam](/knowledge?articleId=${articleId}).`,
      labels,
    )).toEqual([
      { type: 'text', value: 'You can also view the full article here: ' },
      { type: 'link', to: `/knowledge?articleId=${articleId}`, label: 'Printer Paper jam' },
      { type: 'text', value: '.' },
    ]);
  });

  it('keeps existing catalog path links', () => {
    const itemId = 'd0000000-0000-0000-0000-000000000001';
    expect(splitAssistantChatLinks(`/catalog/${itemId} (New Laptop)`, labels)).toEqual([
      { type: 'link', to: `/catalog/${itemId}`, label: 'New Laptop' },
    ]);
  });
});
