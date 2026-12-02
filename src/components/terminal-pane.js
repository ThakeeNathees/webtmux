'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { MonitorUp } from 'lucide-react';
import { Button } from '@/components/ui/button';
import '@xterm/xterm/css/xterm.css';
import { createHold, drainHold, pushHold } from '@/lib/hold-output';
import { TERMINAL_FONT, loadTerminalFont, terminalTheme } from '@/lib/terminal-theme';
import { swipeToScroll } from '@/lib/touch-scroll';

const DEFAULT_OPTIONS = { fontSize: 13, cursorStyle: 'block', cursorBlink: true, theme: 'dark' };

// One terminal connected to one tmux session. The window chrome (title, close, drag) is the dock's tab.
// The effect depends only on the session id: renaming or moving the window never reconnects.
// The phone layout also passes `touch`, a `controlRef` for its key bar, and `transformInput` for its Ctrl key.
export default function TerminalPane({
  session, panelApi, onExit, options = DEFAULT_OPTIONS, shown = true, touch = false, controlRef, transformInput,
}) {
  const transformRef = useRef(transformInput);
  transformRef.current = transformInput;
  // The phone's connection dropped (screen locked, Wi-Fi changed).
  const [lost, setLost] = useState(false);
  const screenRef = useRef(null);
  const onExitRef = useRef(onExit);
  onExitRef.current = onExit;
  const sessionRef = useRef(session);
  sessionRef.current = session;
  // Another tab opened this session; the server gave it the terminal. "Take over" reconnects here.
  const [taken, setTaken] = useState(false);
  const connectRef = useRef(null);
  // Terminal options from Settings: read when the terminal opens, and applied live after that.
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const termRef = useRef(null);
  const fitRef = useRef(null);
  const shownRef = useRef(shown);
  shownRef.current = shown;
  const holdRef = useRef(null);
  if (!holdRef.current) holdRef.current = createHold();
  const applyShownRef = useRef(null);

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
        loadTerminalFont(optionsRef.current.fontSize),
      ]);
      if (gone || !screen) return;
      const opts = optionsRef.current;
      term = new Terminal({
        cursorBlink: opts.cursorBlink,
        cursorStyle: opts.cursorStyle,
        fontFamily: TERMINAL_FONT,
        fontSize: opts.fontSize,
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
      termRef.current = term;

      // A hidden tab is detached from the page and measures as zero, so only fit when it has a size.
      const fitSafe = () => {
        if (!gone && screen.isConnected && screen.clientWidth && screen.clientHeight) fit.fit();
      };
      fitRef.current = fitSafe;

      // Ctrl + wheel zooms this terminal only; the saved font size is untouched. Changing it in Settings resets it.
      const onWheel = (e) => {
        if (!e.ctrlKey) return;
        e.preventDefault();
        e.stopPropagation();
        const size = Math.max(8, Math.min(40, term.options.fontSize + (e.deltaY < 0 ? 1 : -1)));
        if (size === term.options.fontSize) return;
        loadTerminalFont(size).then(() => {
          if (gone) return;
          term.options.fontSize = size;
          fitSafe();
        });
      };
      screen.addEventListener('wheel', onWheel, { capture: true, passive: false });
      subs.push({ dispose: () => screen.removeEventListener('wheel', onWheel, { capture: true }) });

      // WebGL joins box-drawing characters, but Chrome keeps only 16 live contexts and drops the
      // oldest. So WebGL is on only while this window is on screen; otherwise, and on context loss,
      // the DOM renderer draws.
      const glOn = () => {
        if (webgl || gone || !shownRef.current) return;
        try {
          const addon = new WebglAddon();
          addon.onContextLoss(() => { if (webgl === addon) glOff(); });
          term.loadAddon(addon);
          webgl = addon;
          // A fresh WebGL canvas starts blank. Repaint every row now so the first frame after a switch is complete.
          term.refresh(0, term.rows - 1);
        } catch (_) {
          webgl = null;
        }
      };
      const glOff = () => {
        const addon = webgl;
        webgl = null;
        addon?.dispose();
      };
      const paint = () => {
        if (gone || !shownRef.current) { glOff(); return; }
        if (!panelApi || panelApi.isVisible) glOn();
        else glOff();
      };
      // Off-screen groups keep the socket but do not parse output. Coming back applies it in one write.
      const applyShown = () => {
        if (gone || !termRef.current) return;
        if (!shownRef.current) { glOff(); return; }
        const { overflow, data } = drainHold(holdRef.current);
        if (overflow) {
          term.reset();
          connect();
          paint();
          return;
        }
        if (data) term.write(data, paint);
        else paint();
      };
      applyShownRef.current = applyShown;
      if (panelApi) {
        subs.push(panelApi.onDidVisibilityChange(({ isVisible }) => {
          if (isVisible && shownRef.current) { glOn(); requestAnimationFrame(fitSafe); } else glOff();
        }));
        // Selecting a window (tab click, drop, keyboard later) sends typing to its terminal.
        subs.push(panelApi.onDidActiveChange(({ isActive }) => {
          if (isActive && shownRef.current) requestAnimationFrame(() => { if (!gone) term.focus(); });
        }));
      }

      fitSafe();
      const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
      const sendSize = () => {
        if (ws && ws.readyState === 1) ws.send(JSON.stringify({ t: 'resize', cols: term.cols, rows: term.rows }));
      };
      let exited = false;
      const connect = () => {
        if (gone) return;
        if (ws && ws.readyState < 2) ws.close();
        const sock = new WebSocket(`${proto}//${location.host}/ws?id=${sessionRef.current.id}`);
        ws = sock;
        sock.binaryType = 'arraybuffer';
        sock.addEventListener('open', () => { fitSafe(); sendSize(); });
        sock.addEventListener('message', (ev) => {
          if (gone || ws !== sock) return;
          if (typeof ev.data === 'string') {
            const msg = JSON.parse(ev.data);
            if (msg.t === 'taken') setTaken(true);
            if (msg.t === 'exit' && !exited) {
              exited = true;
              onExitRef.current(sessionRef.current);
            }
            return;
          }
          const bytes = new Uint8Array(ev.data);
          if (shownRef.current) term.write(bytes);
          else pushHold(holdRef.current, bytes);
        });
        sock.addEventListener('close', (ev) => {
          if (gone || ws !== sock) return;
          if (ev.code === 4001) { sock.closedByOther = true; setTaken(true); }
          else if (touch && !exited) setLost(true);
        });
      };
      connectRef.current = (focus = !touch) => { // on a phone, focusing opens the keyboard
        setTaken(false);
        setLost(false);
        holdRef.current = createHold();
        term.reset(); // the server replays the screen on attach
        connect();
        if (focus) term.focus();
      };
      connect();
      applyShown();
      const sendInput = (data) => {
        if (ws && ws.readyState === 1) ws.send(new TextEncoder().encode(data));
      };
      subs.push(term.onData((data) => sendInput(transformRef.current ? transformRef.current(data) : data)));
      if (controlRef) {
        controlRef.current = {
          send: sendInput,
          applicationCursor: () => term.modes.applicationCursorKeysMode,
          toggleKeyboard: () => {
            if (document.activeElement === term.textarea) term.blur();
            else term.focus();
          },
        };
      }
      if (touch) subs.push(swipeToScroll(screen, term, sendInput));
      // Coming back to this device takes the terminal back from the other one, and on a phone also
      // reconnects after a locked screen. Only on return, so two open devices don't fight over it.
      const onReturn = () => {
        if (document.hidden || exited || !ws || ws.readyState < 2) return;
        if (ws.closedByOther || touch) connectRef.current?.(false);
      };
      document.addEventListener('visibilitychange', onReturn);
      window.addEventListener('focus', onReturn);
      subs.push({
        dispose: () => {
          document.removeEventListener('visibilitychange', onReturn);
          window.removeEventListener('focus', onReturn);
        },
      });
      subs.push(term.onResize(sendSize));
      ro = new ResizeObserver(fitSafe);
      ro.observe(screen);
    })();

    return () => {
      gone = true;
      subs.forEach((s) => s.dispose());
      ro?.disconnect();
      ws?.close();
      connectRef.current = null;
      if (controlRef) controlRef.current = null;
      termRef.current = null;
      fitRef.current = null;
      applyShownRef.current = null;
      webgl?.dispose();
      term?.dispose();
    };
  }, [session.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useLayoutEffect(() => { applyShownRef.current?.(); }, [shown]);

  useEffect(() => {
    const term = termRef.current;
    if (!term) return;
    const { fontSize, cursorStyle, cursorBlink } = options;
    if (term.options.cursorStyle !== cursorStyle) term.options.cursorStyle = cursorStyle;
    if (term.options.cursorBlink !== cursorBlink) term.options.cursorBlink = cursorBlink;
    if (term.options.fontSize !== fontSize) {
      loadTerminalFont(fontSize).then(() => {
        if (termRef.current !== term) return;
        term.options.fontSize = fontSize;
        fitRef.current?.();
      });
    }
  }, [options.fontSize, options.cursorStyle, options.cursorBlink]); // eslint-disable-line react-hooks/exhaustive-deps

  // Theme change: the app switches <html data-theme> in its own effect, which runs after this one,
  // so read the new --term-* tokens on the next frame.
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      if (termRef.current) termRef.current.options.theme = terminalTheme();
    });
    return () => cancelAnimationFrame(frame);
  }, [options.theme]);

  return (
    <div className="relative h-full w-full bg-term px-2 pt-1.5 pb-1">
      {/* isolate: xterm's layers carry z-index, and would otherwise sit above the overlays and eat their clicks. */}
      <div className={touch ? 'isolate h-full w-full touch-none' : 'isolate h-full w-full'} ref={screenRef} />
      {lost && !taken && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-background/80">
          <p className="text-sm text-muted-foreground">Disconnected</p>
          <Button size="sm" onClick={() => connectRef.current?.()}>Reconnect</Button>
        </div>
      )}
      {taken && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-background/80 backdrop-blur-[2px]">
          <MonitorUp className="size-5 text-muted-foreground" />
          <p className="text-sm text-muted-foreground">Opened elsewhere</p>
          <Button size="sm" onClick={() => connectRef.current?.()}>Take over</Button>
        </div>
      )}
    </div>
  );
}
