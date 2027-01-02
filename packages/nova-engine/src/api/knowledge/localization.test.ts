/* SPDX-License-Identifier: AGPL-3.0-only */

import { describe, expect, it } from 'vitest';
import { overlayKnowledgeArticle, resolveKnowledgeText } from './localization';

describe('knowledge localization', () => {
  it('falls back from de-ch to de and then English', () => {
    const translations = [
      { locale: 'de', title: 'Passwort zurücksetzen', content: 'Schritte' },
    ];
    expect(resolveKnowledgeText('Reset password', translations, 'de-ch', 'title')).toBe('Passwort zurücksetzen');
    expect(resolveKnowledgeText('Reset password', translations, 'fr', 'title')).toBe('Reset password');
    expect(resolveKnowledgeText('Reset password', translations, 'en', 'title')).toBe('Reset password');
  });

  it('overlays article title, content, and category name', () => {
    const article = overlayKnowledgeArticle(
      {
        id: 'a1',
        title: 'Reset password',
        content: 'English body',
        category_id: 'c1',
        category_name: 'Access',
      },
      [{ locale: 'fr', title: 'Réinitialiser le mot de passe', content: null }],
      [{ locale: 'fr', name: 'Accès', description: null }],
      'fr',
    );
    expect(article.title).toBe('Réinitialiser le mot de passe');
    expect(article.content).toBe('English body');
    expect(article.category_name).toBe('Accès');
  });
});
