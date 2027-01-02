/* SPDX-License-Identifier: AGPL-3.0-only */
import { describe, expect, it } from 'vitest';
import { renderReportCsv, renderReportPdf } from './export-render';

const payload = {
  report_name: 'Open problems',
  results: [
    {
      component: { title: 'Problems', type: 'table', columns: ['number', 'status'] },
      result: {
        type: 'table',
        rows: [{ _row_id: '1', number: 'PRB0001', status: 'new' }],
      },
    },
    {
      component: { title: 'Count', type: 'kpi', metric: 'count' },
      result: { type: 'kpi', metric: 'count', value: 1 },
    },
  ],
};

describe('report export renderer', () => {
  it('renders CSV sections for table and KPI widgets', () => {
    const csv = renderReportCsv(payload);
    expect(csv).toContain('report,Open problems');
    expect(csv).toContain('widget,Problems');
    expect(csv).toContain('number,status');
    expect(csv).toContain('PRB0001,new');
    expect(csv).toContain('count,1');
  });

  it('renders a PDF document with a catalog and page', () => {
    const pdf = renderReportPdf(payload).toString('latin1');
    expect(pdf.startsWith('%PDF-1.4')).toBe(true);
    expect(pdf).toContain('/Type /Catalog');
    expect(pdf).toContain('/Type /Page');
    expect(pdf).toContain('Open problems');
    expect(pdf).toContain('%%EOF');
  });

  it('draws bar and pie charts in PDF exports', () => {
    const pdf = renderReportPdf({
      report_name: 'Open incidents by priority',
      results: [
        {
          component: { title: 'New pie chart', type: 'pie_chart' },
          result: {
            type: 'pie_chart',
            points: [
              { label: 'Network', value: 7 },
              { label: 'Software', value: 5 },
              { label: 'Hardware', value: 2 },
            ],
          },
        },
        {
          component: { title: 'New bar chart', type: 'bar_chart' },
          result: {
            type: 'bar_chart',
            points: [
              { label: 'in_progress', value: 4 },
              { label: 'closed', value: 3 },
            ],
          },
        },
      ],
    }).toString('latin1');

    expect(pdf).toContain('New pie chart');
    expect(pdf).toContain('New bar chart');
    expect(pdf).toContain('Network');
    expect(pdf).toContain('in_progress');
    expect(pdf).toMatch(/ re f/);
    expect(pdf).toMatch(/ c\n/);
    expect(pdf).not.toContain('label | value');
  });
});
