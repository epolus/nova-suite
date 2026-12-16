/* SPDX-License-Identifier: AGPL-3.0-only */
import { QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter } from 'react-router';
import { queryClient } from '@/lib/queryClient';
import { AuthProvider } from '@/context/AuthProvider';
import { CartProvider } from '@/context/CartProvider';
import { ThemeProvider } from '@/context/ThemeProvider';
import { LocaleProvider } from '@/context/LocaleProvider';
import DarkModePreferenceSync from '@/components/DarkModePreferenceSync';
import LocalePreferenceSync from '@/components/LocalePreferenceSync';
import AppRoutes from '@/routes/AppRoutes';
import ErrorBoundary from '@/components/ErrorBoundary';
import { AppToaster } from '@/components/ui/toaster';

export default function App() {
  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter useTransitions={false}>
          <ThemeProvider>
            <AppToaster />
            <LocaleProvider>
              <AuthProvider>
                <LocalePreferenceSync />
                <DarkModePreferenceSync />
                <CartProvider>
                  <ErrorBoundary>
                    <AppRoutes />
                  </ErrorBoundary>
                </CartProvider>
              </AuthProvider>
            </LocaleProvider>
          </ThemeProvider>
        </BrowserRouter>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}
