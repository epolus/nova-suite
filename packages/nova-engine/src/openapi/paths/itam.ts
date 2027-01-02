/* SPDX-License-Identifier: AGPL-3.0-only */
import type { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi';
import { z } from 'zod';
import { jsonBody, registerOp, uuidParam } from '../helpers';

const supplierBody = z.object({
  name: z.string().min(1).optional(),
  contact_email: z.string().nullable().optional(),
  phone: z.string().nullable().optional(),
  website: z.string().nullable().optional(),
  notes: z.string().nullable().optional(),
  is_active: z.boolean().optional(),
}).loose();

const contractBody = z.object({
  supplier_id: z.string().uuid().optional(),
  number: z.string().optional(),
  name: z.string().optional(),
  contract_type: z.string().optional(),
  status: z.string().optional(),
  start_date: z.string().nullable().optional(),
  end_date: z.string().nullable().optional(),
  cost: z.number().nullable().optional(),
  currency: z.string().optional(),
  notes: z.string().nullable().optional(),
}).loose();

const entitlementBody = z.object({
  product_id: z.string().uuid().optional(),
  product_name: z.string().optional(),
  contract_id: z.string().uuid().nullable().optional(),
  license_type: z.string().optional(),
  seats_purchased: z.number().int().optional(),
  expires_at: z.string().nullable().optional(),
  notes: z.string().nullable().optional(),
}).loose();

export function registerItamPaths(registry: OpenAPIRegistry): void {
  registerOp(registry, 'get', '/itam/suppliers', 'ITAM', 'List suppliers', {
    200: { description: 'Suppliers' },
  });
  registerOp(registry, 'post', '/itam/suppliers', 'ITAM', 'Create a supplier', {
    201: { description: 'Supplier created' },
  }, jsonBody(supplierBody));
  registerOp(registry, 'get', '/itam/suppliers/{id}', 'ITAM', 'Get a supplier', {
    200: { description: 'Supplier' },
    404: { description: 'Not found' },
  }, { params: uuidParam });
  registerOp(registry, 'patch', '/itam/suppliers/{id}', 'ITAM', 'Update a supplier', {
    200: { description: 'Supplier updated' },
  }, { params: uuidParam, ...jsonBody(supplierBody) });

  registerOp(registry, 'get', '/itam/contracts', 'ITAM', 'List supplier contracts', {
    200: { description: 'Contracts' },
  });
  registerOp(registry, 'post', '/itam/contracts', 'ITAM', 'Create a supplier contract', {
    201: { description: 'Contract created' },
  }, jsonBody(contractBody));
  registerOp(registry, 'get', '/itam/contracts/{id}', 'ITAM', 'Get a supplier contract', {
    200: { description: 'Contract' },
    404: { description: 'Not found' },
  }, { params: uuidParam });
  registerOp(registry, 'patch', '/itam/contracts/{id}', 'ITAM', 'Update a supplier contract', {
    200: { description: 'Contract updated' },
  }, { params: uuidParam, ...jsonBody(contractBody) });

  registerOp(registry, 'get', '/itam/products', 'ITAM', 'List software products', {
    200: { description: 'Products' },
  });
  registerOp(registry, 'post', '/itam/products', 'ITAM', 'Create a software product', {
    201: { description: 'Product created' },
  }, jsonBody(z.object({ name: z.string().min(1) }).loose()));

  registerOp(registry, 'get', '/itam/entitlements', 'ITAM', 'List software entitlements', {
    200: { description: 'Entitlements' },
  });
  registerOp(registry, 'post', '/itam/entitlements', 'ITAM', 'Create a software entitlement', {
    201: { description: 'Entitlement created' },
  }, jsonBody(entitlementBody));
  registerOp(registry, 'get', '/itam/entitlements/{id}', 'ITAM', 'Get a software entitlement', {
    200: { description: 'Entitlement' },
    404: { description: 'Not found' },
  }, { params: uuidParam });
  registerOp(registry, 'patch', '/itam/entitlements/{id}', 'ITAM', 'Update a software entitlement', {
    200: { description: 'Entitlement updated' },
  }, { params: uuidParam, ...jsonBody(entitlementBody) });
  registerOp(registry, 'post', '/itam/entitlements/{id}/assign', 'ITAM', 'Assign a software seat', {
    201: { description: 'Seat assigned' },
  }, { params: uuidParam, ...jsonBody(z.object({
    user_id: z.string().uuid().optional(),
    asset_id: z.string().uuid().optional(),
  }).loose()) });
  registerOp(registry, 'post', '/itam/entitlements/{id}/unassign', 'ITAM', 'Unassign a software seat', {
    200: { description: 'Seat released' },
  }, { params: uuidParam, ...jsonBody(z.object({ assignment_id: z.string().uuid() }).loose()) });
}
