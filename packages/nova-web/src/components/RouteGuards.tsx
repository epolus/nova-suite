/* SPDX-License-Identifier: AGPL-3.0-only */
import { Navigate, Outlet, useLocation } from 'react-router';
import { useAuth } from '../context/AuthContext';
import Spinner from './Spinner';

/** Blocks unauthenticated access; used around the signed-in app shell. */
export function RequireAuth({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <Spinner />;
  if (!user) {
    const next = `${location.pathname}${location.search}`;
    const to = next && next !== '/' ? `/login?next=${encodeURIComponent(next)}` : '/login';
    return <Navigate to={to} replace />;
  }
  return <>{children}</>;
}

/** Client-side mirror of the API role checks, so users are not dropped onto pages that only return 403s. */
export function RoleGate({ allow }: { allow: (roles: string[] | undefined) => boolean }) {
  const { user } = useAuth();
  if (!allow(user?.roles)) return <Navigate to="/" replace />;
  return <Outlet />;
}
