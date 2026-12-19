/* SPDX-License-Identifier: AGPL-3.0-only */
import { useEffect, useState } from 'react';
import { useTranslations } from 'use-intl';
import type { NotificationEmailFooter } from '../../../api/client';
import Card from '../../../components/Card';
import { TEMPLATE_LOCALES, isTemplateLocale, type TemplateLocale } from './constants';

interface FooterConfigSectionProps {
  footers: NotificationEmailFooter[];
  recipientLanguage: TemplateLocale;
  saving: boolean;
  onCreate: (data: {
    name: string;
    is_default: boolean;
    templates: NotificationEmailFooter['templates'];
  }) => Promise<void>;
  onUpdate: (footer: NotificationEmailFooter, data: Partial<NotificationEmailFooter>) => Promise<void>;
  onDelete: (footer: NotificationEmailFooter) => Promise<void>;
}

type FooterForm = {
  name: string;
  is_default: boolean;
  templates: NotificationEmailFooter['templates'];
};

function emptyFooterForm(): FooterForm {
  return {
    name: '',
    is_default: false,
    templates: [{ locale: 'en', body_text: '', body_html: '' }],
  };
}

function footerTemplateForLanguage(
  templates: NotificationEmailFooter['templates'],
  locale: TemplateLocale,
): { template: NotificationEmailFooter['templates'][number]; fallback: boolean } | null {
  const exact = templates.find((template) => template.locale === locale);
  if (exact) return { template: exact, fallback: false };
  const base = locale.split('-')[0] || '';
  const baseMatch = base ? templates.find((template) => template.locale === base) : undefined;
  if (baseMatch) return { template: baseMatch, fallback: true };
  const english = templates.find((template) => template.locale === 'en');
  if (english) return { template: english, fallback: locale !== 'en' };
  const first = templates[0];
  return first ? { template: first, fallback: true } : null;
}

