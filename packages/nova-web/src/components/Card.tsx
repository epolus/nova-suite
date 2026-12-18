/* SPDX-License-Identifier: AGPL-3.0-only */
import type { ReactNode } from 'react';

interface Props {
  children: ReactNode;
  className?: string;
  padding?: boolean;
}

export default function Card({ children, className = '', padding = true }: Props) {
  return (
    <div className={`bg-card text-card-foreground rounded-xl shadow-xs border border-border ${padding ? 'p-6' : ''} ${className}`}>
      {children}
    </div>
  );
}
