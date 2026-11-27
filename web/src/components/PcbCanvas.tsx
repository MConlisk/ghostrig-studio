import { useCallback, useEffect, useRef, useState } from 'react';
import type { Point, Scene, SceneNode, SceneTrace } from '../scene';
import { SIGNAL_COLORS } from '../scene';

interface Props {
  scene: Scene;
  selected: string | null;
  onSelect: (id: string | null) => void;
  onOpen: (id: string) => void;
}

interface View {
  x: number;
  y: number;
  k: number;
}

const PCB = {
  void: '#080a0c',
  shadow: '#040607',
  mask: '#0c4422',
  plane: '#104a28',
  gridMinor: '#12492b',
  gridMajor: '#1d6139',
  bevel: '#1a7a44',
  silk: '#eaf4ee',
  silkDim: '#7fae95',
  gold: '#e8bc44',
  goldDark: '#a4802a',
  ic: '#161a1c',
  icHeader: '#20262a',
  icBorder: '#33403a'
};

const MONO = "ui-monospace, 'SFMono-Regular', Menlo, Consolas, monospace";
const SEVERITY = { error: '#f55248', warning: '#ffd630', info: '#40afff' };

function nodeBounds(scene: Scene) {
  if (scene.nodes.length === 0) {
    return { x: 0, y: 0, w: 900, h: 500 };
  }

  const minX = Math.min(...scene.nodes.map((n) => n.x));
  const minY = Math.min(...scene.nodes.map((n) => n.y));
  const maxX = Math.max(...scene.nodes.map((n) => n.x + n.w));
  const maxY = Math.max(...scene.nodes.map((n) => n.y + n.h));

  return { x: minX - 90, y: minY - 84, w: maxX - minX + 180, h: maxY - minY + 168 };
}

