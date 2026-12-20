/* SPDX-License-Identifier: AGPL-3.0-only */
import { describe, expect, it } from 'vitest';
import {
  buildCatalogIncidentText,
  catalogIncidentTemplateVars,
  formatCatalogVariablesBlock,
  incidentOverridesFromCatalogForm,
  interpolateCatalogTemplate,
} from './catalog-incident-vars';

const ctx = {
  requestId: 'req-1',
  requestNumber: 'REQ0001014',
  notes: 'Please enable FSSO',
  priority: 'high',
  itemName: 'FSSO Anfrage',
  formData: { ydsdas: 'cc-1', details: 'VPN drops after login' },
  displayValues: { ydsdas: 'CC-100 Finance', details: 'VPN drops after login' },
  fields: [
    { name: 'ydsdas', label: 'Cost center', type: 'cost_center_ref' },
    { name: 'details', label: 'Details', type: 'textarea' },
  ],
};

describe('catalog incident variables', () => {
  it('interpolates request form variables into template text', () => {
    const vars = catalogIncidentTemplateVars(ctx);
    expect(interpolateCatalogTemplate(
      'FSSO for {{request.form_data.ydsdas}} ({{request.number}})',
      vars,
    )).toBe('FSSO for CC-100 Finance (REQ0001014)');
    expect(interpolateCatalogTemplate('{{ydsdas}} / {{variables.details}}', vars))
      .toBe('CC-100 Finance / VPN drops after login');
  });

  it('maps named request fields and cmdb references onto incident fields', () => {
    expect(incidentOverridesFromCatalogForm(
      [{ name: 'affected_ci', type: 'cmdb_ref' }],
      {
        impact: 'High',
        urgency: 'low',
        details: 'Laptop will not boot',
        affected_ci: '0273ee48-1096-4137-94e2-807f9bc9d878',
      },
      { details: 'Laptop will not boot' },
    )).toEqual({
      description: 'Laptop will not boot',
      impact: 'high',
      urgency: 'low',
      configurationItemId: '0273ee48-1096-4137-94e2-807f9bc9d878',
    });
  });

  it('copies submitted variables into the incident description', () => {
    const vars = catalogIncidentTemplateVars(ctx);
    const text = buildCatalogIncidentText({
      templateTitle: 'VPN unavailable',
      templateDescription: 'Caller cannot connect. Cost center {{ydsdas}}.',
      itemName: ctx.itemName,
      vars,
      overrides: {},
      variablesBlock: formatCatalogVariablesBlock(ctx),
    });
    expect(text.title).toBe('VPN unavailable');
    expect(text.description).toContain('Caller cannot connect. Cost center CC-100 Finance.');
    expect(text.description).toContain('Cost center: CC-100 Finance');
    expect(text.description).toContain('Details: VPN drops after login');
    expect(text.description).toContain('Notes: Please enable FSSO');
  });
});
