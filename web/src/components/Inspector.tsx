import type { Atlas, Board, Fault, Netlist } from '../types';
import { SIGNAL_LABELS, SYMBOL_LABELS, SYMBOL_PREFIX, isMethod, symbolFor } from '../scene';
import type { BootReport } from '../hw/bios';
import type { Rig } from '../hw/rig';

export type Mode = 'rig' | 'rack' | 'card' | 'die';

interface Props {
  mode: Mode;
  rig: Rig | null;
  boot: BootReport | null;
  atlas: Atlas | null;
  card: Board | null;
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
  rig,
  boot,
  atlas,
  card,
  netlist,
  selected,
  onOpenType,
  onOpenMember,
  onOpenFault
}: Props) {
  const faults =
    mode === 'rig'
      ? []
      : mode === 'die' && netlist
        ? netlist.faults
        : mode === 'card' && card
          ? card.faults
          : atlas?.faults ?? [];
  const selectedBlock = netlist?.nodes.find((node) => node.id === selected);
  const selectedPart = card?.pins.find((pin) => pin.id === selected);
  const selectedType = atlas?.types.find((type) => type.id === selected);
  const selectedSocket =
    mode === 'rig' && rig ? rig.sockets.find((socket) => socket.designator === selected) ?? null : null;
  const selectedPost =
    selectedSocket && boot
      ? boot.parts.find((part) => part.designator === selectedSocket.designator) ?? null
      : null;

  return (
    <div className="inspector">
      {mode === 'die' && netlist && (
        <>
          <div className="panel-title">IC · METHOD</div>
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

      {mode === 'card' && card && (
        <>
          <div className="panel-title">PCI CARD · CLASS</div>
          <div className="sig">
            {card.kind} {card.namespace}.{card.name}
          </div>
          <p className="note">{card.summary}</p>
          <div className="kv">
            <span>source</span>
            <b>
              {card.file}:{card.line}
            </b>
          </div>
          <div className="kv">
            <span>population</span>
            <b>
              {card.pins.filter((pin) => isMethod(pin.memberKind)).length} IC ·{' '}
              {card.pins.filter((pin) => !isMethod(pin.memberKind)).length} components
            </b>
          </div>
          <div className="kv">
            <span>routing</span>
            <b>{card.traces.length} internal traces</b>
          </div>

          <div className="panel-title">POPULATION</div>
          <div className="pad-list">
            {card.pins.map((pin) => {
              const method = isMethod(pin.memberKind);
              const symbol = symbolFor(pin.memberKind, pin.signal);
              return (
                <button
                  type="button"
                  key={pin.id}
                  className={`pad-row${selectedPart?.id === pin.id ? ' is-active' : ''}`}
                  onClick={() => onOpenMember(pin.name)}
                  title={method ? 'Open die view' : `${SYMBOL_LABELS[symbol]} · ${pin.typeName}`}
                >
                  <span className={`signal-dot signal-${pin.signal}`} />
                  <span className="pad-name">{pin.name}</span>
                  <span className="pad-signal">{method ? 'IC' : SYMBOL_PREFIX[symbol]}</span>
                  <span className="pad-type">{pin.typeName}</span>
                  <span className="pad-line">{pin.line}</span>
                </button>
              );
            })}
          </div>
        </>
      )}

      {mode === 'rack' && atlas && (
        <>
          <div className="panel-title">RACK</div>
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
              <div className="panel-title">SELECTED CARD</div>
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
                Pull card
              </button>
            </>
          ) : (
            <div className="empty-note">Select a card in a slot, or double-click one on a motherboard.</div>
          )}
        </>
      )}

      {mode === 'rig' && rig && (
        <>
          <div className="panel-title">MACHINE · {rig.board.toUpperCase()}</div>
          <div className="sig">{rig.name}</div>
          <div className="kv">
            <span>clock</span>
            <b>{(rig.clockHz / 1_000_000).toFixed(0)} MHz</b>
          </div>
          <div className="kv">
            <span>memory</span>
            <b>{Math.round(rig.memoryBytes / (1024 * 1024))} MiB</b>
          </div>
          <div className="kv">
            <span>sockets</span>
            <b>
              {rig.sockets.length} · {rig.sockets.filter((socket) => socket.part).length} parts
            </b>
          </div>
          <div className="kv">
            <span>post</span>
            <b className={boot?.halted ? 'status-error' : ''}>
              {boot ? (boot.halted ? 'halted' : 'ok') : 'not run'}
              {boot ? ` · ${boot.installed.length} modules` : ''}
            </b>
          </div>

          {selectedSocket ? (
            <>
              <div className="panel-title">SOCKET · {selectedSocket.designator}</div>
              <div className="sig">
                {selectedSocket.part ? selectedSocket.part.model : 'empty bay'}
              </div>
              <div className="kv">
                <span>bus</span>
                <b>
                  {selectedSocket.bus} · {selectedSocket.width}-wide
                </b>
              </div>

              {selectedSocket.part ? (
                <>
                  <div className="kv">
                    <span>vendor</span>
                    <b>{selectedSocket.part.vendor}</b>
                  </div>
                  <div className="kv">
                    <span>driver</span>
                    <b>{selectedSocket.part.driver ?? 'none · inert'}</b>
                  </div>
                  {selectedPost?.romPath && (
                    <div className="kv">
                      <span>rom</span>
                      <b className="ellipsis" title={selectedPost.romPath}>
                        {selectedPost.romPath}
                      </b>
                    </div>
                  )}

                  <div className="panel-title">CAPABILITIES</div>
                  {selectedSocket.part.capabilities.map((capability) => (
                    <div className="kv" key={capability.name}>
                      <span>{capability.name}</span>
                      <b>
                        {capability.value}
                        {capability.unit ? ` ${capability.unit}` : ''}
                      </b>
                    </div>
                  ))}

                  {selectedPost && (
                    <div className="kv">
                      <span>post</span>
                      <b className={selectedPost.ok ? '' : 'status-error'}>
                        {selectedPost.ok
                          ? `ok · ${selectedPost.entryPoints.join(' ') || 'no entry point'}`
                          : 'halted'}
                      </b>
                    </div>
                  )}
                  {selectedPost?.diagnostics
                    .filter((diagnostic) => diagnostic.severity === 'error')
                    .map((diagnostic) => (
                      <div className="kv" key={`${diagnostic.code}-${diagnostic.line}`}>
                        <span>{diagnostic.code}</span>
                        <b>
                          L{diagnostic.line} {diagnostic.message}
                        </b>
                      </div>
                    ))}
                </>
              ) : (
                <div className="empty-note">No part seated. The bay is wired and waiting.</div>
              )}
            </>
          ) : (
            <div className="empty-note">Select a socket on the board to read its part and its option ROM.</div>
          )}
        </>
      )}

      {mode !== 'rig' && <FaultList faults={faults} onOpenFault={onOpenFault} />}
    </div>
  );
}
