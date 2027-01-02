/* SPDX-License-Identifier: AGPL-3.0-only */
import { render, screen, waitFor } from '@testing-library/react';
import MfaSetupQr from './MfaSetupQr';

vi.mock('qrcode', () => ({
  default: {
    toDataURL: vi.fn(async () => 'data:image/png;base64,abc'),
  },
}));

describe('MfaSetupQr', () => {
  it('renders a QR image for the otpauth URL', async () => {
    render(<MfaSetupQr otpauthUrl="otpauth://totp/Nova:admin@acme.local?secret=ABC" alt="Authenticator QR code" />);
    const image = await waitFor(() => screen.getByRole('img', { name: 'Authenticator QR code' }));
    expect(image).toHaveAttribute('src', expect.stringContaining('data:image/png;base64,'));
  });
});
