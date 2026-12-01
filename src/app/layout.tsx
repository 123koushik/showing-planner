import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Showing Day Planner',
  description: 'Pick the best day and time for a showing or open house in the GTA, based on the weather.',
};

export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#14213d' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-CA">
      <body>{children}</body>
    </html>
  );
}
