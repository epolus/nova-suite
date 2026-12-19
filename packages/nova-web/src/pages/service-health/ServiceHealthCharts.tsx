/* SPDX-License-Identifier: AGPL-3.0-only */
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, XAxis, YAxis } from 'recharts';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from '@/components/ui/chart';
import type { ServiceHealthItem, ServiceHealthState } from '@/api/client';

const HEALTH_FILL: Record<ServiceHealthState, string> = {
  critical: 'var(--destructive)',
  warning: 'var(--chart-4)',
  ok: 'var(--chart-2)',
};

const LOAD_FILL = {
  open: 'var(--chart-1)',
  sla: 'var(--chart-4)',
  alerts: 'var(--destructive)',
};

export default function ServiceHealthCharts({
  items,
  breakdown,
  labels,
  onSeverity,
  onService,
}: {
  items: ServiceHealthItem[];
  breakdown: Record<ServiceHealthState, number>;
  labels: {
    mix: string;
    load: string;
    empty: string;
    critical: string;
    warning: string;
    ok: string;
    open: string;
    sla: string;
    alerts: string;
  };
  onSeverity: (severity: ServiceHealthState) => void;
  onService: (id: string) => void;
}) {
  const mix = (['critical', 'warning', 'ok'] as const)
    .map((health) => ({
      key: health,
      label: labels[health],
      value: breakdown[health],
      fill: HEALTH_FILL[health],
    }))
    .filter((row) => row.value > 0);

  const load = [...items]
    .sort((a, b) => b.open_incidents - a.open_incidents || a.name.localeCompare(b.name))
    .slice(0, 8)
    .map((item) => ({
      id: item.id,
      name: item.name,
      open: item.open_incidents,
      sla: item.sla_breached,
      alerts: item.firing_alerts,
    }));

  const mixConfig = {
    critical: { label: labels.critical, color: HEALTH_FILL.critical },
    warning: { label: labels.warning, color: HEALTH_FILL.warning },
    ok: { label: labels.ok, color: HEALTH_FILL.ok },
  } satisfies ChartConfig;

  const loadConfig = {
    open: { label: labels.open, color: LOAD_FILL.open },
    sla: { label: labels.sla, color: LOAD_FILL.sla },
    alerts: { label: labels.alerts, color: LOAD_FILL.alerts },
  } satisfies ChartConfig;

  return (
    <div className="mb-4 grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-medium">{labels.mix}</CardTitle>
        </CardHeader>
        <CardContent>
          {mix.length === 0 ? (
            <p className="text-sm text-muted-foreground">{labels.empty}</p>
          ) : (
            <ChartContainer config={mixConfig} className="!aspect-auto h-52 w-full">
              <PieChart>
                <ChartTooltip content={<ChartTooltipContent nameKey="key" />} />
                <Pie
                  data={mix}
                  dataKey="value"
                  nameKey="key"
                  innerRadius="48%"
                  strokeWidth={2}
                  cursor="pointer"
                  onClick={(_entry, index) => {
                    const row = mix[index];
                    if (row) onSeverity(row.key);
                  }}
                >
                  {mix.map((row) => (
                    <Cell key={row.key} fill={row.fill} />
                  ))}
                </Pie>
              </PieChart>
            </ChartContainer>
          )}
          <div className="mt-2 flex flex-wrap gap-3 text-xs text-muted-foreground">
            {(['critical', 'warning', 'ok'] as const).map((health) => (
              <button
                key={health}
                type="button"
                className="inline-flex items-center gap-1.5"
                onClick={() => onSeverity(health)}
              >
                <span className="size-2 rounded-[2px]" style={{ backgroundColor: HEALTH_FILL[health] }} />
                {labels[health]} · {breakdown[health]}
              </button>
            ))}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-medium">{labels.load}</CardTitle>
        </CardHeader>
        <CardContent>
          {load.length === 0 ? (
            <p className="text-sm text-muted-foreground">{labels.empty}</p>
          ) : (
            <ChartContainer
              config={loadConfig}
              className="!aspect-auto w-full"
              style={{ height: Math.max(208, load.length * 36) }}
            >
              <BarChart data={load} layout="vertical" margin={{ left: 4, right: 8, top: 4, bottom: 4 }}>
                <CartesianGrid horizontal={false} />
                <XAxis type="number" allowDecimals={false} tickLine={false} axisLine={false} />
                <YAxis
                  type="category"
                  dataKey="name"
                  tickLine={false}
                  axisLine={false}
                  width={108}
                  tickFormatter={(value: string) => (value.length > 16 ? `${value.slice(0, 16)}…` : value)}
                />
                <ChartTooltip content={<ChartTooltipContent />} />
                <Bar
                  dataKey="open"
                  fill={LOAD_FILL.open}
                  radius={3}
                  cursor="pointer"
                  onClick={(entry) => {
                    const payload = entry as { id?: string; payload?: { id?: string } };
                    const id = payload.id ?? payload.payload?.id;
                    if (id) onService(id);
                  }}
                />
                <Bar dataKey="sla" fill={LOAD_FILL.sla} radius={3} />
                <Bar dataKey="alerts" fill={LOAD_FILL.alerts} radius={3} />
              </BarChart>
            </ChartContainer>
          )}
          <div className="mt-2 flex flex-wrap gap-3 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <span className="size-2 rounded-[2px]" style={{ backgroundColor: LOAD_FILL.open }} />
              {labels.open}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="size-2 rounded-[2px]" style={{ backgroundColor: LOAD_FILL.sla }} />
              {labels.sla}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="size-2 rounded-[2px]" style={{ backgroundColor: LOAD_FILL.alerts }} />
              {labels.alerts}
            </span>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
