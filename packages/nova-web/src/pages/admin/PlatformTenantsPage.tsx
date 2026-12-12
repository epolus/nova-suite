/* SPDX-License-Identifier: AGPL-3.0-only */
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { request } from '@/api/http';
import { useAuth } from '@/context/AuthContext';

type TenantRow = {
  id: string;
  name: string;
  slug: string;
  status: string;
  host: string | null;
};

export default function PlatformTenantsPage() {
  const { user } = useAuth();
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [error, setError] = useState('');
  const allowed = user?.roles?.includes('platform_admin') ?? false;
  const tenantsQuery = useQuery({
    queryKey: ['platform-tenants'],
    queryFn: () => request<{ tenants: TenantRow[] }>('/platform/tenants'),
    enabled: allowed,
  });
  const tenants = tenantsQuery.data?.tenants ?? [];

  async function reload() {
    await tenantsQuery.refetch();
  }

  if (!allowed) {
    return <p>Platform administration is available to platform administrators.</p>;
  }

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <h1>Tenants</h1>
      {error ? <p role="alert">{error}</p> : null}
      <form
        style={{ display: 'flex', gap: 12, alignItems: 'end', flexWrap: 'wrap' }}
        onSubmit={(event) => {
          event.preventDefault();
          request('/platform/tenants', {
            method: 'POST',
            body: JSON.stringify({ name, slug }),
          })
            .then(() => {
              setName('');
              setSlug('');
              return reload();
            })
            .catch((err: unknown) => setError(err instanceof Error ? err.message : 'Unable to provision tenant'));
        }}
      >
        <label style={{ display: 'grid', gap: 4 }}>
          Name
          <input value={name} onChange={(event) => setName(event.target.value)} required />
        </label>
        <label style={{ display: 'grid', gap: 4 }}>
          Slug
          <input value={slug} onChange={(event) => setSlug(event.target.value)} required />
        </label>
        <button type="submit">Provision tenant</button>
      </form>
      <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
        <thead>
          <tr>
            <th>Name</th>
            <th>Slug</th>
            <th>Status</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          {tenants.map((tenant) => (
            <tr key={tenant.id}>
              <td>{tenant.name}</td>
              <td>{tenant.slug}</td>
              <td>{tenant.status}</td>
              <td style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={() => {
                    request(`/platform/tenants/${tenant.id}/switch`, { method: 'POST' })
                      .then(() => {
                        localStorage.setItem('nova_act_as_tenant', tenant.id);
                      })
                      .catch((err: unknown) => setError(err instanceof Error ? err.message : 'Unable to switch tenant'));
                  }}
                >
                  Switch
                </button>
                <button
                  type="button"
                  onClick={() => {
                    request(`/platform/tenants/${tenant.id}/suspend`, { method: 'POST' })
                      .then(() => reload())
                      .catch((err: unknown) => setError(err instanceof Error ? err.message : 'Unable to suspend tenant'));
                  }}
                >
                  Suspend
                </button>
                <button
                  type="button"
                  onClick={() => {
                    request(`/platform/tenants/${tenant.id}/export`)
                      .then((payload) => {
                        const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
                        const url = URL.createObjectURL(blob);
                        const link = document.createElement('a');
                        link.href = url;
                        link.download = `${tenant.slug}-export.json`;
                        link.click();
                        URL.revokeObjectURL(url);
                      })
                      .catch((err: unknown) => setError(err instanceof Error ? err.message : 'Unable to export tenant'));
                  }}
                >
                  Export
                </button>
                <button
                  type="button"
                  onClick={() => {
                    request(`/platform/tenants/${tenant.id}/offboard`, { method: 'POST' })
                      .then(() => reload())
                      .catch((err: unknown) => setError(err instanceof Error ? err.message : 'Unable to offboard tenant'));
                  }}
                >
                  Offboard
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <button
        type="button"
        onClick={() => {
          localStorage.removeItem('nova_act_as_tenant');
        }}
      >
        Return to home tenant
      </button>
    </div>
  );
}
