import type { Atlas, Board, Fault, Netlist } from '../types';
import { SIGNAL_LABELS } from '../scene';

export type Mode = 'chassis' | 'board' | 'netlist';

interface Props {
  mode: Mode;
  atlas: Atlas | null;
  board: Board | null;
  netlist: Netlist | null;
  selected: string | null;
  onOpenType: (id: string) => void;
  onOpenMember: (member: string) => void;
  onOpenFault: (fault: Fault) => void;
}

function FaultList({ faults, onOpenFault }: { faults: Fault[]; onOpenFault: (fault: Fault) => void }) {
  const visible = faults.slice(0, 40);

  return (
    <div className="faults">
      <div className="panel-title">
        FAULTS <span className="panel-count">{faults.length}</span>
      </div>
      {visible.length === 0 && <div className="empty-note">No faults on this board.</div>}
      {visible.map((fault, index) => (
        <button
          type="button"
          key={`${fault.code}-${fault.file}-${fault.line}-${index}`}
          className={`fault fault-${fault.severity}`}
          onClick={() => onOpenFault(fault)}
          title={fault.file ? `${fault.file}:${fault.line}` : undefined}
        >
          <span className={`fault-led fault-led-${fault.severity}`} />
          <span className="fault-body">
            <span className="fault-code">{fault.code}</span>
            <span className="fault-message">{fault.message}</span>
            <span className="fault-where">
              {fault.file ?? ''}
              {fault.file ? ':' : ''}
              {fault.line}
            </span>
          </span>
        </button>
      ))}
    </div>
  );
}

export function Inspector({
  mode,
  atlas,
  board,
  netlist,
  selected,
  onOpenType,
  onOpenMember,
  onOpenFault
}: Props) {
  const faults = mode === 'netlist' && netlist ? netlist.faults : mode === 'board' && board ? board.faults : atlas?.faults ?? [];
  const selectedBlock = netlist?.nodes.find((node) => node.id === selected);
  const selectedPin = board?.pins.find((pin) => pin.id === selected);
  const selectedType = atlas?.types.find((type) => type.id === selected);

  return (
    <div className="inspector">
      {mode === 'netlist' && netlist && (
        <>
          <div className="panel-title">NETLIST</div>
          <div className="sig">{netlist.signature}</div>
          <div className="kv">
            <span>file</span>
            <b>
              {netlist.file}:{netlist.line}
            </b>
          </div>
          <div className="kv">
            <span>estimate</span>
            <b>
              {netlist.metrics.steps} steps · {netlist.metrics.calls} calls · {netlist.metrics.branches} branches
            </b>
          </div>
          <p className="note">{netlist.note}</p>

          {selectedBlock ? (
            <div className="block-detail">
              <div className="panel-title">
                {selectedBlock.id} · L{selectedBlock.line}
              </div>
              <div className="kv">
                <span>region</span>
                <b>{selectedBlock.region.toLowerCase()}</b>
              </div>
              <div className="kv">
                <span>cost</span>
                <b>
                  {selectedBlock.steps} steps · {selectedBlock.calls} calls
                </b>
              </div>
              {selectedBlock.branch && (
                <div className="kv">
                  <span>branch</span>
                  <b className="mono">{selectedBlock.branch}</b>
                </div>
              )}
              <div className="ops">
                {selectedBlock.operations.length === 0 && <div className="empty-note">No operations in this block.</div>}
                {selectedBlock.operations.map((operation, index) => (
                  <div className="op" key={`${operation}-${index}`}>
                    <span className="op-index">{String(index + 1).padStart(2, '0')}</span>
                    {operation}
                  </div>
                ))}
              </div>
              {selectedBlock.outgoing.length > 0 && (
                <div className="edges">
                  {selectedBlock.outgoing.map((edge) => (
                    <span className="edge-chip" key={`${edge.target}-${edge.label}`}>
                      {edge.target} <em>{edge.label}</em>
                    </span>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="empty-note">Select a block to inspect its operations.</div>
          )}
        </>
      )}

      {mode === 'board' && board && (
        <>
          <div className="panel-title">BOARD</div>
          <div className="sig">
            {board.kind} {board.namespace}.{board.name}
          </div>
          <p className="note">{board.summary}</p>
          <div className="kv">
            <span>source</span>
            <b>
              {board.file}:{board.line}
            </b>
          </div>
          <div className="kv">
            <span>pads</span>
            <b>
              {board.pins.length} · {board.traces.length} internal traces
            </b>
          </div>

          <div className="panel-title">PADS</div>
          <div className="pad-list">
            {board.pins.map((pin) => (
              <button
                type="button"
                key={pin.id}
                className={`pad-row${selectedPin?.id === pin.id ? ' is-active' : ''}`}
                onClick={() => onOpenMember(pin.name)}
              >
                <span className={`signal-dot signal-${pin.signal}`} />
                <span className="pad-name">{pin.name}</span>
                <span className="pad-signal">{SIGNAL_LABELS[pin.signal]}</span>
                <span className="pad-type">{pin.typeName}</span>
                <span className="pad-line">{pin.line}</span>
              </button>
            ))}
          </div>
        </>
      )}

      {mode === 'chassis' && atlas && (
        <>
          <div className="panel-title">CHASSIS</div>
          <div className="sig">{atlas.workspaceName}</div>
          <div className="kv">
            <span>target</span>
            <b className="ellipsis" title={atlas.workspacePath}>
              {atlas.workspacePath}
            </b>
          </div>
          <div className="kv">
            <span>load</span>
            <b>{atlas.loadMilliseconds.toFixed(0)} ms</b>
          </div>
          <div className="kv">
            <span>estimate</span>
            <b>
              {atlas.metrics.steps} steps · {atlas.metrics.calls} calls
            </b>
          </div>

          {selectedType ? (
            <>
              <div className="panel-title">SELECTED</div>
              <div className="sig">
                {selectedType.kind} {selectedType.namespace}.{selectedType.name}
              </div>
              <p className="note">{selectedType.summary}</p>
              <div className="kv">
                <span>source</span>
                <b>
                  {selectedType.file}:{selectedType.line}
                </b>
              </div>
              <button type="button" className="primary-btn" onClick={() => onOpenType(selectedType.id)}>
                Open board
              </button>
            </>
          ) : (
            <div className="empty-note">Select a package, or double-click one on the chassis.</div>
          )}
        </>
      )}

      <FaultList faults={faults} onOpenFault={onOpenFault} />
    </div>
  );
}
