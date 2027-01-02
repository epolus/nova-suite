/* SPDX-License-Identifier: AGPL-3.0-only */

export type ReportExportFormat = 'json' | 'csv' | 'pdf';

type ExportResult = {
  component?: Record<string, unknown>;
  result?: Record<string, unknown>;
};

type ChartPoint = { label: string; value: number };

type ReportSection =
  | { kind: 'table'; title: string; headers: string[]; rows: string[][] }
  | { kind: 'kpi'; title: string; metric: string; value: string }
  | { kind: 'chart'; title: string; type: 'bar_chart' | 'pie_chart'; points: ChartPoint[] };

const CHART_COLORS: Array<[number, number, number]> = [
  [0.23, 0.51, 0.96],
  [0.16, 0.71, 0.45],
  [0.96, 0.62, 0.07],
  [0.86, 0.27, 0.27],
  [0.55, 0.36, 0.96],
  [0.20, 0.66, 0.72],
  [0.93, 0.45, 0.18],
  [0.40, 0.45, 0.55],
];

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function cellText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

function csvEscape(value: unknown): string {
  const text = cellText(value);
  if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

function csvRow(values: unknown[]): string {
  return values.map(csvEscape).join(',');
}

function sanitizeFilename(name: string): string {
  const cleaned = name.replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^_+|_+$/g, '');
  return cleaned.slice(0, 80) || 'report';
}

export function exportFilename(reportName: string, format: ReportExportFormat): string {
  const stamp = new Date().toISOString().slice(0, 10);
  return `${sanitizeFilename(reportName)}-${stamp}.${format === 'json' ? 'json' : format}`;
}

function chartPoints(result: Record<string, unknown>): ChartPoint[] {
  const points = Array.isArray(result.points) ? result.points as Array<Record<string, unknown>> : [];
  return points.map((point) => ({
    label: cellText(point.label) || '(empty)',
    value: Number(point.value) || 0,
  }));
}

function sectionsFromPayload(payload: unknown): { title: string; sections: ReportSection[] } {
  const root = asRecord(payload) || {};
  const title = typeof root.report_name === 'string' && root.report_name.trim()
    ? root.report_name.trim()
    : 'Report';

  if (Array.isArray(root.rows)) {
    const rows = root.rows as Array<Record<string, unknown>>;
    const headers = rows[0] ? Object.keys(rows[0]) : ['value'];
    return {
      title,
      sections: [{
        kind: 'table',
        title: 'Rows',
        headers,
        rows: rows.map((row) => headers.map((header) => cellText(row[header]))),
      }],
    };
  }

  const results = Array.isArray(root.results) ? root.results as ExportResult[] : [];
  const sections: ReportSection[] = [];
  results.forEach((entry, index) => {
    const component = asRecord(entry.component) || {};
    const result = asRecord(entry.result) || {};
    const widgetTitle = typeof component.title === 'string' && component.title.trim()
      ? component.title.trim()
      : `Widget ${index + 1}`;
    const type = String(result.type || component.type || '');

    if (type === 'table') {
      const rows = Array.isArray(result.rows) ? result.rows as Array<Record<string, unknown>> : [];
      const columns = Array.isArray(component.columns)
        ? component.columns.map((col) => String(col))
        : (rows[0] ? Object.keys(rows[0]).filter((key) => key !== '_row_id') : []);
      sections.push({
        kind: 'table',
        title: widgetTitle,
        headers: columns,
        rows: rows.map((row) => columns.map((column) => cellText(row[column]))),
      });
      return;
    }

    if (type === 'kpi') {
      sections.push({
        kind: 'kpi',
        title: widgetTitle,
        metric: cellText(result.metric || component.metric || 'count'),
        value: cellText(result.value),
      });
      return;
    }

    sections.push({
      kind: 'chart',
      title: widgetTitle,
      type: type === 'pie_chart' ? 'pie_chart' : 'bar_chart',
      points: chartPoints(result),
    });
  });

  return { title, sections };
}

export function renderReportCsv(payload: unknown): string {
  const { title, sections } = sectionsFromPayload(payload);
  const lines = [csvRow(['report', title])];
  sections.forEach((section) => {
    lines.push('');
    lines.push(csvRow(['widget', section.title]));
    if (section.kind === 'table') {
      lines.push(csvRow(section.headers));
      section.rows.forEach((row) => lines.push(csvRow(row)));
      return;
    }
    if (section.kind === 'kpi') {
      lines.push(csvRow(['metric', 'value']));
      lines.push(csvRow([section.metric, section.value]));
      return;
    }
    lines.push(csvRow(['label', 'value']));
    section.points.forEach((point) => lines.push(csvRow([point.label, point.value])));
  });
  return `${lines.join('\n')}\n`;
}

