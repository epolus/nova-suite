/* SPDX-License-Identifier: AGPL-3.0-only */
import { useEffect, useRef, useState } from 'react';
import { attachments } from '../api/client';

const ATTACHMENT_REF = /!\[[^\]]*]\(attachment:([^)]+)\)|\[[^\]]+]\(attachment:([^)]+)\)/g;

export function attachmentIdsFromMarkdown(content: string): string[] {
  const ids = new Set<string>();
  for (const match of content.matchAll(ATTACHMENT_REF)) {
    const id = match[1] || match[2];
    if (id) ids.add(id);
  }
  return [...ids].sort();
}

/**
 * Object URLs for markdown `attachment:` references.
 * Reloads only when the set of ids changes, and revokes URLs that leave the set or unmount.
 */
export function useAttachmentObjectUrls(content: string): Record<string, string> {
  const idsKey = attachmentIdsFromMarkdown(content).join(',');
  const [urls, setUrls] = useState<Record<string, string>>({});
  const urlsRef = useRef(urls);
  useEffect(() => {
    urlsRef.current = urls;
  }, [urls]);

  useEffect(() => {
    let cancelled = false;
    const ids = idsKey ? idsKey.split(',') : [];
    const current = urlsRef.current;
    const missing = ids.filter((id) => !current[id]);
    const stale = Object.keys(current).filter((id) => !ids.includes(id));
    if (stale.length > 0) {
      for (const id of stale) {
        const url = current[id];
        if (url) URL.revokeObjectURL(url);
      }
      setUrls((prev) => {
        const next = { ...prev };
        for (const id of stale) delete next[id];
        return next;
      });
    }
    if (missing.length === 0) return () => { cancelled = true; };

    void Promise.all(missing.map(async (id) => {
      try {
        return { id, url: await attachments.previewUrl(id) };
      } catch {
        return null;
      }
    })).then((pairs) => {
      const loaded = pairs.filter((pair): pair is { id: string; url: string } => pair !== null);
      if (cancelled) {
        for (const pair of loaded) URL.revokeObjectURL(pair.url);
        return;
      }
      setUrls((prev) => {
        const next = { ...prev };
        for (const pair of loaded) {
          const previous = next[pair.id];
          if (previous && previous !== pair.url) URL.revokeObjectURL(previous);
          next[pair.id] = pair.url;
        }
        return next;
      });
    });

    return () => { cancelled = true; };
  }, [idsKey]);

  useEffect(() => () => {
    for (const url of Object.values(urlsRef.current)) URL.revokeObjectURL(url);
  }, []);

  return urls;
}
