import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from './api';
import type { Atlas, Board, BuildResult, Fault, Netlist, SourceDoc } from './types';
import {
  EMPTY_SCENE,
  SIGNAL_COLORS,
  SIGNAL_LABELS,
  cardScene,
  dieScene,
  rackScene,
  rigScene
} from './scene';
import { AtlasTree } from './components/AtlasTree';
import { BootScreen } from './components/BootScreen';
import { CodePane } from './components/CodePane';
import { Inspector, type Mode } from './components/Inspector';
import { Scene3D } from './components/Scene3D';
import { boot } from './hw/bios';
import { createMachine } from './hw/hardware';
import { createKestrelRig } from './hw/rig';
import { stockRoms } from './hw/roms';

function errorMessage(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  try {
    const parsed = JSON.parse(text) as { error?: string; detail?: string; title?: string };
    return parsed.error ?? parsed.detail ?? parsed.title ?? text;
  } catch {
    return text.slice(0, 400);
  }
}

export default function App() {
  const [atlas, setAtlas] = useState<Atlas | null>(null);
  const [card, setCard] = useState<Board | null>(null);
  const [netlist, setNetlist] = useState<Netlist | null>(null);
  const [mode, setMode] = useState<Mode>('rig');
  // The machine boots from the committed option ROMs, before the IDE asks the
  // server for anything. This is the same code path the headless harness runs.
  const [{ machine, post }] = useState(() => {
    const created = createMachine(createKestrelRig());
    const report = boot({ rig: created.rig, bus: created.bus, host: created.host, roms: stockRoms() });
    return { machine: created, post: report };
  });
  const [selected, setSelected] = useState<string | null>(null);
  const [filter, setFilter] = useState('');
  const [doc, setDoc] = useState<SourceDoc | null>(null);
  const [request, setRequest] = useState<{ file: string; line: number; nonce: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [build, setBuild] = useState<BuildResult | null>(null);
  const [logOpen, setLogOpen] = useState(false);

  const showSource = useCallback((file: string, line: number) => {
    setRequest({ file, line, nonce: Date.now() });
  }, []);

  useEffect(() => {
    // The machine view needs nothing from the API; the code atlas loads when
    // the user actually asks for the IDE.
    if (mode === 'rig' || atlas) return;

    let cancelled = false;
    api
      .atlas()
      .then((result) => {
        if (!cancelled) setAtlas(result);
      })
      .catch((err) => {
        if (!cancelled) setError(errorMessage(err));
      });

    return () => {
      cancelled = true;
    };
  }, [mode, atlas]);

  useEffect(() => {
    if (!request) return;
    let cancelled = false;

    api
      .source(request.file, request.line)
      .then((result) => {
        if (!cancelled) setDoc(result);
      })
      .catch((err) => {
        if (!cancelled) setError(errorMessage(err));
      });

    return () => {
      cancelled = true;
    };
  }, [request]);

  const openCard = useCallback(
    async (id: string) => {
      setBusy(true);
      setError(null);
      try {
        const result = await api.board(id);
        setCard(result);
        setNetlist(null);
        setMode('card');
        setSelected(null);
        showSource(result.file, result.line);
      } catch (err) {
        setError(errorMessage(err));
      } finally {
        setBusy(false);
      }
    },
    [showSource]
  );

  const openMember = useCallback(
    async (member: string) => {
      if (!card) return;
      setBusy(true);
      setError(null);
      try {
        const result = await api.netlist(card.id, member);
        setNetlist(result);
        setMode('die');
        setSelected(
          result.nodes.find((node) => node.operations.length > 0)?.id ??
            result.nodes.find((node) => node.isEntry)?.id ??
            result.nodes[0]?.id ??
            null
        );
        showSource(result.file, result.line);
      } catch (err) {
        setError(errorMessage(err));
      } finally {
        setBusy(false);
      }
    },
    [card, showSource]
  );

  const goRack = useCallback(() => {
    setMode('rack');
    setCard(null);
    setNetlist(null);
    setSelected(null);
  }, []);

  const goRig = useCallback(() => {
    setMode('rig');
    setCard(null);
    setNetlist(null);
    setSelected(null);
  }, []);

  const goCard = useCallback(() => {
    setMode('card');
    setNetlist(null);
    setSelected(null);
  }, []);

  const select = useCallback(
    (id: string | null) => {
      setSelected(id);
      if (!id) return;
      if (mode === 'rig') return;

      if (mode === 'die' && netlist) {
        const block = netlist.nodes.find((node) => node.id === id);
        if (block) showSource(netlist.file, block.line);
      } else if (mode === 'card' && card) {
        const pin = card.pins.find((entry) => entry.id === id);
        if (pin) showSource(card.file, pin.line);
      } else if (atlas) {
        const type = atlas.types.find((entry) => entry.id === id);
        if (type) showSource(type.file, type.line);
      }
    },
    [mode, netlist, card, atlas, showSource]
  );

  const open = useCallback(
    (id: string) => {
      if (mode === 'rig') return;

      if (mode === 'card' && card) {
        const pin = card.pins.find((entry) => entry.id === id);
        if (pin) void openMember(pin.name);
        return;
      }

      if (mode === 'rack') {
        void openCard(id);
        return;
      }

      const block = netlist?.nodes.find((node) => node.id === id);
      if (block && netlist) showSource(netlist.file, block.line);
    },
    [mode, card, netlist, openMember, openCard, showSource]
  );

  const openFault = useCallback(
    (fault: Fault) => {
      if (!fault.file) return;
      showSource(fault.file, fault.line);
    },
    [showSource]
  );

  const reload = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await api.reload();
      setAtlas(result);
      setCard(null);
      setNetlist(null);
      setMode('rack');
      setSelected(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }, []);

  const runBuild = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await api.build();
      setBuild(result);
      setLogOpen(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (mode === 'die') goCard();
      else if (mode === 'card') goRack();
    };

    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mode, goCard, goRack]);

  const scene = useMemo(() => {
    if (mode === 'rig') return rigScene(machine.rig, post);
    if (mode === 'card' && card) return cardScene(card);
    if (mode === 'die' && netlist) return dieScene(netlist);
    if (atlas) return rackScene(atlas);
    return EMPTY_SCENE;
  }, [mode, card, netlist, atlas, machine, post]);

  const motherboards = useMemo(() => {
    if (!atlas) return 0;
    return new Set(atlas.types.map((type) => `${type.project}::${type.namespace}`)).size;
  }, [atlas]);

  return (
    <div className="shell">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark">▚</span>
          <div>
            <div className="brand-name">GHOSTRIG STUDIO</div>
            <div className="brand-sub">C# PCB IDE · v0.3</div>
          </div>
        </div>

        <nav className="crumbs">
          <button type="button" className={`crumb${mode === 'rig' ? ' is-active' : ''}`} onClick={goRig}>
            machine
          </button>
          <span className="crumb-sep">/</span>
          <button type="button" className={`crumb${mode === 'rack' ? ' is-active' : ''}`} onClick={goRack}>
            rack
          </button>
          {card && (
            <>
              <span className="crumb-sep">/</span>
              <button type="button" className={`crumb${mode === 'card' ? ' is-active' : ''}`} onClick={goCard}>
                {card.name}
              </button>
            </>
          )}
          {netlist && (
            <>
              <span className="crumb-sep">/</span>
              <span className="crumb is-active">{netlist.name}</span>
            </>
          )}
        </nav>

        <div className="actions">
          {busy && <span className="spinner">fabricating</span>}
          <button type="button" className="ghost-btn" onClick={reload} disabled={busy}>
            Reload
          </button>
          <button type="button" className="primary-btn" onClick={runBuild} disabled={busy}>
            Build
          </button>
        </div>
      </header>

      {error && (
        <div className="error-banner">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)}>
            dismiss
          </button>
        </div>
      )}

      <div className={`workspace${mode === 'rig' ? ' is-rig' : ''}`}>
        {mode === 'rig' ? (
          <BootScreen report={post} selected={selected} />
        ) : atlas ? (
          <AtlasTree
            atlas={atlas}
            card={card}
            selectedTypeId={card?.id ?? null}
            selectedMember={netlist?.name ?? null}
            filter={filter}
            onFilter={setFilter}
            onSelectType={(id) => void openCard(id)}
            onSelectMember={(member) => void openMember(member)}
          />
        ) : (
          <aside className="rail">
            <div className="rail-head">
              <div className="rail-title">RACK</div>
              <div className="rail-sub">{error ? 'load failed' : 'loading…'}</div>
            </div>
          </aside>
        )}

        <section className="stage-wrap">
          <Scene3D scene={scene} selected={selected} onSelect={select} onOpen={open} />
        </section>

        <aside className="side">
          <Inspector
            mode={mode}
            rig={machine.rig}
            boot={post}
            atlas={atlas}
            card={card}
            netlist={netlist}
            selected={selected}
            onOpenType={(id) => void openCard(id)}
            onOpenMember={(member) => void openMember(member)}
            onOpenFault={openFault}
          />
          {mode !== 'rig' && <CodePane doc={doc} />}
        </aside>
      </div>

      {logOpen && build && (
        <div className="log">
          <div className="log-head">
            <span className={build.success ? 'log-ok' : 'log-fail'}>
              {build.success ? 'BUILD OK' : `BUILD FAILED (${build.exitCode})`}
            </span>
            <span className="log-meta">
              {build.project} · {build.milliseconds.toFixed(0)} ms
            </span>
            <button type="button" className="ghost-btn" onClick={() => setLogOpen(false)}>
              hide
            </button>
          </div>
          <pre>{build.output.join('\n') || '(no output)'}</pre>
        </div>
      )}

      <footer className="statusbar">
        {mode !== 'rig' && (
          <div className="legend">
            {Object.entries(SIGNAL_LABELS).map(([signal, label]) => (
              <span className="legend-item" key={signal}>
                <span className="legend-swatch" style={{ background: SIGNAL_COLORS[signal as keyof typeof SIGNAL_COLORS] }} />
                {label}
              </span>
            ))}
          </div>
        )}
        <div className="status-metrics">
          {mode === 'rig' ? (
            <>
              <span>{machine.rig.board}</span>
              <span>{(machine.rig.clockHz / 1_000_000).toFixed(0)} MHz</span>
              <span>{machine.rig.sockets.length} sockets</span>
              <span>{machine.rig.sockets.filter((socket) => socket.part).length} parts</span>
              <span className={post.halted ? 'status-error' : ''}>
                POST {post.halted ? 'halted' : 'ok'}
              </span>
            </>
          ) : (
            atlas && (
              <>
                <span>{motherboards} motherboards</span>
                <span>{atlas.types.length} cards</span>
                <span className={atlas.faults.some((f) => f.severity === 'error') ? 'status-error' : ''}>
                  {atlas.faults.length} faults
                </span>
                <span>{atlas.loadMilliseconds.toFixed(0)} ms load</span>
              </>
            )
          )}
          <span className="status-note">
            {mode === 'rig' ? 'simulated bus · deterministic' : 'static estimates · Roslyn CFG'}
          </span>
        </div>
      </footer>
    </div>
  );
}
