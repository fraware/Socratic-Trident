'use client';

import type { ReactNode } from 'react';

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <title>Socratic Trident</title>
      </head>
      <body>{children}</body>
    </html>
  );
}


