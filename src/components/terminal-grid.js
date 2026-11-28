'use client';

import TerminalPane from './terminal-pane';

export default function TerminalGrid({ group, sessions, onClose, onExit }) {
  const panes = group ? sessions.filter((s) => s.groupId === group.id) : [];
  return (
    <div id="grid">
      {!group && <p className="empty">Add a group, then add terminals into it.</p>}
      {group && !panes.length && <p className="empty">This group has no terminals yet.</p>}
      {panes.map((session) => (
        <TerminalPane key={session.id} session={session} onClose={onClose} onExit={onExit} />
      ))}
    </div>
  );
}
