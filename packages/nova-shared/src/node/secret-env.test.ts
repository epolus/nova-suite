/* SPDX-License-Identifier: AGPL-3.0-only */
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { envSecret } from './secret-env';

const original = process.env.NOVA_TEST_SECRET;
const originalFile = process.env.NOVA_TEST_SECRET_FILE;

afterEach(() => {
  if (original === undefined) delete process.env.NOVA_TEST_SECRET;
  else process.env.NOVA_TEST_SECRET = original;
  if (originalFile === undefined) delete process.env.NOVA_TEST_SECRET_FILE;
  else process.env.NOVA_TEST_SECRET_FILE = originalFile;
});

describe('envSecret', () => {
  it('prefers a mounted secret file over the environment value', () => {
    const dir = mkdtempSync(join(tmpdir(), 'nova-secret-'));
    const file = join(dir, 'secret');
    writeFileSync(file, 'from-file\n');
    process.env.NOVA_TEST_SECRET = 'from-env';
    process.env.NOVA_TEST_SECRET_FILE = file;
    expect(envSecret('NOVA_TEST_SECRET')).toBe('from-file');
  });
});
