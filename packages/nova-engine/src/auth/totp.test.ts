/* SPDX-License-Identifier: AGPL-3.0-only */
import { describe, expect, it } from 'vitest';
import { base32Encode, generateTotpSecret, totpAt, verifyTotp } from './totp';

describe('TOTP', () => {
  it('matches the RFC 6238 SHA1 vector truncated to 6 digits', () => {
    const secret = base32Encode(Buffer.from('12345678901234567890'));
    expect(totpAt(secret, 59)).toBe('287082');
    expect(verifyTotp(secret, '287082', { nowSeconds: 59 })).toBe(true);
    expect(verifyTotp(secret, '000000', { nowSeconds: 59 })).toBe(false);
  });

  it('accepts a code from the previous 30-second window', () => {
    const secret = generateTotpSecret();
    const now = 1_700_000_000;
    const previous = totpAt(secret, now - 30);
    expect(verifyTotp(secret, previous, { nowSeconds: now, window: 1 })).toBe(true);
  });
});
