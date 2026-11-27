import type { Atlas, Board, BoardSummary, Fault, Netlist, Signal } from './types';

export const SIGNAL_COLORS: Record<Signal, string> = {
  execution: '#ff911c',
  integer: '#40afff',
  float: '#26e0c6',
  boolean: '#f55248',
  string: '#76ff84',
  object: '#ba76ff',
  array: '#ffd630',
  task: '#ff6fd8',
  void: '#93a89d'
};

export const SIGNAL_LABELS: Record<Signal, string> = {
  execution: 'EXEC',
  integer: 'INT',
  float: 'FLOAT',
  boolean: 'BOOL',
  string: 'STR',
  object: 'OBJ',
  array: 'ARRAY',
  task: 'TASK',
  void: 'VOID'
};

export interface Point {
  x: number;
  y: number;
}

export interface Pad {
  id: string;
  x: number;
  y: number;
  signal: Signal;
  dir: 'in' | 'out';
}

export interface SceneNode {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  designator: string;
  title: string;
  subtitle: string;
  meta: string[];
  lines: string[];
  severity?: 'error' | 'warning' | 'info';
  dim?: boolean;
  pads: Pad[];
  isEntry?: boolean;
  isExit?: boolean;
}

export interface SceneTrace {
  id: string;
  points: Point[];
  signal: Signal;
  label?: string;
  fromId?: string;
  toId?: string;
  kind: string;
}

export interface Scene {
  nodes: SceneNode[];
  traces: SceneTrace[];
  kind: 'atlas' | 'board' | 'netlist' | 'empty';
  caption: string;
}

export const EMPTY_SCENE: Scene = { nodes: [], traces: [], kind: 'empty', caption: '' };

export function severityRank(faults: Fault[]): 'error' | 'warning' | 'info' | undefined {
  if (faults.some((f) => f.severity === 'error')) return 'error';
  if (faults.some((f) => f.severity === 'warning')) return 'warning';
  if (faults.length > 0) return 'info';
  return undefined;
}

/** Orthogonal trace with 45° chamfers, the way the prototype routes copper. */
function route(a: Point, b: Point): Point[] {
  if (Math.abs(b.y - a.y) < 2) {
    return [a, b];
  }

  const span = Math.abs(b.x - a.x);
  const midX = span > 150 ? (a.x + b.x) / 2 : Math.min(a.x, b.x) - 42;
  const sy = Math.sign(b.y - a.y);
  const c = Math.max(
    2,
    Math.min(16, Math.abs(b.y - a.y) / 2, Math.abs(midX - a.x) / 2 || 16, Math.abs(b.x - midX) / 2 || 16)
  );

  return [
    a,
    { x: midX - Math.sign(midX - a.x) * c, y: a.y },
    { x: midX, y: a.y + sy * c },
    { x: midX, y: b.y - sy * c },
    { x: midX + Math.sign(b.x - midX) * c, y: b.y },
    b
  ];
}

function routeVertical(a: Point, b: Point): Point[] {
  if (Math.abs(b.x - a.x) < 2) {
    return [a, b];
  }

  const midY = Math.abs(b.y - a.y) > 130 ? (a.y + b.y) / 2 : Math.max(a.y, b.y) + 46;
  const sx = Math.sign(b.x - a.x);
  const dir = Math.sign(b.y - midY) || 1;
  const c = Math.max(2, Math.min(14, Math.abs(b.x - a.x) / 2, Math.abs(b.y - midY) / 2 || 14));

  return [
    a,
    { x: a.x, y: midY - dir * c },
    { x: a.x + sx * c, y: midY },
    { x: b.x - sx * c, y: midY },
    { x: b.x, y: midY + dir * c },
    b
  ];
}

function routeLoopVertical(a: Point, b: Point, channelX: number): Point[] {
  return [a, { x: a.x + 20, y: a.y + 20 }, { x: channelX, y: a.y + 20 }, { x: channelX, y: b.y + 20 }, { x: b.x + 20, y: b.y + 20 }, b];
}

function routeBack(a: Point, b: Point): Point[] {
  const midY = Math.max(a.y, b.y) + 54;
  return [a, { x: a.x + 18, y: a.y + 18 }, { x: a.x + 18, y: midY }, { x: b.x - 18, y: midY }, { x: b.x - 18, y: b.y + 18 }, b];
}

// ---------------------------------------------------------------------------
// Chassis: every type is an IC, every dependency a copper trace.
// ---------------------------------------------------------------------------
function shortNamespace(namespace: string): string {
  if (!namespace) return 'global';
  const parts = namespace.split('.');
  return parts.length <= 2 ? namespace : `…${parts.slice(-2).join('.')}`;
}

