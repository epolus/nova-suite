/* SPDX-License-Identifier: AGPL-3.0-only */
import type { KnowledgeArticleDetail } from '../../api/client';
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
