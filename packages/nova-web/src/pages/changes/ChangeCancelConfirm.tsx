/* SPDX-License-Identifier: AGPL-3.0-only */
import { useTranslations } from 'use-intl';
import ConfirmDialog from '../../components/ui/ConfirmDialog';

export function ChangeCancelConfirm({
  open,
  loading,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  loading: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const tChanges = useTranslations('pages.changes');
  return (
    <ConfirmDialog
      open={open}
      title={tChanges('cancelConfirmTitle')}
      message={tChanges('cancelConfirmMessage')}
      confirmLabel={tChanges('cancelConfirmAction')}
      cancelLabel={tChanges('keepChange')}
      variant="danger"
      loading={loading}
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}
