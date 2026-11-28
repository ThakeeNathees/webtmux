'use client';

import { useEffect, useRef } from 'react';
import '@xterm/xterm/css/xterm.css';
import { TERMINAL_FONT, loadTerminalFont, terminalTheme } from '@/lib/terminal-theme';

const FONT_SIZE = 13;

// One terminal connected to one tmux session. The window chrome (title, close, drag) is the dock's tab.
// The effect depends only on the session id: renaming or moving the window never reconnects.
export default function TerminalPane({ session, panelApi, onExit }) {
  const screenRef = useRef(null);
  const onExitRef = useRef(onExit);
  onExitRef.current = onExit;
  const sessionRef = useRef(session);
  sessionRef.current = session;

  useEffect(() => {
    const screen = screenRef.current;
    let gone = false;
    let term;
    let ws;
    let ro;
    let webgl = null;
    const subs = [];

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

      // A hidden tab is detached from the page and measures as zero, so only fit when it has a size.
      const fitSafe = () => {
        if (!gone && screen.isConnected && screen.clientWidth && screen.clientHeight) fit.fit();
      };

      // WebGL joins box-drawing characters, but Chrome keeps only 16 live contexts and drops the
      // oldest. So WebGL is on only while the window is visible; otherwise, and on context loss,
      // the DOM renderer draws.
      const glOn = () => {
        if (webgl || gone) return;
        try {
          const addon = new WebglAddon();
          addon.onContextLoss(() => { if (webgl === addon) glOff(); });
          term.loadAddon(addon);
          webgl = addon;
        } catch (_) {
          webgl = null;
        }
      };
      const glOff = () => {
        const addon = webgl;
        webgl = null;
        addon?.dispose();
      };
      if (!panelApi || panelApi.isVisible) glOn();
      if (panelApi) {
        subs.push(panelApi.onDidVisibilityChange(({ isVisible }) => {
          if (isVisible) { glOn(); requestAnimationFrame(fitSafe); } else glOff();
        }));
        // Selecting a window (tab click, drop, keyboard later) sends typing to its terminal.
        subs.push(panelApi.onDidActiveChange(({ isActive }) => {
          if (isActive) requestAnimationFrame(() => { if (!gone) term.focus(); });
        }));
      }

      fitSafe();
      const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
      ws = new WebSocket(`${proto}//${location.host}/ws?id=${sessionRef.current.id}`);
      ws.binaryType = 'arraybuffer';
      const sendSize = () => {
        if (ws.readyState === 1) ws.send(JSON.stringify({ t: 'resize', cols: term.cols, rows: term.rows }));
      };
      ws.addEventListener('open', () => { fitSafe(); sendSize(); });
      let exited = false;
      ws.addEventListener('message', (ev) => {
        if (gone) return;
        if (typeof ev.data === 'string') {
          const msg = JSON.parse(ev.data);
          if (msg.t === 'exit' && !exited) {
            exited = true;
            onExitRef.current(sessionRef.current);
          }
          return;
        }
        term.write(new Uint8Array(ev.data));
      });
      subs.push(term.onData((data) => {
        if (ws.readyState === 1) ws.send(new TextEncoder().encode(data));
      }));
      subs.push(term.onResize(sendSize));
      ro = new ResizeObserver(fitSafe);
      ro.observe(screen);
    })();

    return () => {
      gone = true;
      subs.forEach((s) => s.dispose());
      ro?.disconnect();
      ws?.close();
      webgl?.dispose();
      term?.dispose();
    };
  }, [session.id]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="h-full w-full bg-term px-2 pt-1.5 pb-1">
      <div className="h-full w-full" ref={screenRef} />
    </div>
  );
}
