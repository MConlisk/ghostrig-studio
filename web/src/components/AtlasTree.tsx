import type { Atlas, Board, BoardSummary } from '../types';
import { SIGNAL_LABELS, SYMBOL_PREFIX, isMethod, symbolFor } from '../scene';

interface Props {
  atlas: Atlas;
  card: Board | null;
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
  card,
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

  const motherboards = new Map<string, BoardSummary[]>();
  for (const type of types) {
    const key = `${type.project}::${type.namespace || 'global'}`;
    const bucket = motherboards.get(key) ?? [];
    bucket.push(type);
    motherboards.set(key, bucket);
  }

  const methods = card?.pins.filter((pin) => isMethod(pin.memberKind)) ?? [];
  const parts = card?.pins.filter((pin) => !isMethod(pin.memberKind)) ?? [];

  return (
    <aside className="rail">
      <div className="rail-head">
        <div className="rail-title">RACK</div>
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
          placeholder="filter cards"
          spellCheck={false}
        />
      </div>

      <div className="tree">
        {[...motherboards.entries()].map(([key, items]) => {
          const [project, namespace] = key.split('::');
          return (
            <div key={key} className="tree-group">
              <div className="tree-group-title">
                <span className="mb-tag">MB</span>
                <span className="mb-name" title={namespace}>
                  {namespace}
                </span>
                <span className="mb-project">{project}</span>
              </div>

              {items.map((type) => {
                const active = type.id === selectedTypeId;
                const expanded = active && card !== null;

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
                        {methods.length > 0 && <div className="tree-subtitle">IC</div>}
                        {methods.map((method, index) => (
                          <button
                            key={method.id}
                            type="button"
                            className={`tree-member${selectedMember === method.name ? ' is-active' : ''}${
                              method.referenced ? '' : ' is-dead'
                            }`}
                            onClick={() => onSelectMember(method.name)}
                            title={`${method.typeName} · line ${method.line}`}
                          >
                            <span className="refdes">U{index + 1}</span>
                            <span className={`signal-dot signal-${method.signal}`} />
                            <span className="tree-member-name">{method.name}</span>
                            <span className="tree-member-line">{method.line}</span>
                          </button>
                        ))}

                        {parts.length > 0 && <div className="tree-subtitle">COMPONENT</div>}
                        {parts.map((part) => {
                          const symbol = symbolFor(part.memberKind, part.signal);
                          return (
                            <button
                              key={part.id}
                              type="button"
                              className={`tree-member${selectedMember === part.name ? ' is-active' : ''}${
                                part.referenced ? '' : ' is-dead'
                              }`}
                              onClick={() => onSelectMember(part.name)}
                              title={`${SIGNAL_LABELS[part.signal]} · ${part.typeName} · line ${part.line}`}
                            >
                              <span className="refdes">{SYMBOL_PREFIX[symbol]}</span>
                              <span className={`signal-dot signal-${part.signal}`} />
                              <span className="tree-member-name">{part.name}</span>
                              <span className="tree-member-line">{part.line}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          );
        })}

        {types.length === 0 && <div className="tree-empty">No cards match “{filter}”.</div>}
      </div>

      <div className="rail-foot">
        <span>{motherboards.size} boards</span>
        <span>{atlas.types.length} cards</span>
        <span>{atlas.faults.length} faults</span>
      </div>
    </aside>
  );
}
