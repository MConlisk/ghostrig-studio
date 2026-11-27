import type { Atlas, Board, BoardSummary, Fault, Netlist, Signal } from './types.ts';
import type { BootReport } from './hw/bios';
import type { Rig, Subsystem } from './hw/rig';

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

/** Discrete part drawn for a non-method member. */
export type ComponentSymbol =
  | 'resistor'
  | 'capacitor'
  | 'led'
  | 'memory'
  | 'crystal'
  | 'header'
  | 'network'
  | 'jumper'
  | 'socket'
  | 'testpoint';

export const SYMBOL_LABELS: Record<ComponentSymbol, string> = {
  resistor: 'resistor',
  capacitor: 'capacitor',
  led: 'LED',
  memory: 'flash',
  crystal: 'crystal',
  header: 'header',
  network: 'network',
  jumper: 'jumper',
  socket: 'socket',
  testpoint: 'test point'
};

export const SYMBOL_PREFIX: Record<ComponentSymbol, string> = {
  resistor: 'R',
  capacitor: 'C',
  led: 'D',
  memory: 'M',
  crystal: 'Y',
  header: 'J',
  network: 'RN',
  jumper: 'JP',
  socket: 'X',
  testpoint: 'TP'
};

export type Variant = 'card' | 'ic' | 'component' | 'block' | 'seated' | 'socket';

/** A subsystem band painted on the motherboard, behind its sockets. */
export interface Zone {
  id: Subsystem;
  label: string;
  caption: string;
  tint: string;
  x: number;
  y: number;
  w: number;
  h: number;
  status: 'ok' | 'empty' | 'fault';
}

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
  variant: Variant;
  symbol?: ComponentSymbol;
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

export interface Slot {
  x: number;
  y: number;
  w: number;
  h: number;
  index: number;
}

export type PlateKind = 'motherboard' | 'card' | 'die';

export interface Plate {
  kind: PlateKind;
  x: number;
  y: number;
  w: number;
  h: number;
  designator: string;
  title: string;
  subtitle: string;
  slots: Slot[];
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
  plates: Plate[];
  nodes: SceneNode[];
  traces: SceneTrace[];
  kind: 'rig' | 'rack' | 'card' | 'die' | 'empty';
  caption: string;
  /** Subsystem bands, only on a rig's motherboard. */
  zones?: Zone[];
}

export const EMPTY_SCENE: Scene = { plates: [], nodes: [], traces: [], zones: [], kind: 'empty', caption: '' };

export function severityRank(faults: Fault[]): 'error' | 'warning' | 'info' | undefined {
  if (faults.some((f) => f.severity === 'error')) return 'error';
  if (faults.some((f) => f.severity === 'warning')) return 'warning';
  if (faults.length > 0) return 'info';
  return undefined;
}

export function isMethod(kind: string): boolean {
  return kind === 'method' || kind === 'constructor';
}

/** Which discrete part stands in for a field, property, event or constant. */
export function symbolFor(memberKind: string, signal: Signal): ComponentSymbol {
  if (memberKind === 'event') return 'header';
  if (memberKind === 'constant') return 'testpoint';

  switch (signal) {
    case 'integer':
      return 'resistor';
    case 'float':
      return 'capacitor';
    case 'boolean':
      return 'led';
    case 'string':
      return 'memory';
    case 'array':
      return 'network';
    case 'task':
      return 'crystal';
    case 'object':
      return 'socket';
    default:
      return 'testpoint';
  }
}

function shortNamespace(namespace: string): string {
  if (!namespace) return 'global';
  const parts = namespace.split('.');
  return parts.length <= 2 ? namespace : `…${parts.slice(-2).join('.')}`;
}

function shortTitle(name: string, keep = 3): string {
  const parts = name.split('.');
  return parts.slice(-keep).join('.');
}

