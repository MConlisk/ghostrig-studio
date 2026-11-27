import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from './api';
import type { Atlas, Board, BuildResult, Fault, Netlist, SourceDoc } from './types';
import { EMPTY_SCENE, SIGNAL_COLORS, SIGNAL_LABELS, atlasScene, boardScene, netlistScene } from './scene';
import { AtlasTree } from './components/AtlasTree';
import { CodePane } from './components/CodePane';
import { Inspector, type Mode } from './components/Inspector';
import { PcbCanvas } from './components/PcbCanvas';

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
  const [board, setBoard] = useState<Board | null>(null);
  const [netlist, setNetlist] = useState<Netlist | null>(null);
  const [mode, setMode] = useState<Mode>('chassis');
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
  }, []);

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

  const openType = useCallback(
    async (id: string) => {
      setBusy(true);
      setError(null);
      try {
        const result = await api.board(id);
        setBoard(result);
        setNetlist(null);
        setMode('board');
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
      if (!board) return;
      setBusy(true);
      setError(null);
      try {
        const result = await api.netlist(board.id, member);
        setNetlist(result);
        setMode('netlist');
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
    [board, showSource]
  );

  const goChassis = useCallback(() => {
    setMode('chassis');
    setBoard(null);
    setNetlist(null);
    setSelected(null);
  }, []);

  const goBoard = useCallback(() => {
    setMode('board');
    setNetlist(null);
    setSelected(null);
  }, []);

  const select = useCallback(
    (id: string | null) => {
      setSelected(id);
      if (!id) return;

      if (mode === 'netlist' && netlist) {
        const block = netlist.nodes.find((node) => node.id === id);
        if (block) showSource(netlist.file, block.line);
      } else if (mode === 'board' && board) {
        const pin = board.pins.find((entry) => entry.id === id);
        if (pin) showSource(board.file, pin.line);
      } else if (atlas) {
        const type = atlas.types.find((entry) => entry.id === id);
        if (type) showSource(type.file, type.line);
      }
    },
    [mode, netlist, board, atlas, showSource]
  );

  const open = useCallback(
    (id: string) => {
      if (mode === 'board' && board) {
        const pin = board.pins.find((entry) => entry.id === id);
        if (pin) void openMember(pin.name);
        return;
      }

      if (mode === 'chassis') {
        void openType(id);
        return;
      }

      const block = netlist?.nodes.find((node) => node.id === id);
      if (block && netlist) showSource(netlist.file, block.line);
    },
    [mode, board, netlist, openMember, openType, showSource]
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
      setBoard(null);
      setNetlist(null);
      setMode('chassis');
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
      if (mode === 'netlist') goBoard();
      else if (mode === 'board') goChassis();
    };

    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mode, goBoard, goChassis]);

  const scene = useMemo(() => {
    if (mode === 'board' && board) return boardScene(board);
    if (mode === 'netlist' && netlist) return netlistScene(netlist);
    if (atlas) return atlasScene(atlas);
    return EMPTY_SCENE;
  }, [mode, board, netlist, atlas]);

  return (
    <div className="shell">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark">▚</span>
          <div>
            <div className="brand-name">GHOSTRIG STUDIO</div>
            <div className="brand-sub">C# PCB IDE · v0.1</div>
          </div>
        </div>

        <nav className="crumbs">
          <button type="button" className={`crumb${mode === 'chassis' ? ' is-active' : ''}`} onClick={goChassis}>
            chassis
          </button>
          {board && (
            <>
              <span className="crumb-sep">/</span>
              <button type="button" className={`crumb${mode === 'board' ? ' is-active' : ''}`} onClick={goBoard}>
                {board.name}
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

      <div className="workspace">
        {atlas ? (
          <AtlasTree
            atlas={atlas}
            board={board}
            selectedTypeId={board?.id ?? null}
            selectedMember={netlist?.name ?? null}
            filter={filter}
            onFilter={setFilter}
            onSelectType={(id) => void openType(id)}
            onSelectMember={(member) => void openMember(member)}
          />
        ) : (
          <aside className="rail">
            <div className="rail-head">
              <div className="rail-title">WORKSPACE</div>
              <div className="rail-sub">{error ? 'load failed' : 'loading…'}</div>
            </div>
          </aside>
        )}

        <section className="stage-wrap">
          <PcbCanvas scene={scene} selected={selected} onSelect={select} onOpen={open} />
        </section>

        <aside className="side">
          <Inspector
            mode={mode}
            atlas={atlas}
            board={board}
            netlist={netlist}
            selected={selected}
            onOpenType={(id) => void openType(id)}
            onOpenMember={(member) => void openMember(member)}
            onOpenFault={openFault}
          />
          <CodePane doc={doc} />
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
        <div className="legend">
          {Object.entries(SIGNAL_LABELS).map(([signal, label]) => (
            <span className="legend-item" key={signal}>
              <span className="legend-swatch" style={{ background: SIGNAL_COLORS[signal as keyof typeof SIGNAL_COLORS] }} />
              {label}
            </span>
          ))}
        </div>
        <div className="status-metrics">
          {atlas && (
            <>
              <span>{atlas.types.length} packages</span>
              <span>{atlas.edges.length} traces</span>
              <span className={atlas.faults.some((f) => f.severity === 'error') ? 'status-error' : ''}>
                {atlas.faults.length} faults
              </span>
              <span>{atlas.loadMilliseconds.toFixed(0)} ms load</span>
            </>
          )}
          <span className="status-note">static estimates · Roslyn CFG</span>
        </div>
      </footer>
    </div>
  );
}
