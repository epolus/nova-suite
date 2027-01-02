/* SPDX-License-Identifier: AGPL-3.0-only */
import { request, requestBlob } from '../http';
import { downloadBlob } from '../../utils/download';
import type { ReportActivityEvent, ReportComponentConfig, ReportComponentResult, ReportDefinitionDetail, ReportDefinitionSummary, ReportDefinitionUpsertPayload, ReportExport, ReportExportFormat } from '../types';

export const reports = {
  kpis: () => request<{
    incidents: {
      open_count: number;
      sla_breached: number;
      mttr_hours: number | null;
      response_met: number;
      response_breached: number;
      resolution_met: number;
      resolution_breached: number;
      response_attainment: number | null;
      resolution_attainment: number | null;
      pause_adjusted_mttr_hours: number | null;
    };
    changes: {
      closed_count: number;
      successful_count: number;
      failed_count: number;
      downtime_variance_minutes: number | null;
      success_rate: number | null;
    };
    requests: { open_count: number; backlog_age_hours: number | null };
    problems: { open_count: number };
  }>('/reports/kpis'),
  listDefinitions: () => request<{ reports: ReportDefinitionSummary[] }>('/reports/definitions'),
  getDefinition: (id: string) => request<{ report: ReportDefinitionDetail; can_edit: boolean }>(`/reports/definitions/${id}`),
  createDefinition: (body: ReportDefinitionUpsertPayload) =>
    request<{ report: ReportDefinitionDetail }>('/reports/definitions', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateDefinition: (id: string, body: Partial<ReportDefinitionUpsertPayload>) =>
    request<{ report: ReportDefinitionDetail }>(`/reports/definitions/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  deleteDefinition: (id: string) =>
    request<void>(`/reports/definitions/${id}`, { method: 'DELETE' }),
  previewComponent: (component: ReportComponentConfig) =>
    request<{ preview: ReportComponentResult }>('/reports/preview', {
      method: 'POST',
      body: JSON.stringify({ component }),
    }),
  runDefinition: (id: string) =>
    request<{ report: { id: string; name: string; description: string | null; layout: Record<string, unknown> }; results: Array<{ component: ReportComponentConfig; result: ReportComponentResult }> }>(
      `/reports/definitions/${id}/run`,
      { method: 'POST', body: JSON.stringify({}) },
    ),
  activity: (params: { report_definition_id?: string; limit?: number } = {}) => {
    const qs = new URLSearchParams();
    if (params.report_definition_id) qs.set('report_definition_id', params.report_definition_id);
    if (params.limit !== undefined) qs.set('limit', String(params.limit));
    return request<{ events: ReportActivityEvent[] }>(`/reports/activity${qs.size ? `?${qs}` : ''}`);
  },
  createExport: (report_key: 'incidents.sla' | 'changes.success', format: ReportExportFormat = 'csv') =>
    request<{ export: ReportExport }>('/reports/exports', {
      method: 'POST',
      body: JSON.stringify({ report_key, format }),
    }),
  createDefinitionExport: (report_definition_id: string, format: ReportExportFormat = 'csv') =>
    request<{ export: ReportExport }>('/reports/exports', {
      method: 'POST',
      body: JSON.stringify({ report_definition_id, format }),
    }),
  listExports: () => request<{ exports: ReportExport[] }>('/reports/exports'),
  downloadExport: async (id: string, format: ReportExportFormat, fileName: string) => {
    downloadBlob(await requestBlob(`/reports/exports/${id}/download?format=${format}`), fileName);
  },
};
