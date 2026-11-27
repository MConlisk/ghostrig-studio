import type { Atlas, Board, BoardSummary } from '../types';

interface Props {
  atlas: Atlas;
  board: Board | null;
  selectedTypeId: string | null;
  selectedMember: string | null;
  filter: string;
  onFilter: (value: string) => void;
  onSelectType: (id: string) => void;
  onSelectMember: (member: string) => void;
}

function ledClass(type: BoardSummary): string {
  if (type.errorCount > 0) return 'led led-error';
  if (type.faultCount > 0) return 'led led-warning';
  return 'led led-ok';
}

export function AtlasTree({
  atlas,
  board,
  selectedTypeId,
  selectedMember,
  filter,
  onFilter,
  onSelectType,
  onSelectMember
}: Props) {
  const query = filter.trim().toLowerCase();
  const types = atlas.types.filter(
    (type) =>
      !query ||
      type.name.toLowerCase().includes(query) ||
      type.namespace.toLowerCase().includes(query) ||
      type.project.toLowerCase().includes(query)
  );

  const groups = new Map<string, BoardSummary[]>();
  for (const type of types) {
    const key = `${type.project} / ${type.namespace || 'global'}`;
    const bucket = groups.get(key) ?? [];
    bucket.push(type);
    groups.set(key, bucket);
  }

  return (
    <aside className="rail">
      <div className="rail-head">
        <div className="rail-title">WORKSPACE</div>
        <div className="rail-name" title={atlas.workspacePath}>
          {atlas.workspaceName}
        </div>
        <div className="rail-sub">
          {atlas.loadedFrom} · {atlas.projects.join(', ')}
        </div>
        <input
          className="search"
          value={filter}
          onChange={(event) => onFilter(event.target.value)}
          placeholder="filter packages"
          spellCheck={false}
        />
      </div>

      <div className="tree">
        {[...groups.entries()].map(([group, items]) => (
          <div key={group} className="tree-group">
            <div className="tree-group-title">{group}</div>
            {items.map((type) => {
              const active = type.id === selectedTypeId;
              const expanded = active && board !== null;

              return (
                <div key={type.id}>
                  <button
                    type="button"
                    className={`tree-type${active ? ' is-active' : ''}`}
                    onClick={() => onSelectType(type.id)}
                    title={type.summary}
                  >
                    <span className={ledClass(type)} />
                    <span className="tree-type-name">{type.name}</span>
                    <span className="tree-type-kind">{type.kind}</span>
                    {type.faultCount > 0 && <span className="tree-count">{type.faultCount}</span>}
                  </button>

                  {expanded && (
                    <div className="tree-members">
                      {board.pins.map((pin) => (
                        <button
                          key={pin.id}
                          type="button"
                          className={`tree-member${selectedMember === pin.name ? ' is-active' : ''}${
                            pin.referenced ? '' : ' is-dead'
                          }`}
                          onClick={() => onSelectMember(pin.name)}
                          title={`${pin.typeName} · line ${pin.line}`}
                        >
                          <span className={`pin-arrow pin-${pin.direction}`}>
                            {pin.direction === 'in' ? '▸' : '◂'}
                          </span>
                          <span className={`signal-dot signal-${pin.signal}`} />
                          <span className="tree-member-name">{pin.name}</span>
                          <span className="tree-member-line">{pin.line}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ))}

        {types.length === 0 && <div className="tree-empty">No packages match “{filter}”.</div>}
      </div>

      <div className="rail-foot">
        <span>{atlas.types.length} packages</span>
        <span>{atlas.edges.length} traces</span>
        <span>{atlas.faults.length} faults</span>
      </div>
    </aside>
  );
}