export function atlasScene(atlas: Atlas): Scene {
  const sorted = [...atlas.types].sort(
    (a, b) =>
      `${a.project}/${a.namespace}/${a.name}`.localeCompare(`${b.project}/${b.namespace}/${b.name}`)
  );

  const groups: { key: string; items: BoardSummary[] }[] = [];
  for (const type of sorted) {
    const key = `${type.project} · ${type.namespace || 'global'}`;
    const last = groups[groups.length - 1];
    if (last && last.key === key) {
      last.items.push(type);
    } else {
      groups.push({ key, items: [type] });
    }
  }

  const nodeW = 250;
  const nodeH = 96;
  const gapX = 96;
  const gapY = 52;
  const rowsPerColumn = 4;

  const nodes: SceneNode[] = [];
  const positions = new Map<string, Point>();
  let column = 0;
  let designator = 1;

  for (const group of groups) {
    const columns = Math.ceil(group.items.length / rowsPerColumn) || 1;
    group.items.forEach((type, index) => {
      const localColumn = Math.floor(index / rowsPerColumn);
      const row = index % rowsPerColumn;
      const x = (column + localColumn) * (nodeW + gapX);
      const y = row * (nodeH + gapY);

      const faults = atlas.faults.filter(
        (f) => f.member?.startsWith(`${type.namespace}.${type.name}`) || false
      );

      nodes.push({
        id: type.id,
        x,
        y,
        w: nodeW,
        h: nodeH,
        designator: `U${String(designator++).padStart(2, '0')}`,
        title: type.name,
        subtitle: `${type.kind} · ${shortNamespace(type.namespace)}`,
        meta: [`${type.memberCount} pins`, `${type.faultCount} faults`],
        lines: [],
        severity: type.errorCount > 0 ? 'error' : type.faultCount > 0 ? 'warning' : severityRank(faults),
        dim: false,
        pads: []
      });

      positions.set(type.id, { x, y });
    });

    column += columns;
  }

  const traces: SceneTrace[] = [];
  for (const edge of atlas.edges) {
    const from = positions.get(edge.from);
    const to = positions.get(edge.to);
    if (!from || !to) continue;

    const a = { x: from.x + nodeW, y: from.y + nodeH / 2 };
    const b = { x: to.x, y: to.y + nodeH / 2 };

    traces.push({
      id: `${edge.from}>${edge.to}`,
      points: b.x > a.x ? route(a, b) : routeBack(a, b),
      signal: edge.kind === 'inherit' ? 'object' : edge.kind === 'implement' ? 'execution' : 'object',
      fromId: edge.from,
      toId: edge.to,
      kind: edge.kind,
      label: edge.kind === 'reference' ? undefined : edge.kind
    });
  }

  return {
    nodes,
    traces,
    kind: 'atlas',
    caption: `${atlas.types.length} type packages · ${atlas.edges.length} dependency traces`
  };
}

// ---------------------------------------------------------------------------
// Board: one type, its members as ICs, internal references as traces.
// ---------------------------------------------------------------------------
export function boardScene(board: Board): Scene {
  const pins = [...board.pins].sort((a, b) => a.line - b.line || a.name.localeCompare(b.name));
  const nodeW = 268;
  const nodeH = 82;
  const gapX = 120;
  const gapY = 74;
  const columns = pins.length > 9 ? 4 : 3;

  const nodes: SceneNode[] = [];
  const padByPin = new Map<string, Pad>();

  pins.forEach((pin, index) => {
    const col = index % columns;
    const row = Math.floor(index / columns);
    const x = col * (nodeW + gapX);
    const y = row * (nodeH + gapY);

    const pad: Pad = {
      id: pin.id,
      x: pin.direction === 'in' ? x : x + nodeW,
      y: y + nodeH / 2,
      signal: pin.signal,
      dir: pin.direction
    };

    const faults = board.faults.filter((f) => f.member?.endsWith(`.${pin.name}`));

    nodes.push({
      id: pin.id,
      x,
      y,
      w: nodeW,
      h: nodeH,
      designator: `J${String(index + 1).padStart(2, '0')}`,
      title: pin.name,
      subtitle: `${pin.memberKind} → ${pin.typeName}`,
      meta: [`L${pin.line}`, pin.direction === 'in' ? 'input pad' : 'output pad'],
      lines: [],
      severity: pin.referenced ? severityRank(faults) : 'warning',
      dim: !pin.referenced,
      pads: [pad]
    });

    padByPin.set(pin.id, pad);
  });

  const traces: SceneTrace[] = [];
  for (const trace of board.traces) {
    const a = padByPin.get(trace.fromPin);
    const b = padByPin.get(trace.toPin);
    if (!a || !b) continue;

    traces.push({
      id: trace.id,
      points: route({ x: a.x, y: a.y }, { x: b.x, y: b.y }),
      signal: trace.signal,
      fromId: trace.fromPin,
      toId: trace.toPin,
      kind: trace.kind,
      label: trace.label
    });
  }

  return {
    nodes,
    traces,
    kind: 'board',
    caption: `${board.pins.length} pads · ${board.traces.length} internal traces · ${board.traces.length === 0 ? 'no intra-type coupling' : 'coupled'}`,
  };
}

