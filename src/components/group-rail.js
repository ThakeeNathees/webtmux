'use client';

export default function GroupRail({ groups, current, onSelect, onRemove }) {
  return (
    <nav id="groups" aria-label="Groups">
      {groups.map((g) => (
        <div className="group" key={g.id} aria-current={g.id === current ? 'true' : undefined}>
          <button type="button" className="pick" onClick={() => onSelect(g.id)}>{g.name}</button>
          <button
            type="button"
            className="x"
            aria-label={`Remove ${g.name}`}
            onClick={() => onRemove(g)}
          >×</button>
        </div>
      ))}
    </nav>
  );
}