export default function FooterConfigSection({
  footers,
  recipientLanguage,
  saving,
  onCreate,
  onUpdate,
  onDelete,
}: FooterConfigSectionProps) {
  const t = useTranslations('pages.admin.notificationConfig');
  const tActions = useTranslations('common.actions');
  const tStates = useTranslations('common.states');
  const tLang = useTranslations('common.language');
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<FooterForm>(emptyFooterForm);
  const [activeLocale, setActiveLocale] = useState<TemplateLocale>(recipientLanguage);

  const activeTemplate = form.templates.find((template) => template.locale === activeLocale);
  const activeIndex = activeTemplate
    ? form.templates.findIndex((template) => template.locale === activeTemplate.locale)
    : -1;

  useEffect(() => {
    setActiveLocale(recipientLanguage);
  }, [recipientLanguage]);

  const ensureLocale = (locale: TemplateLocale) => {
    if (form.templates.some((template) => template.locale === locale)) return;
    setForm({
      ...form,
      templates: [...form.templates, { locale, body_text: '', body_html: '' }],
    });
  };

  const startCreate = () => {
    setEditingId(null);
    setForm(emptyFooterForm());
    setActiveLocale(recipientLanguage);
    setOpen(true);
  };

  const startEdit = (footer: NotificationEmailFooter) => {
    setEditingId(footer.id);
    setForm({
      name: footer.name,
      is_default: footer.is_default,
      templates: footer.templates.length > 0
        ? footer.templates.map((template) => ({
          locale: template.locale,
          body_text: template.body_text,
          body_html: template.body_html,
        }))
        : [{ locale: 'en', body_text: '', body_html: '' }],
    });
    setActiveLocale(recipientLanguage);
    setOpen(true);
  };

  const save = async () => {
    if (!form.name.trim()) return;
    if (!form.templates.some((template) => template.locale === 'en' && (template.body_text?.trim() || template.body_html?.trim()))) {
      return;
    }
    const payload = {
      name: form.name.trim(),
      is_default: form.is_default,
      templates: form.templates
        .filter((template) => template.locale === 'en' || template.body_text?.trim() || template.body_html?.trim())
        .map((template) => ({
          locale: template.locale,
          body_text: template.body_text || null,
          body_html: template.body_html || null,
        })),
    };
    if (editingId) {
      const existing = footers.find((footer) => footer.id === editingId);
      if (existing) await onUpdate(existing, payload);
    } else {
      await onCreate(payload);
    }
    setOpen(false);
    setEditingId(null);
    setForm(emptyFooterForm());
  };

  return (
    <div className="mt-10">
      <div className="flex items-center justify-between gap-4 mb-4">
        <div>
          <h2 className="text-lg font-semibold text-gray-900">{t('footersTitle')}</h2>
          <p className="text-sm text-gray-500 mt-1">{t('footersDescription')}</p>
        </div>
        {!open && (
          <button
            type="button"
            onClick={startCreate}
            className="px-4 py-2.5 bg-primary text-primary-foreground rounded-lg text-sm font-medium hover:bg-primary/90 transition-colors"
          >
            {t('newFooter')}
          </button>
        )}
      </div>

      {open && (
        <Card className="mb-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">{t('footerName')}</label>
              <input
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm outline-hidden focus:ring-2 focus:ring-ring"
              />
            </div>
            <label className="inline-flex items-center gap-2 text-sm text-gray-700 mt-6">
              <input
                type="checkbox"
                checked={form.is_default}
                onChange={(e) => setForm({ ...form, is_default: e.target.checked })}
              />
              {t('footerDefault')}
            </label>
            <div className="md:col-span-2">
              <label className="block text-sm font-medium text-gray-700 mb-1">{t('recipientLanguage')}</label>
              <p className="text-xs text-gray-500 mb-2">{t('recipientLanguageFooterHint')}</p>
              <div className="flex items-center gap-2 flex-wrap mb-3">
                {TEMPLATE_LOCALES.map((locale) => {
                  const hasTemplate = form.templates.some((template) => template.locale === locale);
                  return (
                    <button
                      key={locale}
                      type="button"
                      onClick={() => setActiveLocale(locale)}
                      className={`px-2.5 py-1 rounded-full text-xs border transition-colors ${
                        activeLocale === locale
                          ? 'bg-primary text-primary-foreground border-primary'
                          : hasTemplate
                            ? 'bg-primary/10 text-primary border-primary/20'
                            : 'bg-white text-gray-500 border-gray-200'
                      }`}
                    >
                      {tLang(locale)}
                    </button>
                  );
                })}
              </div>
              {!form.templates.some((template) => template.locale === activeLocale) && (
                <div className="space-y-3 rounded-lg border border-dashed border-gray-300 p-3">
                  <p className="text-sm text-gray-600">
                    {t('missingLanguageTemplate', { language: tLang(activeLocale) })}
                  </p>
                  <button
                    type="button"
                    onClick={() => ensureLocale(activeLocale)}
                    className="px-3 py-1.5 text-sm text-primary border border-primary/30 rounded-lg hover:bg-primary/5"
                  >
                    {t('addLanguageTemplate', { language: tLang(activeLocale) })}
                  </button>
                </div>
              )}
              {activeTemplate && activeIndex >= 0 && (
                <div className="space-y-3 rounded-lg border border-gray-200 p-3">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-sm font-medium text-gray-700">
                      {isTemplateLocale(activeTemplate.locale) ? tLang(activeTemplate.locale) : activeTemplate.locale}
                    </span>
                    <div className="flex items-center gap-3">
                      {activeTemplate.locale !== 'en' && (
                        <button
                          type="button"
                          onClick={() => {
                            const english = form.templates.find((template) => template.locale === 'en');
                            if (!english) return;
                            const templates = [...form.templates];
                            templates[activeIndex] = {
                              ...activeTemplate,
                              body_text: english.body_text,
                              body_html: english.body_html,
                            };
                            setForm({ ...form, templates });
                          }}
                          className="text-xs text-primary hover:underline"
                        >
                          {t('copyEnglishTemplate')}
                        </button>
                      )}
                      {activeTemplate.locale !== 'en' && (
                        <button
                          type="button"
                          onClick={() => {
                            setForm({
                              ...form,
                              templates: form.templates.filter((template) => template.locale !== activeTemplate.locale),
                            });
                            setActiveLocale('en');
                          }}
                          className="text-xs text-red-600 hover:underline"
                        >
                          {t('removeLocale')}
                        </button>
                      )}
                    </div>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">{t('footerBodyText')}</label>
                    <textarea
                      value={activeTemplate.body_text || ''}
                      onChange={(e) => {
                        const templates = [...form.templates];
                        templates[activeIndex] = { ...activeTemplate, body_text: e.target.value };
                        setForm({ ...form, templates });
                      }}
                      rows={3}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm outline-hidden focus:ring-2 focus:ring-ring resize-none"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">{t('footerBodyHtml')}</label>
                    <textarea
                      value={activeTemplate.body_html || ''}
                      onChange={(e) => {
                        const templates = [...form.templates];
                        templates[activeIndex] = { ...activeTemplate, body_html: e.target.value };
                        setForm({ ...form, templates });
                      }}
                      rows={3}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm outline-hidden focus:ring-2 focus:ring-ring resize-none font-mono"
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
          <div className="mt-6 flex gap-3 pt-4 border-t border-gray-100">
            <button
              type="button"
              onClick={() => void save()}
              disabled={saving || !form.name.trim()}
              className="px-5 py-2.5 bg-primary text-primary-foreground rounded-lg text-sm font-medium hover:bg-primary/90 disabled:opacity-50 transition-colors"
            >
              {saving ? tActions('saving') : editingId ? t('updateFooter') : t('createFooter')}
            </button>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                setEditingId(null);
              }}
              className="px-5 py-2.5 border border-gray-300 rounded-lg text-sm font-medium text-gray-700 hover:bg-gray-50 transition-colors"
            >
              {tActions('cancel')}
            </button>
          </div>
        </Card>
      )}

      <div className="space-y-3">
        {footers.length === 0 ? (
          <div className="text-center py-10 text-gray-400 text-sm">{t('noFooters')}</div>
        ) : (
          footers.map((footer) => (
            <Card key={footer.id} className={!footer.is_active ? 'opacity-50' : ''}>
              <div className="flex items-start justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="font-semibold text-gray-900">{footer.name}</h3>
                    {footer.is_default && (
                      <span className="text-xs px-2 py-0.5 rounded-full bg-primary/10 text-primary">{t('footerDefault')}</span>
                    )}
                    {!footer.is_active && (
                      <span className="text-xs px-2 py-0.5 rounded-full bg-gray-100 text-gray-500">{tStates('inactive')}</span>
                    )}
                  </div>
                  {(() => {
                    const resolved = footerTemplateForLanguage(footer.templates, recipientLanguage);
                    if (!resolved) return null;
                    return (
                      <>
                        {(resolved.template.body_text || resolved.template.body_html) && (
                          <p className="text-xs text-gray-500 mt-1">
                            {resolved.template.body_text || resolved.template.body_html}
                          </p>
                        )}
                        {resolved.fallback && (
                          <p className="text-xs text-amber-700 mt-1">
                            {t('languageFallback', {
                              language: tLang(recipientLanguage),
                              fallback: tLang(isTemplateLocale(resolved.template.locale) ? resolved.template.locale : 'en'),
                            })}
                          </p>
                        )}
                      </>
                    );
                  })()}
                  <p className="text-xs text-gray-500 mt-1">
                    {t('localesLabel')} {footer.templates.map((template) => (
                      isTemplateLocale(template.locale) ? tLang(template.locale) : template.locale
                    )).join(', ')}
                  </p>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => startEdit(footer)}
                    className="px-3 py-1.5 text-sm text-gray-600 hover:bg-gray-50 rounded-lg"
                  >
                    {tActions('edit')}
                  </button>
                  <button
                    type="button"
                    onClick={() => void onUpdate(footer, { is_active: !footer.is_active })}
                    className="px-3 py-1.5 text-sm text-gray-600 hover:bg-gray-50 rounded-lg"
                  >
                    {footer.is_active ? t('deactivate') : t('activate')}
                  </button>
                  {!footer.is_default && (
                    <button
                      type="button"
                      onClick={() => void onUpdate(footer, { is_default: true })}
                      className="px-3 py-1.5 text-sm text-gray-600 hover:bg-gray-50 rounded-lg"
                    >
                      {t('makeDefaultFooter')}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void onDelete(footer)}
                    className="px-3 py-1.5 text-sm text-red-600 hover:bg-red-50 rounded-lg"
                  >
                    {tActions('delete')}
                  </button>
                </div>
              </div>
            </Card>
          ))
        )}
      </div>
    </div>
  );
}
