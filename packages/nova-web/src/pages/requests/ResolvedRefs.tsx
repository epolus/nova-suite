/* SPDX-License-Identifier: AGPL-3.0-only */
import { useState, useEffect } from 'react';
import { Link } from 'react-router';
import { useTranslations } from 'use-intl';
import { cmdb, auth, catalog } from '../../api/client';

export function ResolvedCmdbRef({ ciId }: { ciId: string }) {
  const [label, setLabel] = useState<string>(ciId);
  useEffect(() => {
    cmdb.item(ciId).then((ci) => {
      setLabel(ci.name || ciId);
    }).catch(() => {});
  }, [ciId]);
  return (
    <Link to={`/cmdb/${ciId}`} className="text-primary hover:text-primary/80 hover:underline">
      {label}
    </Link>
  );
}

export function ResolvedUserRef({ userId }: { userId: string }) {
  const [label, setLabel] = useState<string>(userId);
  useEffect(() => {
    auth.users().then((res) => {
      const u = res.users.find((row) => row.id === userId);
      if (u) setLabel(u.display_name || u.email);
    }).catch(() => {});
  }, [userId]);
  return <span>{label}</span>;
}

export function ResolvedLocationRef({ locationId }: { locationId: string }) {
  const [label, setLabel] = useState<string>(locationId);
  useEffect(() => {
    catalog.locations().then((res) => {
      const loc = res.locations.find((row) => row.id === locationId);
      if (loc) setLabel(loc.name);
    }).catch(() => {});
  }, [locationId]);
  return <span>{label}</span>;
}

export function ResolvedCostCenterRef({ costCenterId }: { costCenterId: string }) {
  const [label, setLabel] = useState<string>(costCenterId);
  useEffect(() => {
    catalog.costCenters().then((res) => {
      const center = res.cost_centers.find((row) => row.id === costCenterId);
      if (center) setLabel(`${center.code} — ${center.name}`);
    }).catch(() => {});
  }, [costCenterId]);
  return <span>{label}</span>;
}

export function FormFieldValue({
  type,
  value,
  optionLabels,
}: {
  type?: string;
  value: unknown;
  optionLabels?: Record<string, string>;
}) {
  const tStates = useTranslations('common.states');
  if (type === 'cmdb_ref' && value) return <ResolvedCmdbRef ciId={String(value)} />;
  if (type === 'user_ref' && value) return <ResolvedUserRef userId={String(value)} />;
  if (type === 'location_ref' && value) return <ResolvedLocationRef locationId={String(value)} />;
  if (type === 'cost_center_ref' && value) return <ResolvedCostCenterRef costCenterId={String(value)} />;
  if (type === 'checkbox') return <>{String(value) === 'true' ? tStates('yes') : tStates('no')}</>;
  if (optionLabels) {
    if (Array.isArray(value)) {
      return <>{value.map((entry) => optionLabels[String(entry)] || String(entry)).join(', ')}</>;
    }
    if (typeof value === 'string' && optionLabels[value]) return <>{optionLabels[value]}</>;
  }
  return <>{String(value)}</>;
}
