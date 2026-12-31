/* SPDX-License-Identifier: AGPL-3.0-only */
import { readFileSync } from 'node:fs';

/** Read `NAME`, or the contents of `NAME_FILE` when the orchestrator mounts a secret. */
export function envSecret(name: string, fallback = ''): string {
  const filePath = process.env[`${name}_FILE`];
  if (filePath) {
    return readFileSync(filePath, 'utf8').replace(/\r?\n$/, '');
  }
  const value = process.env[name];
  if (value !== undefined && value !== '') return value;
  return fallback;
}
