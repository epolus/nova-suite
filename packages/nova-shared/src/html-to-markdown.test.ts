/* SPDX-License-Identifier: AGPL-3.0-only */
import { describe, expect, it } from 'vitest';
import { htmlToMarkdown, looksLikeHtml, normalizeKnowledgeContent } from './html-to-markdown';

describe('htmlToMarkdown', () => {
  it('converts headings, emphasis, and paragraphs', () => {
    const md = htmlToMarkdown('<h1>Reset VPN</h1><p>Use <strong>SSO</strong> and <em>MFA</em>.</p><h2>Steps</h2>');
    expect(md).toContain('# Reset VPN');
    expect(md).toContain('**SSO**');
    expect(md).toContain('*MFA*');
    expect(md).toContain('## Steps');
  });

  it('converts lists, links, and images', () => {
    const md = htmlToMarkdown(
      '<ul><li>Open the portal</li><li>Sign in</li></ul>'
      + '<ol><li>First</li><li>Second</li></ol>'
      + '<p><a href="https://example.com/help">Help</a></p>'
      + '<img src="https://example.com/shot.png" alt="Screenshot">',
    );
    expect(md).toContain('- Open the portal');
    expect(md).toContain('- Sign in');
    expect(md).toContain('1. First');
    expect(md).toContain('2. Second');
    expect(md).toContain('[Help](https://example.com/help)');
    expect(md).toContain('![Screenshot](https://example.com/shot.png)');
  });

  it('drops scripts and unsafe URLs', () => {
    const md = htmlToMarkdown(
      '<p>Safe</p><script>alert(1)</script><a href="javascript:alert(1)">Click</a>'
      + '<img src="javascript:alert(1)" alt="bad"><a href="https://example.com">Ok</a>',
    );
    expect(md).toContain('Safe');
    expect(md).not.toMatch(/script/i);
    expect(md).not.toContain('alert');
    expect(md).toContain('Click');
    expect(md).not.toContain('javascript:');
    expect(md).toContain('[Ok](https://example.com)');
  });

  it('degrades tables and blockquotes to readable text', () => {
    const md = htmlToMarkdown('<blockquote><p>Quoted note</p></blockquote><table><tr><th>Name</th><th>Value</th></tr><tr><td>Host</td><td>vpn</td></tr></table>');
    expect(md).toContain('Quoted note');
    expect(md).toContain('Name | Value');
    expect(md).toContain('Host | vpn');
    expect(md).not.toContain('<');
  });
});

describe('normalizeKnowledgeContent', () => {
  it('leaves markdown unchanged', () => {
    const source = '# Title\n\n- item\n\n**bold**';
    expect(normalizeKnowledgeContent(source, 'markdown')).toBe(source);
    expect(normalizeKnowledgeContent(source, 'auto')).toBe(source);
    expect(looksLikeHtml(source)).toBe(false);
  });

  it('converts HTML when format is html or auto', () => {
    expect(normalizeKnowledgeContent('<h2>Hello</h2>', 'html')).toBe('## Hello');
    expect(normalizeKnowledgeContent('<p>Body</p>', 'auto')).toBe('Body');
  });
});