/** Orthogonal trace with 45° chamfers, the way the prototype routes copper. */
function route(a: Point, b: Point): Point[] {
  if (Math.abs(b.y - a.y) < 2) {
    return [a, b];
  }

  const span = Math.abs(b.x - a.x);
  const midX = span > 150 ? (a.x + b.x) / 2 : Math.min(a.x, b.x) - 46;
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

// ---------------------------------------------------------------------------
// Rig: the machine the drivers run on. One board, subsystem zones, sockets,
// and the part in each socket. Nothing here is decorative: the parts are the
// rig's own data, and the zones are the subsystems it advertises.
// ---------------------------------------------------------------------------

const RIG_BOARD_W = 1240;
const RIG_BOARD_H = 900;
/** The backplane bus runs along the bottom edge; every socket stub joins it. */
const RIG_BUS_Y = 852;

interface ZonePlan {
  subsystem: Subsystem;
  label: string;
  caption: string;
  tint: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

const RIG_ZONES: ZonePlan[] = [
  { subsystem: 'compute', label: 'CPU', caption: 'processor · memory', tint: '#e8bc44', x: 26, y: 104, w: 360, h: 356 },
  { subsystem: 'graphics', label: 'GFX', caption: 'graphics', tint: '#ff911c', x: 402, y: 104, w: 470, h: 356 },
  { subsystem: 'network', label: 'NET', caption: 'network', tint: '#40afff', x: 888, y: 104, w: 326, h: 356 },
  { subsystem: 'storage', label: 'STO', caption: 'storage', tint: '#26e0c6', x: 26, y: 476, w: 360, h: 300 },
  { subsystem: 'audio', label: 'SND', caption: 'audio', tint: '#ff6fd8', x: 402, y: 476, w: 240, h: 300 },
  { subsystem: 'io', label: 'IO', caption: 'serial', tint: '#76ff84', x: 658, y: 476, w: 246, h: 300 },
  { subsystem: 'logic', label: 'LOGIC', caption: 'firmware · clock', tint: '#ba76ff', x: 920, y: 476, w: 294, h: 300 }
];

/** Socket footprints, in board coordinates. A socket is a bay, not a part. */
const SOCKET_BOX: Record<string, { x: number; y: number; w: number; h: number }> = {
  CPU1: { x: 52, y: 164, w: 196, h: 186 },
  MEM1: { x: 52, y: 368, w: 310, h: 62 },
  GFX1: { x: 428, y: 170, w: 418, h: 206 },
  NET1: { x: 912, y: 170, w: 278, h: 168 },
  STO1: { x: 52, y: 540, w: 310, h: 176 },
  SND1: { x: 428, y: 540, w: 192, h: 108 },
  IO1: { x: 682, y: 540, w: 198, h: 150 }
};

/** The last socket in a zone hangs off the right edge, so it routes left. */
function channelFor(plan: ZonePlan): number {
  return plan.x + plan.w + 8 <= RIG_BOARD_W - 16 ? plan.x + plan.w + 8 : plan.x - 8;
}

function capabilityText(part: { capabilities: { name: string; value: number | string; unit?: string }[] }): string[] {
  return part.capabilities
    .slice(0, 2)
    .map((c) => `${c.name} ${c.value}${c.unit ? ` ${c.unit}` : ''}`);
}

/**
 * Project a rig onto the scene grammar.
 *
 * A missing part is drawn, not omitted: an empty socket in the audio bay is a
 * fact about *this* machine, and a part with no driver is drawn with an amber
 * LED rather than quietly looking healthy. The POST report is optional so the
 * board can be drawn before the BIOS has run.
 */
export function rigScene(rig: Rig, report: BootReport | null = null): Scene {
  const reports = new Map((report?.parts ?? []).map((part) => [part.designator, part]));
  const seated = rig.sockets.filter((socket) => socket.part).length;

  const zones: Zone[] = RIG_ZONES.map((plan) => {
    const inZone = rig.sockets.filter((socket) => socket.subsystem === plan.subsystem);
    const fault = inZone.some((socket) => reports.get(socket.designator)?.ok === false);
    const vacant = inZone.length > 0 && inZone.every((socket) => !socket.part);

    return {
      id: plan.subsystem,
      label: plan.label,
      caption: plan.caption,
      tint: plan.tint,
      x: plan.x,
      y: plan.y,
      w: plan.w,
      h: plan.h,
      status: fault ? 'fault' : vacant ? 'empty' : 'ok'
    };
  });

  const nodes: SceneNode[] = [];
  const traces: SceneTrace[] = [];

  for (const socket of rig.sockets) {
    const box = SOCKET_BOX[socket.designator];
    const plan = RIG_ZONES.find((zone) => zone.subsystem === socket.subsystem);
    if (!box || !plan) continue;

    const part = socket.part;
    const post = reports.get(socket.designator);

    nodes.push({
      id: socket.designator,
      x: box.x,
      y: box.y,
      w: box.w,
      h: box.h,
      variant: part ? 'seated' : 'socket',
      symbol: 'socket',
      designator: socket.designator,
      title: part ? part.model : 'EMPTY',
      subtitle: `${socket.bus.toUpperCase()} · ${socket.width}-wide`,
      meta: part ? capabilityText(part) : [],
      lines: part
        ? [
            part.driver ? `driver ${part.driver}` : 'no driver · inert',
            post
              ? post.ok
                ? `POST ok · ${post.entryPoints[0] ?? 'no entry point'}`
                : 'POST halted'
              : 'not posted'
          ]
        : ['no part seated'],
      severity: post && !post.ok ? 'error' : undefined,
      dim: !part,
      pads: []
    });

    const from = { x: box.x + box.w / 2, y: box.y + box.h + 8 };
    const channel = channelFor(plan);

    traces.push({
      id: `bus:${socket.designator}`,
      points: [
        from,
        { x: from.x, y: from.y + 12 },
        { x: channel, y: from.y + 12 },
        { x: channel, y: RIG_BUS_Y }
      ],
      signal: 'integer',
      fromId: socket.designator,
      toId: 'BUS',
      kind: 'bus'
    });
  }

  const posted = report ? !report.halted : null;

  nodes.push(
    {
      id: 'BIOS',
      x: 948,
      y: 548,
      w: 238,
      h: 92,
      variant: 'component',
      symbol: 'memory',
      designator: 'U1',
      title: 'GHOSTRIG BIOS 1.0',
      subtitle: 'mask ROM · option ROM loader',
      meta: [`${report?.installed.length ?? 0} modules`],
      lines: [posted === null ? 'not posted' : posted ? 'POST ok' : 'POST halted'],
      severity: posted === false ? 'error' : undefined,
      pads: []
    },
    {
      id: 'CLK1',
      x: 948,
      y: 668,
      w: 150,
      h: 64,
      variant: 'component',
      symbol: 'crystal',
      designator: 'Y1',
      title: `${(rig.clockHz / 1_000_000).toFixed(0)} MHz`,
      subtitle: 'system oscillator',
      meta: [],
      lines: [],
      pads: []
    }
  );

  traces.push({
    id: 'bus:spine',
    points: [
      { x: 40, y: RIG_BUS_Y },
      { x: 1224, y: RIG_BUS_Y }
    ],
    signal: 'integer',
    kind: 'bus'
  });

  return {
    plates: [
      {
        kind: 'motherboard',
        x: 0,
        y: 0,
        w: RIG_BOARD_W,
        h: RIG_BOARD_H,
        designator: rig.board.toUpperCase(),
        title: rig.name,
        subtitle: `${seated} parts · ${rig.sockets.length - seated} empty · ${(rig.clockHz / 1_000_000).toFixed(0)} MHz`,
        slots: []
      }
    ],
    zones,
    nodes,
    traces,
    kind: 'rig',
    caption: `${zones.length} zones · ${rig.sockets.length} sockets · ${seated} parts · POST ${posted === null ? 'not run' : posted ? 'ok' : 'halted'}`
  };
}

// ---------------------------------------------------------------------------
// Rack: each namespace is a motherboard, each class a PCI card in a slot.
// ---------------------------------------------------------------------------
export function rackScene(atlas: Atlas): Scene {
  const groups = new Map<string, BoardSummary[]>();
  const ordered: string[] = [];

  for (const type of [...atlas.types].sort(
    (a, b) => `${a.project}/${a.namespace}/${a.name}`.localeCompare(`${b.project}/${b.namespace}/${b.name}`)
  )) {
    const key = `${type.project}::${type.namespace || 'global'}`;
    if (!groups.has(key)) {
      groups.set(key, []);
      ordered.push(key);
    }
    groups.get(key)!.push(type);
  }

  const cardW = 176;
  const cardH = 196;
  const slotGap = 34;
  const perRow = 4;

  const linkCount = new Map<string, number>();
  for (const edge of atlas.edges) {
    linkCount.set(edge.from, (linkCount.get(edge.from) ?? 0) + 1);
    linkCount.set(edge.to, (linkCount.get(edge.to) ?? 0) + 1);
  }

  interface BoardPlan {
    key: string;
    project: string;
    namespace: string;
    width: number;
    height: number;
    cards: { card: BoardSummary; x: number; y: number }[];
  }

  const plans: BoardPlan[] = ordered.map((key) => {
    const cards = groups.get(key)!;
    const [project, namespace] = key.split('::');
    const rows = Math.ceil(cards.length / perRow);
    const columns = Math.min(cards.length, perRow);
    const width = Math.max(380, columns * (cardW + slotGap) + 100);
    const height = 92 + rows * (cardH + 46) + 22;

    return {
      key,
      project,
      namespace,
      width,
      height,
      cards: cards.map((card, index) => ({
        card,
        x: 50 + (index % perRow) * (cardW + slotGap),
        y: 76 + Math.floor(index / perRow) * (cardH + 46)
      }))
    };
  });

  // Motherboards sit side by side in a rack, wrapping into rows.
  const rackColumns = plans.length <= 1 ? 1 : plans.length <= 4 ? 2 : 3;
  const cellW = Math.max(...plans.map((plan) => plan.width)) + 74;
  const cellH = Math.max(...plans.map((plan) => plan.height)) + 82;

  const plates: Plate[] = [];
  const nodes: SceneNode[] = [];
  const boxes = new Map<string, { x: number; y: number; w: number; h: number; board: string }>();

  plans.forEach((plan, planIndex) => {
    const boardX = (planIndex % rackColumns) * cellW;
    const boardY = Math.floor(planIndex / rackColumns) * cellH;
    const slots: Slot[] = [];

    plan.cards.forEach((placement, index) => {
      const x = boardX + placement.x;
      const y = boardY + placement.y;

      slots.push({ x, y: y + cardH - 2, w: cardW, h: 16, index: index + 1 });

      const faults = placement.card.faultCount;
      nodes.push({
        id: placement.card.id,
        x,
        y,
        w: cardW,
        h: cardH,
        variant: 'card',
        designator: `PCI${index + 1}`,
        title: placement.card.name,
        subtitle: `${placement.card.kind} · ${placement.card.memberCount} parts`,
        meta: [`${linkCount.get(placement.card.id) ?? 0} bus links`, `${faults} faults`],
        lines: [],
        severity: placement.card.errorCount > 0 ? 'error' : faults > 0 ? 'warning' : undefined,
        pads: []
      });

      boxes.set(placement.card.id, { x, y, w: cardW, h: cardH, board: plan.key });
    });

    plates.push({
      kind: 'motherboard',
      x: boardX,
      y: boardY,
      w: plan.width,
      h: plan.height,
      designator: `MB${String(planIndex + 1).padStart(2, '0')}`,
      title: shortNamespace(plan.namespace),
      subtitle: `${plan.project} · ${plan.cards.length} card(s)`,
      slots
    });
  });

  const traces: SceneTrace[] = [];
  for (const edge of atlas.edges) {
    const from = boxes.get(edge.from);
    const to = boxes.get(edge.to);
    if (!from || !to) continue;

    // Copper only runs inside a board; cross-board links live on the backplane
    // and are counted on each card instead of being drawn as false traces.
    if (from.board !== to.board) continue;

    const a = { x: from.x + from.w + 6, y: from.y + from.h / 2 };
    const b = { x: to.x - 6, y: to.y + to.h / 2 };

    traces.push({
      id: `${edge.from}>${edge.to}`,
      points: b.x > a.x ? route(a, b) : route({ x: from.x, y: from.y + from.h / 2 }, b),
      signal: edge.kind === 'inherit' ? 'object' : edge.kind === 'implement' ? 'execution' : 'object',
      fromId: edge.from,
      toId: edge.to,
      kind: edge.kind,
      label: edge.kind === 'reference' ? undefined : edge.kind
    });
  }

  return {
    plates,
    nodes,
    traces,
    kind: 'rack',
    caption: `${plates.length} motherboard(s) · ${nodes.length} cards · ${atlas.edges.length} bus traces`
  };
}

// ---------------------------------------------------------------------------
// Card: a class PCB. Methods are ICs, state members are discrete components.
// ---------------------------------------------------------------------------
export function cardScene(board: Board): Scene {
  const pins = [...board.pins].sort((a, b) => a.line - b.line || a.name.localeCompare(b.name));
  const methods = pins.filter((pin) => isMethod(pin.memberKind));
  const parts = pins.filter((pin) => !isMethod(pin.memberKind));

  const icW = 244;
  const icH = 96;
  const icGapX = 46;
  const icGapY = 58;
  const partW = 158;
  const partH = 52;
  const partGapX = 26;
  const partGapY = 16;

  const icColumns = Math.min(Math.max(methods.length, 1), 3);
  const icRows = Math.ceil(methods.length / icColumns) || 1;
  const partColumns = Math.min(Math.max(parts.length, 1), 4);
  const partRows = Math.ceil(parts.length / partColumns) || 1;

  const contentW = Math.max(
    icColumns * icW + (icColumns - 1) * icGapX,
    partColumns * partW + (partColumns - 1) * partGapX
  );

  const plateX = 0;
  const plateY = 0;
  const plateW = contentW + 150;
  const plateH = 128 + partRows * (partH + partGapY) + 28 + icRows * (icH + icGapY) + 86;

  const partsTop = plateY + 104;
  const icTop = partsTop + partRows * (partH + partGapY) + 26;
  const contentX = plateX + 74 + (contentW - (partColumns * partW + (partColumns - 1) * partGapX)) / 2;
  const icX = plateX + 74 + (contentW - (icColumns * icW + (icColumns - 1) * icGapX)) / 2;

  const nodes: SceneNode[] = [];
  const pads = new Map<string, Pad>();

  parts.forEach((part, index) => {
    const row = Math.floor(index / partColumns);
    const column = index % partColumns;
    const x = contentX + column * (partW + partGapX);
    const y = partsTop + row * (partH + partGapY);
    const symbol = symbolFor(part.memberKind, part.signal);
    const faults = board.faults.filter((fault) => fault.member?.endsWith(`.${part.name}`));

    const leftPad: Pad = { id: `${part.id}:left`, x, y: y + partH / 2, signal: part.signal, dir: 'in' };
    const rightPad: Pad = { id: `${part.id}:right`, x: x + partW, y: y + partH / 2, signal: part.signal, dir: 'out' };

    nodes.push({
      id: part.id,
      x,
      y,
      w: partW,
      h: partH,
      variant: 'component',
      symbol,
      designator: `${SYMBOL_PREFIX[symbol]}${index + 1}`,
      title: part.name,
      subtitle: part.typeName,
      meta: [`L${part.line}`],
      lines: [],
      severity: part.referenced ? severityRank(faults) : 'warning',
      dim: !part.referenced,
      pads: [leftPad, rightPad]
    });

    pads.set(part.id, leftPad);
    pads.set(`${part.id}:right`, rightPad);
  });

  methods.forEach((method, index) => {
    const row = Math.floor(index / icColumns);
    const column = index % icColumns;
    const x = icX + column * (icW + icGapX);
    const y = icTop + row * (icH + icGapY);
    const faults = board.faults.filter((fault) => fault.member?.endsWith(`.${method.name}`));

    const inPad: Pad = { id: `${method.id}:in`, x, y: y + icH / 2, signal: method.signal, dir: 'in' };
    const outPad: Pad = { id: `${method.id}:out`, x: x + icW, y: y + icH / 2, signal: method.signal, dir: 'out' };

    nodes.push({
      id: method.id,
      x,
      y,
      w: icW,
      h: icH,
      variant: 'ic',
      designator: `U${index + 1}`,
      title: method.name,
      subtitle: `${method.memberKind} → ${method.typeName}`,
      meta: [`L${method.line}`, SIGNAL_LABELS[method.signal]],
      lines: [],
      severity: method.referenced ? severityRank(faults) : 'warning',
      dim: !method.referenced,
      pads: [inPad, outPad]
    });

    pads.set(method.id, inPad);
    pads.set(`${method.id}:out`, outPad);
  });

  const traces: SceneTrace[] = [];
  for (const trace of board.traces) {
    const sourceNode = nodes.find((node) => node.id === trace.fromPin);
    const targetNode = nodes.find((node) => node.id === trace.toPin);
    if (!sourceNode || !targetNode) continue;

    const a = pads.get(`${trace.fromPin}:out`) ?? pads.get(trace.fromPin);
    const b = pads.get(`${trace.toPin}:right`) ?? pads.get(trace.toPin);
    if (!a || !b) continue;

    const targetIsPart = targetNode.variant === 'component';
    const sourcePoint = { x: a.x, y: a.y };
    const targetPoint = { x: targetIsPart ? b.x : b.x, y: b.y };

    traces.push({
      id: trace.id,
      points: route(sourcePoint, targetPoint),
      signal: trace.signal,
      fromId: trace.fromPin,
      toId: trace.toPin,
      kind: trace.kind,
      label: trace.label
    });
  }

  const plate: Plate = {
    kind: 'card',
    x: plateX,
    y: plateY,
    w: plateW,
    h: plateH,
    designator: 'CARD',
    title: board.name,
    subtitle: `${board.kind} · ${shortTitle(board.namespace, 2)}`,
    slots: []
  };

  return {
    plates: [plate],
    nodes,
    traces,
    kind: 'card',
    caption: `${methods.length} IC(s) · ${parts.length} component(s) · ${board.traces.length} internal traces`
  };
}

// ---------------------------------------------------------------------------
// Die: a method's control-flow graph inside its IC package.
// ---------------------------------------------------------------------------
export function dieScene(netlist: Netlist): Scene {
  const byId = new Map(netlist.nodes.map((node) => [node.id, node]));
  const distance = new Map<string, number>();

  const queue = netlist.nodes.filter((node) => node.isEntry).map((node) => node.id);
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
  distance.forEach((depth) => (maxDepth = Math.max(maxDepth, depth)));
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
  const marginX = 76;
  const marginTop = 104;
  const marginBottom = 88;
  const maxColumns = Math.max(1, ...Array.from(layers.values(), (bucket) => bucket.length));
  const totalRows = Math.max(1, Math.max(...Array.from(distance.values(), (depth) => depth)) + 1);

  const nodes: SceneNode[] = [];
  const centers = new Map<string, Point>();

  [...layers.entries()]
    .sort((a, b) => a[0] - b[0])
    .forEach(([depth, bucket]) => {
      bucket.forEach((block, column) => {
        const x = marginX + column * (nodeW + gapX);
        const y = marginTop + depth * (nodeH + gapY);
        const ops = block.operations.slice(0, 2);
        const rest = block.operations.length - ops.length;

        nodes.push({
          id: block.id,
          x,
          y,
          w: nodeW,
          h: nodeH,
          variant: 'block',
          designator: block.id,
          title: block.isEntry ? 'ENTRY' : block.isExit ? 'EXIT' : block.kind,
          subtitle: ops[0] ?? (block.branch ? `if ${block.branch}` : block.region.toLowerCase()),
          meta: [`L${block.line}`, `${block.steps} steps`, block.calls > 0 ? `${block.calls} call(s)` : 'no calls'],
          lines: [...ops.slice(1), rest > 0 ? `+${rest} more op(s)` : ''].filter(Boolean),
          pads: [
            { id: `${block.id}:in`, x: x + nodeW / 2, y, signal: 'execution', dir: 'in' },
            { id: `${block.id}:out`, x: x + nodeW / 2, y: y + nodeH, signal: 'execution', dir: 'out' }
          ],
          isEntry: block.isEntry,
          isExit: block.isExit
        });

        centers.set(block.id, { x, y });
      });
    });

  const traces: SceneTrace[] = [];
  const contentW = maxColumns * nodeW + (maxColumns - 1) * gapX;
  const channelX = marginX + contentW + 30;

  for (const block of netlist.nodes) {
    const from = centers.get(block.id);
    if (!from) continue;

    for (const edge of block.outgoing) {
      const to = centers.get(edge.target);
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

  const contentH = totalRows * nodeH + (totalRows - 1) * gapY;
  const plate: Plate = {
    kind: 'die',
    x: 0,
    y: 0,
    w: marginX * 2 + contentW + 44,
    h: marginTop + contentH + marginBottom,
    designator: 'DIE',
    title: `${netlist.typeName}.${netlist.name}`,
    subtitle: netlist.signature,
    slots: []
  };

  return {
    plates: [plate],
    nodes,
    traces,
    kind: 'die',
    caption: `${netlist.nodes.length} blocks · ${netlist.metrics.calls} calls · ${netlist.metrics.steps} est. steps`,
  };
}