// ---------------------------------------------------------------------------
// Netlist: Roslyn control-flow graph as a chain of execution ICs.
// ---------------------------------------------------------------------------
export function netlistScene(netlist: Netlist): Scene {
  const byId = new Map(netlist.nodes.map((n) => [n.id, n]));
  const distance = new Map<string, number>();

  const queue = netlist.nodes.filter((n) => n.isEntry).map((n) => n.id);
  queue.forEach((id) => distance.set(id, 0));

  while (queue.length > 0) {
    const id = queue.shift()!;
    const node = byId.get(id);
    const depth = distance.get(id) ?? 0;

    for (const edge of node?.outgoing ?? []) {
      if (!byId.has(edge.target) || distance.has(edge.target)) continue;
      distance.set(edge.target, depth + 1);
      queue.push(edge.target);
    }
  }

  let maxDepth = 0;
  distance.forEach((d) => (maxDepth = Math.max(maxDepth, d)));
  for (const node of netlist.nodes) {
    if (!distance.has(node.id)) {
      distance.set(node.id, maxDepth + 1);
    }
  }

  const layers = new Map<number, Netlist['nodes']>();
  for (const node of netlist.nodes) {
    const depth = distance.get(node.id) ?? 0;
    const bucket = layers.get(depth) ?? [];
    bucket.push(node);
    layers.set(depth, bucket);
  }

  const nodeW = 320;
  const nodeH = 104;
  const gapX = 44;
  const gapY = 76;
  const maxColumns = Math.max(1, ...Array.from(layers.values(), (bucket) => bucket.length));

  const nodes: SceneNode[] = [];
  const center = new Map<string, Point>();

  // Vertical signal flow: depth runs down the panel, siblings sit side by side.
  [...layers.entries()]
    .sort((a, b) => a[0] - b[0])
    .forEach(([depth, bucket]) => {
      bucket.forEach((block, column) => {
        const x = column * (nodeW + gapX);
        const y = depth * (nodeH + gapY);
        const ops = block.operations.slice(0, 2);
        const rest = block.operations.length - ops.length;

        nodes.push({
          id: block.id,
          x,
          y,
          w: nodeW,
          h: nodeH,
          designator: block.id,
          title: block.isEntry ? 'ENTRY' : block.isExit ? 'EXIT' : block.kind,
          subtitle: ops[0] ?? (block.branch ? `if ${block.branch}` : block.region.toLowerCase()),
          meta: [`L${block.line}`, `${block.steps} steps`, block.calls > 0 ? `${block.calls} call(s)` : 'no calls'],
          lines: [...ops.slice(1), rest > 0 ? `+${rest} more op(s)` : ''].filter(Boolean),
          severity: undefined,
          pads: [
            { id: `${block.id}:in`, x: x + nodeW / 2, y, signal: 'execution', dir: 'in' },
            { id: `${block.id}:out`, x: x + nodeW / 2, y: y + nodeH, signal: 'execution', dir: 'out' }
          ],
          isEntry: block.isEntry,
          isExit: block.isExit
        });

        center.set(block.id, { x, y });
      });
    });

  const traces: SceneTrace[] = [];
  const channelX = maxColumns * (nodeW + gapX) + 24;

  for (const block of netlist.nodes) {
    const from = center.get(block.id);
    if (!from) continue;

    for (const edge of block.outgoing) {
      const to = center.get(edge.target);
      if (!to) continue;

      const a = { x: from.x + nodeW / 2, y: from.y + nodeH };
      const b = { x: to.x + nodeW / 2, y: to.y };
      const isLoop = b.y <= a.y + 8;

      traces.push({
        id: `${block.id}>${edge.target}:${edge.label}`,
        points: isLoop ? routeLoopVertical(a, b, channelX) : routeVertical(a, b),
        signal: edge.label === 'exit' ? 'void' : edge.label === 'false' ? 'boolean' : 'execution',
        fromId: block.id,
        toId: edge.target,
        kind: edge.label,
        label: edge.label
      });
    }
  }

  return {
    nodes,
    traces,
    kind: 'netlist',
    caption: `${netlist.nodes.length} basic blocks · ${netlist.metrics.calls} calls · ${netlist.metrics.steps} est. steps`,
  };
}
