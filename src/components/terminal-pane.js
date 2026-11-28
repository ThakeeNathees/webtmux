'use client';

import { useEffect, useRef } from 'react';
import { SquareTerminal, X } from 'lucide-react';
import '@xterm/xterm/css/xterm.css';
import { Button } from '@/components/ui/button';
import { TERMINAL_FONT, loadTerminalFont, terminalTheme } from '@/lib/terminal-theme';

const FONT_SIZE = 13;

export default function TerminalPane({ session, onClose, onExit }) {
  const screenRef = useRef(null);
  const onExitRef = useRef(onExit);
  onExitRef.current = onExit;

  useEffect(() => {
    const screen = screenRef.current;
    let gone = false;
    let term;
    let ws;
    let ro;
    let resizeOff;
    let webgl;

    (async () => {
      const [{ Terminal }, { FitAddon }, { WebLinksAddon }, { WebglAddon }] = await Promise.all([
        import('@xterm/xterm'),
        import('@xterm/addon-fit'),
        import('@xterm/addon-web-links'),
        import('@xterm/addon-webgl'),
        loadTerminalFont(FONT_SIZE),
      ]);
      if (gone || !screen) return;
      term = new Terminal({
        cursorBlink: true,
        fontFamily: TERMINAL_FONT,
        fontSize: FONT_SIZE,
        lineHeight: 1.1,
        // OSC 8 links: the visible text can differ from the target, so show the URL on hover.
        linkHandler: {
          activate: (_event, uri) => window.open(uri, '_blank', 'noopener,noreferrer'),
          hover: (_event, uri) => { screen.title = uri; },
          leave: () => { screen.removeAttribute('title'); },
        },
        theme: terminalTheme(),
      });
      const fit = new FitAddon();
      term.loadAddon(fit);
      term.loadAddon(new WebLinksAddon());
      term.open(screen);
      // WebGL joins box-drawing characters. Browsers cap live contexts (16 in Chrome) and drop the
      // oldest; on loss the terminal falls back to the DOM renderer and keeps its content.
      try {
        webgl = new WebglAddon();
        webgl.onContextLoss(() => { webgl?.dispose(); webgl = null; });
        term.loadAddon(webgl);
      } catch (_) {
        webgl = null;
      }
      fit.fit();
      const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
      ws = new WebSocket(`${proto}//${location.host}/ws?id=${session.id}`);
      ws.binaryType = 'arraybuffer';
      const sendSize = () => {
        if (ws.readyState === 1) ws.send(JSON.stringify({ t: 'resize', cols: term.cols, rows: term.rows }));
      };
      ws.addEventListener('open', () => { fit.fit(); sendSize(); });
      let exited = false;
      ws.addEventListener('message', (ev) => {
        if (gone) return;
        if (typeof ev.data === 'string') {
          const msg = JSON.parse(ev.data);
          if (msg.t === 'exit' && !exited) {
            exited = true;
            onExitRef.current(session);
          }
          return;
        }
        term.write(new Uint8Array(ev.data));
      });
      term.onData((data) => {
        if (ws.readyState === 1) ws.send(new TextEncoder().encode(data));
      });
      resizeOff = term.onResize(sendSize);
      ro = new ResizeObserver(() => {
        if (screen.clientWidth && screen.clientHeight) fit.fit();
      });
      ro.observe(screen);
    })();

    return () => {
      gone = true;
      resizeOff?.dispose();
      ro?.disconnect();
      ws?.close();
      webgl?.dispose();
      term?.dispose();
    };
  }, [session.id, session.name]);

  return (
    <section className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-lg border bg-card shadow-window">
      <header className="flex h-8 shrink-0 items-center gap-2 border-b bg-card pl-2.5 pr-1 text-xs">
        <SquareTerminal className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="truncate font-medium text-foreground/90">{session.name}</span>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="ml-auto size-6 text-muted-foreground hover:text-foreground"
          aria-label={`Close ${session.name}`}
          title="Close"
          onClick={() => onClose(session)}
        >
          <X className="size-3.5" />
        </Button>
      </header>
      <div className="min-h-0 flex-1 bg-term px-2 pt-1.5 pb-1">
        <div className="h-full w-full" ref={screenRef} />
      </div>
    </section>
  );
}