function truncate(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let value = text;
  while (value.length > 1 && ctx.measureText(`${value}…`).width > maxWidth) {
    value = value.slice(0, -1);
  }
  return `${value}…`;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawBoard(ctx: CanvasRenderingContext2D, scene: Scene) {
  const b = nodeBounds(scene);

  ctx.fillStyle = PCB.void;
  ctx.fillRect(-4000, -4000, 8000, 8000);

  // Physical board shadow + FR-4 slab.
  ctx.fillStyle = PCB.shadow;
  roundRect(ctx, b.x + 10, b.y + 12, b.w, b.h, 18);
  ctx.fill();

  ctx.fillStyle = PCB.mask;
  roundRect(ctx, b.x, b.y, b.w, b.h, 16);
  ctx.fill();

  ctx.fillStyle = PCB.plane;
  roundRect(ctx, b.x + 14, b.y + 14, b.w - 28, b.h - 28, 12);
  ctx.fill();

  // Silkscreen grid.
  ctx.save();
  ctx.beginPath();
  roundRect(ctx, b.x + 14, b.y + 14, b.w - 28, b.h - 28, 12);
  ctx.clip();

  for (let x = b.x + 14; x < b.x + b.w; x += 24) {
    const major = Math.round((x - b.x) / 24) % 5 === 0;
    ctx.strokeStyle = major ? PCB.gridMajor : PCB.gridMinor;
    ctx.lineWidth = major ? 1 : 0.6;
    ctx.beginPath();
    ctx.moveTo(x, b.y);
    ctx.lineTo(x, b.y + b.h);
    ctx.stroke();
  }

  for (let y = b.y + 14; y < b.y + b.h; y += 24) {
    const major = Math.round((y - b.y) / 24) % 5 === 0;
    ctx.strokeStyle = major ? PCB.gridMajor : PCB.gridMinor;
    ctx.lineWidth = major ? 1 : 0.6;
    ctx.beginPath();
    ctx.moveTo(b.x, y);
    ctx.lineTo(b.x + b.w, y);
    ctx.stroke();
  }

  ctx.restore();

  // Board edge bevel + mounting holes.
  ctx.strokeStyle = PCB.bevel;
  ctx.lineWidth = 1.4;
  roundRect(ctx, b.x + 0.5, b.y + 0.5, b.w - 1, b.h - 1, 16);
  ctx.stroke();

  const holes: Point[] = [
    { x: b.x + 30, y: b.y + 30 },
    { x: b.x + b.w - 30, y: b.y + 30 },
    { x: b.x + 30, y: b.y + b.h - 30 },
    { x: b.x + b.w - 30, y: b.y + b.h - 30 }
  ];

  for (const hole of holes) {
    ctx.beginPath();
    ctx.arc(hole.x, hole.y, 11, 0, Math.PI * 2);
    ctx.fillStyle = PCB.gold;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(hole.x, hole.y, 5, 0, Math.PI * 2);
    ctx.fillStyle = PCB.shadow;
    ctx.fill();
  }

  // Silkscreen legends.
  ctx.fillStyle = PCB.silk;
  ctx.font = `600 13px ${MONO}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText('GHOSTRIG STUDIO', b.x + 54, b.y + 34);
  ctx.fillStyle = PCB.silkDim;
  ctx.font = `10px ${MONO}`;
  ctx.fillText('C# FABRICATION · REV 0.1', b.x + 54, b.y + 50);

  ctx.textAlign = 'right';
  ctx.fillStyle = PCB.silkDim;
  ctx.fillText(scene.caption.toUpperCase(), b.x + b.w - 54, b.y + b.h - 34);
  ctx.fillStyle = PCB.gold;
  ctx.fillText('RoHS · 2-LAYER · 35µm CU', b.x + b.w - 54, b.y + b.h - 48);
}

function pointAt(points: Point[], t: number): Point {
  const lengths: number[] = [];
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    const length = Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
    lengths.push(length);
    total += length;
  }

  let remaining = total * t;
  for (let i = 0; i < lengths.length; i++) {
    if (remaining <= lengths[i]) {
      const ratio = lengths[i] === 0 ? 0 : remaining / lengths[i];
      return {
        x: points[i].x + (points[i + 1].x - points[i].x) * ratio,
        y: points[i].y + (points[i + 1].y - points[i].y) * ratio
      };
    }
    remaining -= lengths[i];
  }

  return points[points.length - 1];
}

function tracePath(ctx: CanvasRenderingContext2D, trace: SceneTrace) {
  ctx.beginPath();
  ctx.moveTo(trace.points[0].x, trace.points[0].y);
  for (let i = 1; i < trace.points.length; i++) {
    ctx.lineTo(trace.points[i].x, trace.points[i].y);
  }
}

function drawTraces(
  ctx: CanvasRenderingContext2D,
  traces: SceneTrace[],
  selected: string | null,
  hovered: string | null,
  time: number
) {
  for (const trace of traces) {
    const color = SIGNAL_COLORS[trace.signal];
    const active = (selected && (trace.fromId === selected || trace.toId === selected)) || hovered === trace.id;

    // Copper shadow.
    ctx.strokeStyle = 'rgba(0,0,0,0.45)';
    ctx.lineWidth = active ? 5 : 4;
    tracePath(ctx, trace);
    ctx.stroke();

    ctx.strokeStyle = color;
    ctx.globalAlpha = active ? 1 : 0.72;
    ctx.lineWidth = active ? 2.6 : 1.9;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    tracePath(ctx, trace);
    ctx.stroke();
    ctx.globalAlpha = 1;

    // Vias at both ends.
    for (const end of [trace.points[0], trace.points[trace.points.length - 1]]) {
      ctx.beginPath();
      ctx.arc(end.x, end.y, 3, 0, Math.PI * 2);
      ctx.fillStyle = PCB.goldDark;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(end.x, end.y, 1.6, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
    }

    if (active) {
      const pulse = pointAt(trace.points, (time / 1400) % 1);
      ctx.beginPath();
      ctx.arc(pulse.x, pulse.y, 4.4, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.shadowColor = color;
      ctx.shadowBlur = 12;
      ctx.fill();
      ctx.shadowBlur = 0;
    }

    if (trace.label) {
      const anchor = trace.points[Math.min(1, trace.points.length - 1)];
      ctx.font = `9px ${MONO}`;
      ctx.textAlign = 'left';
      ctx.fillStyle = 'rgba(234,244,238,0.55)';
      ctx.fillText(trace.label, anchor.x + 6, anchor.y - 6);
      ctx.textAlign = 'left';
    }
  }
}

function drawNode(ctx: CanvasRenderingContext2D, node: SceneNode, selected: boolean, hovered: boolean) {
  ctx.save();
  ctx.globalAlpha = node.dim ? 0.55 : 1;

  // IC shadow.
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  roundRect(ctx, node.x + 4, node.y + 6, node.w, node.h, 6);
  ctx.fill();

  // Epoxy body.
  const gradient = ctx.createLinearGradient(node.x, node.y, node.x, node.y + node.h);
  gradient.addColorStop(0, PCB.icHeader);
  gradient.addColorStop(0.42, PCB.ic);
  gradient.addColorStop(1, '#121618');
  ctx.fillStyle = gradient;
  roundRect(ctx, node.x, node.y, node.w, node.h, 5);
  ctx.fill();

  ctx.strokeStyle = selected ? PCB.gold : PCB.icBorder;
  ctx.lineWidth = selected ? 1.8 : 1;
  roundRect(ctx, node.x + 0.5, node.y + 0.5, node.w - 1, node.h - 1, 5);
  ctx.stroke();

  if (selected || hovered) {
    ctx.strokeStyle = selected ? 'rgba(232,188,68,0.35)' : 'rgba(148,200,172,0.18)';
    ctx.lineWidth = 4;
    roundRect(ctx, node.x - 2, node.y - 2, node.w + 4, node.h + 4, 7);
    ctx.stroke();
  }

  // Designator notch + silkscreen.
  ctx.fillStyle = PCB.silkDim;
  ctx.font = `9px ${MONO}`;
  ctx.textAlign = 'left';
  ctx.fillText(node.designator, node.x + 12, node.y + 16);

  ctx.fillStyle = PCB.silk;
  ctx.font = `600 13px ${MONO}`;
  ctx.fillText(truncate(ctx, node.title, node.w - 60), node.x + 12, node.y + 36);

  ctx.fillStyle = PCB.silkDim;
  ctx.font = `10px ${MONO}`;
  if (node.subtitle) {
    ctx.fillText(truncate(ctx, node.subtitle, node.w - 24), node.x + 12, node.y + 53);
  }

  const meta = node.meta.join(' · ');
  if (meta) {
    ctx.fillStyle = 'rgba(148,188,168,0.62)';
    ctx.font = `9px ${MONO}`;
    ctx.fillText(truncate(ctx, meta, node.w - 24), node.x + 12, node.y + node.h - 10);
  }

  for (let i = 0; i < node.lines.length; i++) {
    ctx.fillStyle = 'rgba(214,232,222,0.72)';
    ctx.font = `10px ${MONO}`;
    ctx.fillText(truncate(ctx, node.lines[i], node.w - 24), node.x + 12, node.y + 70 + i * 13);
  }

  // Pin-1 gold dot.
  ctx.beginPath();
  ctx.arc(node.x + node.w - 14, node.y + 12, 3, 0, Math.PI * 2);
  ctx.fillStyle = PCB.gold;
  ctx.fill();

  // Fault LED.
  if (node.severity) {
    const color = SEVERITY[node.severity];
    ctx.beginPath();
    ctx.arc(node.x + node.w - 28, node.y + 12, 3.4, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.shadowColor = color;
    ctx.shadowBlur = 8;
    ctx.fill();
    ctx.shadowBlur = 0;
  }

  // Edge pads.
  for (const pad of node.pads) {
    const color = SIGNAL_COLORS[pad.signal];
    ctx.fillStyle = PCB.gold;
    roundRect(ctx, pad.x - 4, pad.y - 7, 8, 14, 2);
    ctx.fill();
    ctx.fillStyle = color;
    roundRect(ctx, pad.x - 1.6, pad.y - 3.4, 3.2, 6.8, 1);
    ctx.fill();
  }

  if (node.isEntry || node.isExit) {
    ctx.fillStyle = node.isEntry ? '#76ff84' : '#ff911c';
    ctx.font = `8px ${MONO}`;
    ctx.textAlign = 'right';
    ctx.fillText(node.isEntry ? 'ENTRY' : 'EXIT', node.x + node.w - 40, node.y + 15);
    ctx.textAlign = 'left';
  }

  ctx.restore();
}

export function PcbCanvas({ scene, selected, onSelect, onOpen }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const sizeRef = useRef({ w: 0, h: 0 });
  const [view, setView] = useState<View>({ x: 40, y: 40, k: 1 });
  const [hovered, setHovered] = useState<string | null>(null);
  const dragRef = useRef<
    | { mode: 'pan'; startX: number; startY: number; originX: number; originY: number }
    | { mode: 'idle'; startX: number; startY: number; moved: boolean }
    | null
  >(null);

  const fitRef = useRef<() => void>(() => {});

  const fit = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const b = nodeBounds(scene);
    const w = sizeRef.current.w || canvas.clientWidth || 1200;
    const h = sizeRef.current.h || canvas.clientHeight || 800;
    // Never fit to a zero-sized stage, and never shrink past the point where
    // silkscreen text stops being readable — panning beats illegible type.
    const k = Math.max(0.45, Math.min(w / b.w, h / b.h, 1.15));
    setView({ x: (w - b.w * k) / 2 - b.x * k, y: (h - b.h * k) / 2 - b.y * k, k });
  }, [scene]);

  fitRef.current = fit;

  useEffect(() => {
    fit();
  }, [fit]);

  // Canvas sizing follows the panel.
  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;

    const resize = () => {
      const rect = wrap.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      const changed = sizeRef.current.w !== rect.width || sizeRef.current.h !== rect.height;
      sizeRef.current = { w: rect.width, h: rect.height };
      canvas.width = Math.max(1, Math.floor(rect.width * dpr));
      canvas.height = Math.max(1, Math.floor(rect.height * dpr));
      canvas.style.width = `${rect.width}px`;
      canvas.style.height = `${rect.height}px`;

      // The first fit happens before the stage is measured; refit once a real
      // size is known so the board is never framed against a zero-size canvas.
      if (changed && rect.width > 0 && rect.height > 0) {
        fitRef.current();
      }
    };

    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(wrap);
    return () => observer.disconnect();
  }, []);

  const stateRef = useRef({ scene, selected, hovered, view });
  stateRef.current = { scene, selected, hovered, view };

  // Render loop: static frame plus signal pulses on the selected net.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let raf = 0;

    const render = (time: number) => {
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const dpr = window.devicePixelRatio || 1;
      const { scene: current, selected: selectedId, hovered: hoveredId, view: v } = stateRef.current;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = PCB.void;
      ctx.fillRect(0, 0, canvas.clientWidth, canvas.clientHeight);

      ctx.save();
      ctx.translate(v.x, v.y);
      ctx.scale(v.k, v.k);

      drawBoard(ctx, current);
      drawTraces(ctx, current.traces, selectedId, hoveredId, time);

      for (const node of current.nodes) {
        drawNode(ctx, node, node.id === selectedId, node.id === hoveredId);
      }

      ctx.restore();
      raf = requestAnimationFrame(render);
    };

    raf = requestAnimationFrame(render);
    return () => cancelAnimationFrame(raf);
  }, []);

  const toScene = useCallback(
    (clientX: number, clientY: number): Point => {
      const rect = canvasRef.current!.getBoundingClientRect();
      return {
        x: (clientX - rect.left - view.x) / view.k,
        y: (clientY - rect.top - view.y) / view.k
      };
    },
    [view]
  );

  const hitNode = useCallback(
    (p: Point): SceneNode | undefined =>
      [...scene.nodes].reverse().find((n) => p.x >= n.x && p.x <= n.x + n.w && p.y >= n.y && p.y <= n.y + n.h),
    [scene]
  );

  const hitTrace = useCallback(
    (p: Point): SceneTrace | undefined => {
      const threshold = 7 / view.k;
      return scene.traces.find((trace) => {
        for (let i = 1; i < trace.points.length; i++) {
          const a = trace.points[i - 1];
          const b = trace.points[i];
          const lengthSq = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
          if (lengthSq === 0) continue;
          const t = Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / lengthSq));
          const distance = Math.hypot(p.x - (a.x + t * (b.x - a.x)), p.y - (a.y + t * (b.y - a.y)));
          if (distance < threshold) return true;
        }
        return false;
      });
    },
    [scene, view.k]
  );

  // Non-passive wheel listener so the canvas can own zoom.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const px = event.clientX - rect.left;
      const py = event.clientY - rect.top;

      setView((current) => {
        const factor = Math.exp(-event.deltaY * 0.0015);
        const k = Math.max(0.25, Math.min(2.6, current.k * factor));
        const ratio = k / current.k;
        return { k, x: px - (px - current.x) * ratio, y: py - (py - current.y) * ratio };
      });
    };

    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, []);

  return (
    <div className="stage" ref={wrapRef}>
      <canvas
        ref={canvasRef}
        className="stage-canvas"
        onPointerDown={(event) => {
          canvasRef.current?.setPointerCapture(event.pointerId);
          const node = hitNode(toScene(event.clientX, event.clientY));
          if (node) {
            dragRef.current = { mode: 'idle', startX: event.clientX, startY: event.clientY, moved: false };
            onSelect(node.id);
            return;
          }

          const trace = hitTrace(toScene(event.clientX, event.clientY));
          if (trace?.fromId) {
            onSelect(trace.fromId);
            return;
          }

          dragRef.current = {
            mode: 'pan',
            startX: event.clientX,
            startY: event.clientY,
            originX: view.x,
            originY: view.y
          };
          onSelect(null);
        }}
        onPointerMove={(event) => {
          const drag = dragRef.current;
          if (drag?.mode === 'pan') {
            setView((current) => ({
              ...current,
              x: drag.originX + (event.clientX - drag.startX),
              y: drag.originY + (event.clientY - drag.startY)
            }));
            return;
          }

          const point = toScene(event.clientX, event.clientY);
          const node = hitNode(point);
          const trace = node ? undefined : hitTrace(point);
          const next = node?.id ?? trace?.id ?? null;
          if (next !== hovered) setHovered(next);
        }}
        onPointerUp={() => {
          dragRef.current = null;
        }}
        onDoubleClick={(event) => {
          const node = hitNode(toScene(event.clientX, event.clientY));
          if (node) onOpen(node.id);
        }}
        onPointerLeave={() => setHovered(null)}
      />
      <div className="stage-controls">
        <button type="button" onClick={() => setView((v) => ({ ...v, k: Math.min(2.6, v.k * 1.2) }))} title="Zoom in">
          +
        </button>
        <button type="button" onClick={() => setView((v) => ({ ...v, k: Math.max(0.25, v.k / 1.2) }))} title="Zoom out">
          −
        </button>
        <button type="button" onClick={fit} title="Fit board">
          ⤢
        </button>
      </div>
      {scene.nodes.length === 0 && <div className="stage-empty">No packages on this board.</div>}
      <div className="stage-hint">drag to pan · wheel to zoom · double-click to open</div>
    </div>
  );
}
