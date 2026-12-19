/* SPDX-License-Identifier: AGPL-3.0-only */
import { useTranslations } from 'use-intl';
import Card from '../../components/Card';
import { formatCurrency } from '../../utils/currency';
import { CatalogItemIcon } from './catalogItemIcons';
import { blobPreviewUrl } from './serviceItemFormModel';

export function ServiceItemPreviewCard({
  form,
  picturePreview,
  currencyCode,
}: {
  form: Record<string, unknown>;
  picturePreview: string;
  currencyCode: string;
}) {
  const t = useTranslations('pages.admin.serviceItems');
  const tForm = useTranslations('pages.admin.serviceItems.form');
  const safePicturePreview = blobPreviewUrl(picturePreview);
  return (
    <Card>
      <h3 className="font-semibold text-gray-900 mb-3">{tForm('preview')}</h3>
      <div className="border border-gray-200 rounded-xl overflow-hidden">
        {safePicturePreview && (
          <img src={encodeURI(safePicturePreview)} className="w-full h-32 object-cover" alt="" />
        )}
        <div className="p-3">
          <h4 className="font-semibold text-gray-900 text-sm flex items-center gap-2">
            <CatalogItemIcon name={(form.icon as string) || 'box'} className="size-4 shrink-0 text-gray-500" />
            <span>{(form.name as string) || tForm('previewNamePlaceholder')}</span>
          </h4>
          <p className="text-xs text-gray-500 mt-1">{(form.short_description as string) || tForm('previewShortDescriptionPlaceholder')}</p>
          <div className="flex items-center justify-between mt-2">
            {form.price != null && form.price !== '' ? (
              <span className="text-sm font-semibold text-green-700">
                {formatCurrency(Number(form.price), currencyCode)}
              </span>
            ) : (
              <span className="text-xs text-gray-400">{tForm('free')}</span>
            )}
            <span className="text-xs text-gray-400">{t('slaHours', { hours: String(form.sla_hours || 72) })}</span>
          </div>
        </div>
      </div>
    </Card>
  );
}