function winAnsi(text: string): string {
  return text
    .replace(/[–—]/g, '-')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/€/g, 'EUR')
    .split('')
    .map((ch) => {
      const code = ch.charCodeAt(0);
      if (code === 9 || code === 10 || code === 13) return ' ';
      if (code >= 32 && code <= 126) return ch;
      if (code >= 160 && code <= 255) return ch;
      return '?';
    })
    .join('');
}

function pdfEscape(text: string): string {
  return winAnsi(text).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function wrapLine(text: string, width: number): string[] {
  const source = winAnsi(text);
  if (source.length <= width) return [source];
  const lines: string[] = [];
  let remaining = source;
  while (remaining.length > width) {
    let split = remaining.lastIndexOf(' ', width);
    if (split < Math.floor(width / 2)) split = width;
    lines.push(remaining.slice(0, split));
    remaining = remaining.slice(split).trimStart();
  }
  if (remaining) lines.push(remaining);
  return lines;
}

function rgb(color: [number, number, number]): string {
  return color.map((channel) => channel.toFixed(3)).join(' ');
}

function truncate(text: string, max: number): string {
  const source = winAnsi(text);
  return source.length <= max ? source : `${source.slice(0, Math.max(1, max - 1))}…`.replace('…', '.');
}

function appendArc(
  ops: string[],
  cx: number,
  cy: number,
  radius: number,
  start: number,
  end: number,
): void {
  const sweep = end - start;
  const steps = Math.max(1, Math.ceil(Math.abs(sweep) / (Math.PI / 2)));
  const delta = sweep / steps;
  for (let i = 0; i < steps; i += 1) {
    const a0 = start + (delta * i);
    const a1 = a0 + delta;
    const kappa = (4 / 3) * Math.tan(delta / 4);
    const x0 = cx + (radius * Math.cos(a0));
    const y0 = cy + (radius * Math.sin(a0));
    const x1 = cx + (radius * Math.cos(a1));
    const y1 = cy + (radius * Math.sin(a1));
    const c1x = x0 - (kappa * radius * Math.sin(a0));
    const c1y = y0 + (kappa * radius * Math.cos(a0));
    const c2x = x1 + (kappa * radius * Math.sin(a1));
    const c2y = y1 - (kappa * radius * Math.cos(a1));
    ops.push(`${c1x.toFixed(2)} ${c1y.toFixed(2)} ${c2x.toFixed(2)} ${c2y.toFixed(2)} ${x1.toFixed(2)} ${y1.toFixed(2)} c`);
  }
}

export function renderReportPdf(payload: unknown): Buffer {
  const { title, sections } = sectionsFromPayload(payload);
  const pageWidth = 612;
  const pageHeight = 792;
  const margin = 40;
  const contentWidth = pageWidth - (margin * 2);
  const lineHeight = 14;
  const maxChars = 92;
  const pages: string[][] = [[]];
  let y = pageHeight - margin;

  const current = () => pages[pages.length - 1]!;

  const ensureRoom = (needed: number) => {
    if (y - needed < margin) {
      pages.push([]);
      y = pageHeight - margin;
    }
  };

  const write = (text: string, size = 10, x = margin) => {
    wrapLine(text, maxChars).forEach((line) => {
      ensureRoom(lineHeight);
      current().push(`0 0 0 rg BT /F1 ${size} Tf ${x} ${y} Td (${pdfEscape(line)}) Tj ET`);
      y -= lineHeight;
    });
  };

  const drawBarChart = (points: ChartPoint[]) => {
    const rowH = 18;
    const labelW = 118;
    const valueW = 42;
    const barMaxW = contentWidth - labelW - valueW - 10;
    const height = Math.max(points.length, 1) * rowH + 8;
    ensureRoom(height);
    const max = Math.max(...points.map((point) => point.value), 1);
    points.forEach((point, index) => {
      const rowTop = y - (index * rowH);
      const barY = rowTop - 13;
      const barW = Math.max(1, (point.value / max) * barMaxW);
      const color = CHART_COLORS[index % CHART_COLORS.length]!;
      current().push(`0 0 0 rg BT /F1 9 Tf ${margin} ${barY + 2} Td (${pdfEscape(truncate(point.label, 20))}) Tj ET`);
      current().push(`${rgb(color)} rg ${margin + labelW} ${barY} ${barW.toFixed(2)} 12 re f`);
      current().push(`0 0 0 rg BT /F1 9 Tf ${margin + labelW + barMaxW + 8} ${barY + 2} Td (${pdfEscape(String(point.value))}) Tj ET`);
    });
    y -= height;
  };

  const drawPieChart = (points: ChartPoint[]) => {
    const legendRows = Math.max(points.length, 1);
    const height = Math.max(168, (legendRows * 16) + 12);
    ensureRoom(height);
    const total = points.reduce((sum, point) => sum + point.value, 0);
    const cx = margin + 78;
    const cy = y - 84;
    const radius = 62;
    if (total <= 0) {
      write('(no chart data)', 9);
      return;
    }

    let angle = Math.PI / 2;
    points.forEach((point, index) => {
      const sweep = (point.value / total) * Math.PI * 2;
      if (sweep <= 0) return;
      const color = CHART_COLORS[index % CHART_COLORS.length]!;
      const ops = [`${rgb(color)} rg`, `${cx.toFixed(2)} ${cy.toFixed(2)} m`];
      const startX = cx + (radius * Math.cos(angle));
      const startY = cy + (radius * Math.sin(angle));
      ops.push(`${startX.toFixed(2)} ${startY.toFixed(2)} l`);
      appendArc(ops, cx, cy, radius, angle, angle - sweep);
      ops.push('h f');
      current().push(ops.join('\n'));
      angle -= sweep;
    });

    points.forEach((point, index) => {
      const color = CHART_COLORS[index % CHART_COLORS.length]!;
      const legendY = y - 18 - (index * 16);
      const pct = ((point.value / total) * 100).toFixed(0);
      current().push(`${rgb(color)} rg ${margin + 168} ${legendY} 10 10 re f`);
      current().push(
        `0 0 0 rg BT /F1 9 Tf ${margin + 184} ${legendY + 1} Td (${pdfEscape(`${truncate(point.label, 28)}  ${point.value} (${pct}%)`)}) Tj ET`,
      );
    });
    y -= height;
  };

  write(title, 16);
  y -= 6;
  sections.forEach((section) => {
    write(section.title, 12);
    if (section.kind === 'kpi') {
      ensureRoom(28);
      current().push(`0 0 0 rg BT /F1 22 Tf ${margin} ${y - 8} Td (${pdfEscape(section.value || '0')}) Tj ET`);
      y -= 26;
      write(section.metric, 9);
      y -= 8;
      return;
    }
    if (section.kind === 'chart') {
      if (section.points.length === 0) {
        write('(no chart data)', 9);
      } else if (section.type === 'pie_chart') {
        drawPieChart(section.points);
      } else {
        drawBarChart(section.points);
      }
      y -= 10;
      return;
    }
    write(section.headers.join(' | '), 9);
    if (section.rows.length === 0) write('(no rows)', 9);
    section.rows.forEach((row) => write(row.join(' | '), 9));
    y -= 8;
  });

  const objects: string[] = [];
  const add = (body: string) => {
    objects.push(body);
    return objects.length;
  };

  const fontId = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const pageIds: number[] = [];
  pages.forEach((ops) => {
    const stream = ops.join('\n');
    const contentId = add(`<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream`);
    const pageId = add(
      `<< /Type /Page /Parent PAGES /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Contents ${contentId} 0 R /Resources << /Font << /F1 ${fontId} 0 R >> >> >>`,
    );
    pageIds.push(pageId);
  });
  const pagesId = add(`<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`);
  const catalogId = add(`<< /Type /Catalog /Pages ${pagesId} 0 R >>`);

  const resolved = objects.map((body) => body.replace('/Parent PAGES', `/Parent ${pagesId} 0 R`));
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  resolved.forEach((body, index) => {
    offsets.push(Buffer.byteLength(pdf, 'latin1'));
    pdf += `${index + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xrefStart = Buffer.byteLength(pdf, 'latin1');
  pdf += `xref\n0 ${resolved.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i <= resolved.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${resolved.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}

export function contentTypeForFormat(format: ReportExportFormat): string {
  if (format === 'csv') return 'text/csv; charset=utf-8';
  if (format === 'pdf') return 'application/pdf';
  return 'application/json; charset=utf-8';
}

export function renderExportBody(payload: unknown, format: ReportExportFormat): Buffer {
  if (format === 'csv') return Buffer.from(renderReportCsv(payload), 'utf8');
  if (format === 'pdf') return renderReportPdf(payload);
  return Buffer.from(`${JSON.stringify(payload, null, 2)}\n`, 'utf8');
}
