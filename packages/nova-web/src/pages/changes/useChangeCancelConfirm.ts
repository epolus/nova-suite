/* SPDX-License-Identifier: AGPL-3.0-only */
import { useState } from 'react';

export function useChangeCancelConfirm(onCancelChange: () => Promise<void>) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);

  return {
    open,
    loading,
    requestCancel: () => setOpen(true),
    dismiss: () => { if (!loading) setOpen(false); },
    confirm: () => {
      setLoading(true);
      void onCancelChange().finally(() => {
        setLoading(false);
        setOpen(false);
      });
    },
  };
}
