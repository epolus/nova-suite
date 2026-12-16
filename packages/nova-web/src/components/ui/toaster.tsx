/* SPDX-License-Identifier: AGPL-3.0-only */
import { Toaster } from 'sonner';
import { useTheme } from '@/context/ThemeContext';

export function AppToaster() {
  const { isDark } = useTheme();
  return (
    <Toaster
      position="top-right"
      theme={isDark ? 'dark' : 'light'}
      closeButton
      toastOptions={{
        classNames: {
          toast: 'border border-border bg-popover text-popover-foreground',
        },
      }}
    />
  );
}
