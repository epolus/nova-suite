/* SPDX-License-Identifier: AGPL-3.0-only */
import type { KnowledgeArticleDetail, KnowledgeArticleTranslation } from '../../api/client';
import type { KnowledgeForm } from './knowledgeSections';

export function formFromArticle(detail: KnowledgeArticleDetail): KnowledgeForm {
  return {
    title: detail.title,
    content: detail.content,
    category_id: detail.category_id || '',
    assignment_group_id: detail.assignment_group_id || '',
    owner_group_id: detail.owner_group_id || '',
    knowledge_base_id: detail.knowledge_base_id || '',
    valid_to: detail.valid_to ? String(detail.valid_to).slice(0, 10) : '',
    template_key: detail.template_key || 'standard',
    is_featured: Boolean(detail.is_featured),
    status: detail.status,
  };
}

export function articleCreatePayload(form: KnowledgeForm, translations: KnowledgeArticleTranslation[]) {
  return {
    title: form.title,
    content: form.content,
    category_id: form.category_id || null,
    assignment_group_id: form.assignment_group_id || null,
    owner_group_id: form.owner_group_id || null,
    knowledge_base_id: form.knowledge_base_id || null,
    valid_to: form.valid_to || null,
    template_key: form.template_key,
    is_featured: form.is_featured,
    translations,
  };
}

export function articleUpdatePayload(form: KnowledgeForm, translations: KnowledgeArticleTranslation[], published: boolean) {
  if (published) {
    return {
      valid_to: form.valid_to || null,
      is_featured: form.is_featured,
      translations,
    };
  }
  return {
    title: form.title,
    content: form.content,
    category_id: form.category_id || null,
    assignment_group_id: form.assignment_group_id || null,
    owner_group_id: form.owner_group_id || null,
    knowledge_base_id: form.knowledge_base_id || null,
    valid_to: form.valid_to || null,
    is_featured: form.is_featured,
    translations,
  };
}
