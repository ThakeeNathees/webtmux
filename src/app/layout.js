import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/700.css';
import './globals.css';
import { TooltipProvider } from '@/components/ui/tooltip';
import { readTheme } from '@/lib/settings';

export const metadata = {
  title: 'webtmux',
  // Chrome picks the last icon, so the SVG goes last; the .ico is the fallback for browsers without SVG icons.
  icons: { icon: [{ url: '/favicon.ico', sizes: '48x48' }, { url: '/favicon.svg', type: 'image/svg+xml' }] },
};

export const viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  interactiveWidget: 'resizes-content', // Android: the keyboard shrinks the page instead of covering it
};

// Rendered per request, so the first paint already uses the saved theme (no flash on load).
export const dynamic = 'force-dynamic';

export default function RootLayout({ children }) {
  return (
    // Browser extensions add attributes to <html>/<body> before hydration; ignore those mismatches.
    <html lang="en" data-theme={readTheme()} suppressHydrationWarning>
      <body suppressHydrationWarning>
        <TooltipProvider delayDuration={400}>{children}</TooltipProvider>
      </body>
    </html>
  );
}
