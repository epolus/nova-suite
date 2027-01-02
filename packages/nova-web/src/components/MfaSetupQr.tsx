/* SPDX-License-Identifier: AGPL-3.0-only */
import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

export default function MfaSetupQr({ otpauthUrl, alt }: { otpauthUrl: string; alt: string }) {
  const [result, setResult] = useState<{ url: string; src: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (!otpauthUrl) return undefined;
    void QRCode.toDataURL(otpauthUrl, {
      errorCorrectionLevel: 'M',
      margin: 1,
      width: 192,
      color: { dark: '#111827', light: '#ffffff' },
    })
      .then((src) => {
        if (!cancelled) setResult({ url: otpauthUrl, src });
      })
      .catch(() => {
        if (!cancelled) setResult(null);
      });
    return () => {
      cancelled = true;
    };
  }, [otpauthUrl]);

  const src = result?.url === otpauthUrl ? result.src : '';
  if (!src) return null;

  return (
    <img
      src={src}
      alt={alt}
      width={192}
      height={192}
      className="mx-auto rounded-lg border border-gray-200 bg-white p-2"
    />
  );
}
