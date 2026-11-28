'use client';

import { useEffect, useRef } from 'react';
import '@xterm/xterm/css/xterm.css';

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

    (async () => {
      const [{ Terminal }, { FitAddon }, { WebLinksAddon }] = await Promise.all([
        import('@xterm/xterm'),
        import('@xterm/addon-fit'),
        import('@xterm/addon-web-links'),
      ]);
      if (gone || !screen) return;
      term = new Terminal({
        cursorBlink: true,
        fontFamily: '"DejaVu Sans Mono", ui-monospace, monospace',
        fontSize: 14,
        // OSC 8 links: the visible text can differ from the target, so show the URL on hover.
        linkHandler: {
          activate: (_event, uri) => window.open(uri, '_blank', 'noopener,noreferrer'),
          hover: (_event, uri) => { screen.title = uri; },
          leave: () => { screen.removeAttribute('title'); },
        },
        theme: {
          background: '#0e1014',
          foreground: '#d7dbe2',
          cursor: '#d7dbe2',
          selectionBackground: '#3a4a5c',
        },
      });
      const fit = new FitAddon();
      term.loadAddon(fit);
      term.loadAddon(new WebLinksAddon());
      term.open(screen);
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
      ro = new ResizeObserver(() => fit.fit());
      ro.observe(screen);
    })();

    return () => {
      gone = true;
      resizeOff?.dispose();
      ro?.disconnect();
      ws?.close();
      term?.dispose();
    };
  }, [session.id, session.name]);

  return (
    <section className="pane">
      <header>
        <span>{session.name}</span>
        <button type="button" onClick={() => onClose(session)}>Close</button>
      </header>
      <div className="screen" ref={screenRef} />
    </section>
  );
}
