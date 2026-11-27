import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { Plate, Point, Scene, SceneNode, SceneTrace, Zone } from '../scene';
import { SIGNAL_COLORS } from '../scene';

interface Props {
  scene: Scene;
  selected: string | null;
  onSelect: (id: string | null) => void;
  onOpen: (id: string) => void;
}

const COLOR = {
  void: 0x080a0c,
  pcb: 0x0d4526,
  pcbEdge: 0x1a7a44,
  gold: 0xe8bc44,
  goldDark: 0xa4802a,
  steel: 0x9fb0a8,
  steelDark: 0x5c6b64,
  ic: 0x1a2020,
  icEdge: 0x33403a,
  ceramic: 0x1b1613,
  ceramicEdge: 0x3a322a,
  block: 0x151b18,
  entry: 0x14301f,
  exit: 0x2a1a10,
  silk: '#eaf4ee',
  dim: '#8fae9c',
  faint: '#6f8f7d',
  goldText: '#e8bc44'
};

const SEVERITY = { error: 0xf55248, warning: 0xffd630, info: 0x40afff };

interface LabelLine {
  text: string;
  size: number;
  color: string;
  weight?: number;
}

function signalColor(trace: SceneTrace): number {
  return new THREE.Color(SIGNAL_COLORS[trace.signal]).getHex();
}

function drawLabel(lines: LabelLine[]): { canvas: HTMLCanvasElement; width: number; height: number } {
  const measureCanvas = document.createElement('canvas');
  const measure = measureCanvas.getContext('2d')!;
  const font = (size: number, weight = 400) =>
    `${weight} ${size}px ui-monospace, SFMono-Regular, Menlo, monospace`;

  let width = 1;
  for (const line of lines) {
    measure.font = font(line.size, line.weight);
    width = Math.max(width, measure.measureText(line.text).width);
  }

  const pad = 10;
  const gap = 1.15;
  const height = lines.reduce((sum, line) => sum + line.size * gap, 0);
  const dpr = 2;

  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil((width + pad * 2) * dpr);
  canvas.height = Math.ceil((height + pad) * dpr);

  const ctx = canvas.getContext('2d')!;
  ctx.scale(dpr, dpr);
  ctx.textBaseline = 'top';

  let y = pad / 2;
  for (const line of lines) {
    ctx.font = font(line.size, line.weight);
    ctx.fillStyle = line.color;
    ctx.fillText(line.text, pad, y);
    y += line.size * gap;
  }

  return { canvas, width: width + pad * 2, height: height + pad };
}

function makeLabel(lines: LabelLine[], unit = 0.55, fit?: { w: number; h: number }): THREE.Sprite {
  const { canvas, width, height } = drawLabel(lines);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;

  // On the rig, a label is sized to its socket: as large as the footprint
  // allows, so the text stays inside the bay it belongs to and never collides
  // with the label of the socket next to it.
  const scale = fit ? Math.min(unit, fit.w / width, fit.h / height) : unit;

  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false, depthTest: false })
  );
  sprite.renderOrder = 12;
  sprite.scale.set(width * scale, height * scale, 1);
  return sprite;
}

/** Silkscreen: text painted flat on the PCB rather than floating in front of it. */
function makeSilk(lines: LabelLine[], unit = 0.8): THREE.Mesh {
  const { canvas, width, height } = drawLabel(lines);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;

  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(width * unit, height * unit),
    new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false })
  );
  mesh.renderOrder = 4;
  return mesh;
}

function gridTexture(): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#0f5531';
  ctx.fillRect(0, 0, 128, 128);

  for (let i = 0; i <= 128; i += 16) {
    ctx.strokeStyle = i % 64 === 0 ? '#2a8b58' : '#177041';
    ctx.lineWidth = i % 64 === 0 ? 2 : 1;
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 128);
    ctx.moveTo(0, i);
    ctx.lineTo(128, i);
    ctx.stroke();
  }

  ctx.fillStyle = '#a4802a';
  for (const [x, y] of [
    [24, 96],
    [96, 32],
    [64, 112]
  ]) {
    ctx.beginPath();
    ctx.arc(x, y, 2.4, 0, Math.PI * 2);
    ctx.fill();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

function hexToRgba(hex: string, alpha: number): string {
  const value = Number.parseInt(hex.replace('#', ''), 16);
  return `rgba(${(value >> 16) & 0xff}, ${(value >> 8) & 0xff}, ${value & 0xff}, ${alpha})`;
}

/** A zone band: tinted field, dashed keep-out, label and its status. */
function zoneTexture(zone: Zone): THREE.Texture {
  const dpr = 2;
  const w = Math.max(80, Math.round(zone.w));
  const h = Math.max(80, Math.round(zone.h));
  const canvas = document.createElement('canvas');
  canvas.width = w * dpr;
  canvas.height = h * dpr;

  const ctx = canvas.getContext('2d')!;
  ctx.scale(dpr, dpr);

  const status = zone.status === 'fault' ? '#f55248' : zone.status === 'empty' ? '#7b8f84' : zone.tint;

  ctx.fillStyle = hexToRgba(zone.tint, 0.055);
  ctx.fillRect(1, 1, w - 2, h - 2);

  ctx.strokeStyle = hexToRgba(status, 0.45);
  ctx.lineWidth = 1;
  ctx.setLineDash([7, 5]);
  ctx.strokeRect(0.5, 0.5, w - 1, h - 1);
  ctx.setLineDash([]);

  ctx.strokeStyle = hexToRgba(status, 0.85);
  ctx.lineWidth = 2;
  const tick = 26;
  for (const [x, y, sx, sy] of [
    [1, 1, 1, 1],
    [w - 1, 1, -1, 1],
    [1, h - 1, 1, -1],
    [w - 1, h - 1, -1, -1]
  ]) {
    ctx.beginPath();
    ctx.moveTo(x, y + sy * tick);
    ctx.lineTo(x, y);
    ctx.lineTo(x + sx * tick, y);
    ctx.stroke();
  }

  // The canvas maps 1:1 onto the board, so these are board units: the band is
  // large, and a 17-unit title would be a hairline once the board is framed.
  // Label, caption and verdict share one line in the band's top strip, because
  // a second line would sit behind the cards standing in the band below it.
  // The lower row names itself along its near edge, where its own callouts are
  // not. The upper row cannot: its near edge is where the lower row's callouts
  // float, and its far edge is inside the shadow the cooler and the card throw
  // across the board at bench angles. That row's headings billboard instead —
  // see zonePlate.
  const headingInBand = zone.y >= 420;
  if (headingInBand) {
    ctx.fillStyle = 'rgba(3, 9, 6, 0.52)';
    ctx.fillRect(1, h - 52, w - 2, 47);

    const baseline = h - 16;
    ctx.textBaseline = 'alphabetic';
    ctx.font = '600 36px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = status;
    ctx.fillText(zone.label, 18, baseline);

    // Name and verdict travel together: split to opposite ends of the band, the
    // verdict was the only piece of the heading left visible behind a card.
    const labelW = ctx.measureText(zone.label).width;
    const verdict = zone.status === 'fault' ? 'FAULT' : zone.status === 'empty' ? 'EMPTY' : 'OK';
    ctx.font = '600 19px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = hexToRgba(status, 0.8);
    ctx.fillText(verdict, 18 + labelW + 14, baseline);
  }

  // The caption is left off on purpose: the socket callouts already say what
  // the band holds, and a third line of text in the gutter is what collides
  // with the callout of the bay below it.

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/**
 * A band heading for the upper row, mounted as a plate rather than painted on
 * the board.
 *
 * The upper row's far edge is inside the shadow the cooler and the graphics card
 * throw at bench angles: a 153-unit cooler standing in a band hides everything
 * up to ~170 units of board behind it, which is the whole top margin. So this
 * row's headings billboard — same as the socket callouts, and for the same
 * reason. The lower row keeps its painted headings.
 */
function zonePlate(zone: Zone): THREE.Sprite {
  const w = 460;
  const h = 132;
  const dpr = 2;
  const canvas = document.createElement('canvas');
  canvas.width = w * dpr;
  canvas.height = h * dpr;

  const ctx = canvas.getContext('2d')!;
  ctx.scale(dpr, dpr);

  const status = zone.status === 'fault' ? '#f55248' : zone.status === 'empty' ? '#7b8f84' : zone.tint;

  ctx.fillStyle = 'rgba(3, 9, 6, 0.8)';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = hexToRgba(status, 0.85);
  ctx.fillRect(0, 0, 5, h);
  ctx.strokeStyle = hexToRgba(status, 0.35);
  ctx.lineWidth = 1;
  ctx.strokeRect(0.5, 0.5, w - 1, h - 1);

  ctx.textBaseline = 'alphabetic';
  ctx.font = '600 68px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillStyle = status;
  ctx.fillText(zone.label, 26, 92);

  const labelW = ctx.measureText(zone.label).width;
  const verdict = zone.status === 'fault' ? 'FAULT' : zone.status === 'empty' ? 'EMPTY' : 'OK';
  ctx.font = '600 34px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillStyle = hexToRgba(status, 0.85);
  ctx.fillText(verdict, 26 + labelW + 22, 90);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;

  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false, depthTest: false })
  );
  sprite.renderOrder = 11;
  const scale = 44 / h;
  sprite.scale.set(w * scale, h * scale, 1);
  return sprite;
}

function pcbMaterial(w: number, h: number, base: THREE.Texture): THREE.MeshStandardMaterial {
  const map = base.clone();
  map.needsUpdate = true;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(Math.max(1, w / 110), Math.max(1, h / 110));

  return new THREE.MeshStandardMaterial({
    map,
    color: 0xffffff,
    roughness: 0.72,
    metalness: 0.18
  });
}

function goldMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color: COLOR.gold, metalness: 0.9, roughness: 0.28 });
}

function steelMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color: COLOR.steel, metalness: 0.75, roughness: 0.35 });
}

function bodyMaterial(color: number): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.78, metalness: 0.15 });
}

function box(w: number, h: number, d: number, material: THREE.Material): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function pointsToTrace(points: Point[], mapper: (p: Point) => THREE.Vector3, color: number, radius = 1.15): THREE.Mesh {
  const curve = new THREE.CatmullRomCurve3(points.map(mapper));
  const geometry = new THREE.TubeGeometry(curve, Math.max(12, points.length * 8), radius, 6, false);
  return new THREE.Mesh(
    geometry,
    new THREE.MeshStandardMaterial({
      color,
      emissive: new THREE.Color(color).multiplyScalar(0.45),
      roughness: 0.35,
      metalness: 0.55
    })
  );
}

function disposeTree(root: THREE.Object3D) {
  root.traverse((child) => {
    if (child instanceof THREE.Mesh || child instanceof THREE.Line) {
      child.geometry.dispose();
      const material = child.material as THREE.Material | THREE.Material[];
      const list = Array.isArray(material) ? material : [material];
      for (const entry of list) {
        const map = (entry as THREE.MeshStandardMaterial).map;
        if (map) map.dispose();
        entry.dispose();
      }
    }

    if (child instanceof THREE.Sprite) {
      const material = child.material as THREE.SpriteMaterial;
      material.map?.dispose();
      material.dispose();
    }
  });
}

interface BuiltScene {
  group: THREE.Group;
  registry: Map<string, THREE.Object3D[]>;
  tracePoints: Map<string, THREE.Vector3[]>;
  /** What to frame, when that is not everything that was built. */
  focus?: THREE.Vector3[];
}

function buildRack(scene: Scene, grid: THREE.Texture): BuiltScene {
  const group = new THREE.Group();
  const registry = new Map<string, THREE.Object3D[]>();
  const tracePoints = new Map<string, THREE.Vector3[]>();
  const boardThickness = 7;
  const boardTop = boardThickness / 2;

  for (const plate of scene.plates) {
    const board = box(plate.w, boardThickness, plate.h, pcbMaterial(plate.w, plate.h, grid));
    board.position.set(plate.x + plate.w / 2, 0, plate.y + plate.h / 2);
    board.receiveShadow = true;
    group.add(board);

    // Board edge bevel.
    const rim = new THREE.Mesh(
      new THREE.BoxGeometry(plate.w + 4, 1.2, plate.h + 4),
      new THREE.MeshStandardMaterial({ color: COLOR.pcbEdge, roughness: 0.6, metalness: 0.2 })
    );
    rim.position.set(plate.x + plate.w / 2, 0, plate.y + plate.h / 2);
    group.add(rim);

    const label = makeSilk(
      [
        { text: plate.designator, size: 15, color: COLOR.goldText, weight: 600 },
        { text: plate.title, size: 30, color: COLOR.silk, weight: 600 },
        { text: plate.subtitle, size: 16, color: COLOR.dim }
      ],
      0.8
    );
    label.rotation.x = -Math.PI / 2;
    const labelW = (label.geometry as THREE.PlaneGeometry).parameters.width;
    const labelH = (label.geometry as THREE.PlaneGeometry).parameters.height;
    label.position.set(
      plate.x + 28 + labelW / 2,
      boardTop + 0.7,
      plate.y + plate.h - 26 - labelH / 2
    );
    group.add(label);

    for (const slot of plate.slots) {
      const slotMesh = box(slot.w, 3, slot.h + 4, bodyMaterial(0x07100a));
      slotMesh.position.set(slot.x + slot.w / 2, boardTop - 0.6, slot.y + slot.h / 2);
      slotMesh.castShadow = false;
      group.add(slotMesh);

      for (let x = slot.x + 8; x < slot.x + slot.w - 4; x += 10) {
        const contact = box(3, 1, slot.h, goldMaterial());
        contact.position.set(x, boardTop + 0.4, slot.y + slot.h / 2);
        contact.castShadow = false;
        group.add(contact);
      }
    }
  }

  for (const node of scene.nodes) {
    if (node.variant !== 'card') continue;

    const group3D = new THREE.Group();
    const bodyMat = pcbMaterial(node.w, node.h, grid);
    const body = box(node.w, node.h, 4, bodyMat);
    body.userData.nodeId = node.id;
    body.castShadow = true;

    // Steel bracket on the left edge.
    const bracket = box(13, node.h - 18, 7, steelMaterial());
    bracket.position.set(-node.w / 2 + 7, 2, 3.4);

    const screw = new THREE.Mesh(new THREE.CylinderGeometry(3, 3, 8, 12), bodyMaterial(0x0a100c));
    screw.rotation.x = Math.PI / 2;
    screw.position.set(-node.w / 2 + 7, node.h / 2 - 26, 3.6);

    // Gold edge fingers along the bottom edge.
    const fingers = box(node.w - 34, 11, 5, goldMaterial());
    fingers.position.set(4, -node.h / 2 + 7, 1);

    group3D.add(body, bracket, screw, fingers);

    // Silkscreen patch and label.
    const label = makeLabel(
      [
        { text: node.designator, size: 14, color: COLOR.goldText, weight: 600 },
        { text: node.title, size: 30, color: COLOR.silk, weight: 600 },
        { text: node.subtitle, size: 17, color: COLOR.dim },
        { text: node.meta.join(' · '), size: 13, color: COLOR.faint }
      ],
      0.8
    );
    label.position.set(0, node.h / 2 - 40, 7);
    group3D.add(label);

    if (node.severity) {
      const led = new THREE.Mesh(
        new THREE.SphereGeometry(4.5, 12, 12),
        new THREE.MeshBasicMaterial({ color: SEVERITY[node.severity] })
      );
      led.position.set(node.w / 2 - 14, node.h / 2 - 12, 5);
      group3D.add(led);
    }

    const slotZ = node.y + node.h - 8;
    group3D.position.set(node.x + node.w / 2, boardTop + node.h / 2, slotZ);
    group.add(group3D);
    registry.set(node.id, [body]);
  }

  const traces = new THREE.Group();
  for (const trace of scene.traces) {
    const mapper = (p: Point) => new THREE.Vector3(p.x, boardTop + 1.6, p.y);
    traces.add(pointsToTrace(trace.points, mapper, signalColor(trace), 1.5));
    tracePoints.set(trace.id, trace.points.map(mapper));
  }
  group.add(traces);

  return { group, registry, tracePoints };
}

// ---------------------------------------------------------------------------
// Rig: not a board pinned to the camera. It is a salvage bench — the board
// stands off a bent steel tray on brass posts, the parts stand up out of their
// sockets the way hardware actually does, and the case is whatever was lying
// around. Labels are sprites, so they stay readable while the machine is seen
// in perspective.
// ---------------------------------------------------------------------------

const BENCH = {
  tray: 0x1b2220,
  lip: 0x2a3330,
  neon: 0xff3fa4,
  neonCool: 0x3fe6ff
};

/** A fan: rim, hub and swept blades. Built with its axis on Y. */
function fanUnit(radius: number, depth: number, tint = 0x2a3531): THREE.Group {
  const unit = new THREE.Group();

  const rim = new THREE.Mesh(
    new THREE.TorusGeometry(radius, Math.max(2, depth * 0.2), 8, 26),
    bodyMaterial(0x171e1b)
  );
  rim.rotation.x = Math.PI / 2;
  unit.add(rim);

  const hub = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.26, radius * 0.26, depth * 0.8, 14),
    bodyMaterial(tint)
  );
  unit.add(hub);

  for (let i = 0; i < 6; i += 1) {
    const angle = (i / 6) * Math.PI * 2;
    const blade = new THREE.Mesh(
      new THREE.BoxGeometry(radius * 0.78, Math.max(1.6, depth * 0.15), radius * 0.4),
      bodyMaterial(tint)
    );
    blade.position.set(Math.cos(angle) * radius * 0.56, depth * 0.18, Math.sin(angle) * radius * 0.56);
    blade.rotation.y = -angle;
    blade.rotation.z = 0.45;
    unit.add(blade);
  }

  return unit;
}

function glowBar(w: number, h: number, d: number, color: number): THREE.Mesh {
  return new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ color }));
}

/** A lead: rubber over copper, sagging under its own weight. */
function cable(points: { x: number; y: number; z: number }[], color: number, radius: number): THREE.Mesh {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(p.x, p.y, p.z)));
  const geometry = new THREE.TubeGeometry(curve, Math.max(16, points.length * 10), radius, 6, false);
  return new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color, roughness: 0.74, metalness: 0.08 }));
}

/** A slot in the board, with gold fingers waiting to be used. */
function cardSlot(g: THREE.Group, node: SceneNode, depth = 26): void {
  const slot = box(node.w - 8, 13, depth, bodyMaterial(0x0a0f0c));
  slot.position.y = 6.5;
  g.add(slot);

  for (let x = -node.w / 2 + 12; x < node.w / 2 - 8; x += 12) {
    const contact = box(5, 3, depth + 1, goldMaterial());
    contact.position.set(x, 11, 0);
    contact.castShadow = false;
    g.add(contact);
  }
}

/** An invisible, generous click target: people click the bay, not the slot lip. */
function bayTarget(g: THREE.Group, meshes: THREE.Object3D[], node: SceneNode, height: number): void {
  const target = new THREE.Mesh(
    new THREE.BoxGeometry(node.w - 6, height, node.h - 6),
    new THREE.MeshBasicMaterial({ transparent: true, opacity: 0 })
  );
  target.position.y = height / 2;
  target.userData.nodeId = node.id;
  target.userData.pick = true;
  meshes.push(target);
  g.add(target);
}

function cpuPart(g: THREE.Group, meshes: THREE.Object3D[], node: SceneNode): number {
  const frame = box(node.w, 11, node.h, bodyMaterial(0x0d1512));
  frame.position.y = 5.5;
  const socket = box(node.w * 0.86, 5, node.h * 0.86, bodyMaterial(0x151d19));
  socket.position.y = 12;
  const chip = box(node.w * 0.5, 6, node.h * 0.5, bodyMaterial(0x39433d));
  chip.position.y = 17;
  chip.userData.nodeId = node.id;

  for (const side of [-1, 1]) {
    const arm = box(10, 6, node.h * 0.7, steelMaterial());
    arm.position.set(side * (node.w / 2 - 6), 14, 0);
    g.add(arm);
  }

  g.add(frame, socket, chip);
  meshes.push(chip);

  // A tower cooler bolted on with whatever bracket was in the box.
  const base = box(140, 12, 128, steelMaterial());
  base.position.y = 26;
  g.add(base);

  const finMat = new THREE.MeshStandardMaterial({ color: 0x76847d, metalness: 0.78, roughness: 0.34 });
  const stack = 13;
  for (let i = 0; i < stack; i += 1) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(136, 2.6, 124), finMat);
    fin.position.y = 36 + i * 8.4;
    fin.castShadow = true;
    g.add(fin);
  }

  for (const [px, pz] of [
    [-48, -42],
    [-48, 42],
    [48, -42],
    [48, 42]
  ]) {
    const pipe = new THREE.Mesh(
      new THREE.CylinderGeometry(5.5, 5.5, stack * 8.4, 10),
      new THREE.MeshStandardMaterial({ color: 0xb07a40, metalness: 0.9, roughness: 0.26 })
    );
    pipe.position.set(px, 30 + (stack * 8.4) / 2, pz);
    g.add(pipe);
  }

  // A dark top plate, so the cooler reads by its fin stack rather than as a
  // steel cube sitting on the board.
  const cap = box(136, 5, 124, bodyMaterial(0x2b3531));
  cap.position.y = 36 + stack * 8.4;
  for (const x of [-42, 0, 42]) {
    const rib = box(9, 3, 124, steelMaterial());
    rib.position.set(x, 36 + stack * 8.4 + 3, 0);
    g.add(rib);
  }
  g.add(cap);

  // A mismatched fan clipped to the near face: nothing on this bench matches.
  const fan = fanUnit(58, 26, 0x6d2b45);
  fan.rotation.x = Math.PI / 2;
  fan.position.set(0, 36 + (stack * 8.4) / 2, 74);
  g.add(fan);

  return 36 + stack * 8.4 + 8;
}

function dimmPart(g: THREE.Group, meshes: THREE.Object3D[], node: SceneNode, grid: THREE.Texture): number {
  cardSlot(g, node, 22);

  const height = 104;
  const pcb = box(node.w - 36, height, 7, pcbMaterial(node.w - 36, height, grid));
  pcb.position.y = 12 + height / 2;
  pcb.userData.nodeId = node.id;
  g.add(pcb);
  meshes.push(pcb);

  const fingers = box(node.w - 64, 13, 9, goldMaterial());
  fingers.position.y = 18;
  g.add(fingers);

  const chipMat = bodyMaterial(0x1a231f);
  for (let x = -(node.w - 130) / 2; x <= (node.w - 130) / 2; x += 40) {
    for (const side of [-1, 1]) {
      const chip = box(30, 22, 3, chipMat);
      chip.position.set(x, 12 + height * 0.62, side * 5);
      chip.castShadow = false;
      g.add(chip);
    }
  }

  for (const side of [-1, 1]) {
    const clip = box(8, 22, 22, bodyMaterial(0x171f1b));
    clip.position.set(side * (node.w / 2 - 12), 18, 0);
    g.add(clip);
  }

  return 12 + height + 6;
}

function gpuPart(g: THREE.Group, meshes: THREE.Object3D[], node: SceneNode, grid: THREE.Texture): number {
  cardSlot(g, node, 28);

  const cardH = 150;
  const pcb = box(node.w - 44, cardH, 9, pcbMaterial(node.w - 44, cardH, grid));
  pcb.position.y = 12 + cardH / 2;
  pcb.userData.nodeId = node.id;
  g.add(pcb);
  meshes.push(pcb);

  const fingers = box(node.w - 100, 13, 11, goldMaterial());
  fingers.position.set(8, 16, 0);
  g.add(fingers);

  const shroud = box(node.w - 72, cardH * 0.74, 24, bodyMaterial(0x1c2420));
  shroud.position.set(0, 18 + cardH * 0.5, 20);
  g.add(shroud);

  for (const x of [-100, 100]) {
    const fan = fanUnit(54, 20, 0x27332e);
    fan.rotation.x = Math.PI / 2;
    fan.position.set(x, 18 + cardH * 0.52, 36);
    g.add(fan);
  }

  const back = box(node.w - 60, cardH * 0.66, 5, steelMaterial());
  back.position.set(0, 18 + cardH * 0.5, -8);
  const bracket = box(15, cardH + 26, 36, steelMaterial());
  bracket.position.set(-(node.w / 2 - 14), (cardH + 26) / 2, 4);
  const power = box(48, 20, 28, bodyMaterial(0x121917));
  power.position.set(node.w * 0.2, 12 + cardH + 4, 0);
  const glow = glowBar(node.w - 110, 4, 4, BENCH.neon);
  glow.position.set(0, 18 + cardH * 0.86, 33);
  g.add(back, bracket, power, glow);

  return 12 + cardH + 24;
}

function nicPart(g: THREE.Group, meshes: THREE.Object3D[], node: SceneNode, grid: THREE.Texture): number {
  cardSlot(g, node, 24);

  const cardH = 116;
  const pcb = box(node.w - 54, cardH, 8, pcbMaterial(node.w - 54, cardH, grid));
  pcb.position.y = 12 + cardH / 2;
  pcb.userData.nodeId = node.id;
  g.add(pcb);
  meshes.push(pcb);

  const fingers = box(node.w - 104, 12, 10, goldMaterial());
  fingers.position.y = 16;
  g.add(fingers);

  const shield = box(node.w * 0.52, 46, 7, steelMaterial());
  shield.position.set(-node.w * 0.13, 46, 8);
  const bracket = box(14, cardH + 20, 30, steelMaterial());
  bracket.position.set(-(node.w / 2 - 12), (cardH + 20) / 2, 2);
  g.add(shield, bracket);

  // The pigtail: a whip taped to the card, because real wifi is never tidy.
  const joint = new THREE.Mesh(new THREE.SphereGeometry(5.5, 10, 10), goldMaterial());
  joint.position.set(node.w * 0.3, 12 + cardH, -8);
  const whip = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 3.2, 100, 8), bodyMaterial(0x1b2420));
  whip.position.set(node.w * 0.3 + 11, 12 + cardH + 48, -8);
  whip.rotation.z = -0.24;
  g.add(joint, whip);

  return 12 + cardH + 96;
}

function drivePart(g: THREE.Group, meshes: THREE.Object3D[], node: SceneNode, grid: THREE.Texture): number {
  const caddy = box(node.w - 26, 9, node.h - 34, bodyMaterial(0x131a17));
  caddy.position.y = 4.5;
  g.add(caddy);

  const driveMat = new THREE.MeshStandardMaterial({ color: 0x4e5a60, metalness: 0.75, roughness: 0.4 });
  for (const i of [0, 1]) {
    const drive = new THREE.Mesh(new THREE.BoxGeometry(node.w * 0.6, 26, node.h * 0.38), driveMat);
    drive.position.set(-node.w * 0.1 + i * 16, 22 + i * 30, -node.h * 0.14 + i * node.h * 0.32);
    drive.castShadow = true;
    g.add(drive);
    if (i === 0) {
      drive.userData.nodeId = node.id;
      meshes.push(drive);
    }

    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const screw = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.6, 4, 8), goldMaterial());
        screw.rotation.z = Math.PI / 2;
        screw.position.set(
          drive.position.x + sx * node.w * 0.3,
          drive.position.y + sz * 9,
          drive.position.z
        );
        screw.castShadow = false;
        g.add(screw);
      }
    }
  }

  const stick = box(120, 6, 24, pcbMaterial(120, 24, grid));
  stick.position.set(node.w * 0.24, 10, node.h * 0.34);
  stick.userData.nodeId = node.id;
  g.add(stick);
  meshes.push(stick);

  g.add(
    cable(
      [
        { x: -20, y: 36, z: -node.h * 0.1 },
        { x: 30, y: 62, z: 6 },
        { x: 96, y: 40, z: node.h * 0.2 },
        { x: 132, y: 12, z: node.h * 0.36 }
      ],
      0x7d2a2a,
      3
    )
  );

  return 22 + 30 + 13;
}

function emptyBay(g: THREE.Group, meshes: THREE.Object3D[], node: SceneNode): number {
  cardSlot(g, node, 26);

  // The card this bay is waiting for, drawn as an outline.
  const ghost = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(node.w - 26, 64, 10)),
    new THREE.LineBasicMaterial({ color: 0x5f8371, transparent: true, opacity: 0.5 })
  );
  ghost.position.y = 45;
  g.add(ghost);

  // The lead that used to feed it, unplugged and dropped on the board.
  g.add(
    cable(
      [
        { x: -node.w * 0.3, y: 12, z: 10 },
        { x: -node.w * 0.1, y: 26, z: node.h * 0.2 },
        { x: node.w * 0.18, y: 8, z: node.h * 0.3 }
      ],
      0x1d2422,
      3.4
    )
  );

  const plug = new THREE.Mesh(new THREE.CylinderGeometry(5.5, 5.5, 26, 12), steelMaterial());
  plug.rotation.z = Math.PI / 2;
  plug.position.set(node.w * 0.18, 5, node.h * 0.3);
  g.add(plug);

  bayTarget(g, meshes, node, 44);
  return 84;
}

function ioShield(g: THREE.Group, meshes: THREE.Object3D[], node: SceneNode): number {
  const z = -node.h / 2 + 12;
  const shield = box(node.w, 96, 6, steelMaterial());
  shield.position.set(0, 48, z);
  shield.userData.nodeId = node.id;
  g.add(shield);
  meshes.push(shield);

  const port = bodyMaterial(0x090e0c);
  for (const [px, py, pw, ph] of [
    [-58, 66, 32, 16],
    [-58, 44, 32, 16],
    [-58, 22, 32, 16],
    [6, 66, 26, 16],
    [6, 44, 26, 16]
  ]) {
    const socket = box(pw, ph, 9, port);
    socket.position.set(px, py, z + 5);
    socket.castShadow = false;
    g.add(socket);
  }

  const rj45 = box(32, 26, 9, port);
  rj45.position.set(6, 22, z + 5);
  g.add(rj45);

  // The three audio jacks: the only coloured thing on the back of the machine.
  [0x2f9a4a, 0xc04a86, 0x2f6ec0].forEach((color, i) => {
    const jack = new THREE.Mesh(
      new THREE.CylinderGeometry(5, 5, 9, 12),
      new THREE.MeshStandardMaterial({
        color,
        emissive: new THREE.Color(color).multiplyScalar(0.4),
        roughness: 0.6
      })
    );
    jack.rotation.x = Math.PI / 2;
    jack.position.set(node.w / 2 - 30, 30 + i * 18, z + 5);
    g.add(jack);
  });

  // A serial header, and the ribbon that goes with it.
  for (let i = 0; i < 10; i += 1) {
    const pin = new THREE.Mesh(new THREE.CylinderGeometry(1.8, 1.8, 12, 6), goldMaterial());
    pin.position.set(-node.w * 0.3 + (i % 5) * 12, 6, node.h * 0.18 + Math.floor(i / 5) * 12);
    pin.castShadow = false;
    g.add(pin);
  }

  g.add(
    cable(
      [
        { x: -node.w * 0.3, y: 10, z: node.h * 0.24 },
        { x: -node.w * 0.45, y: 18, z: node.h * 0.34 },
        { x: -node.w * 0.2, y: 8, z: node.h * 0.44 }
      ],
      0x3a4a58,
      5
    )
  );

  return 96;
}

function romChip(g: THREE.Group, meshes: THREE.Object3D[], node: SceneNode): number {
  const chip = box(node.w * 0.62, 15, node.h * 0.62, bodyMaterial(0x232a26));
  chip.position.set(-node.w * 0.13, 7.5, 0);
  chip.userData.nodeId = node.id;
  g.add(chip);
  meshes.push(chip);

  for (let x = -node.w * 0.3; x <= node.w * 0.3; x += 12) {
    for (const side of [-1, 1]) {
      const leg = box(4, 4, 10, goldMaterial());
      leg.position.set(-node.w * 0.13 + x, 6, side * (node.h * 0.31 + 3));
      leg.castShadow = false;
      g.add(leg);
    }
  }

  // The coin cell that keeps the clock alive between power cuts.
  const holder = box(70, 10, 40, bodyMaterial(0x101714));
  holder.position.set(node.w * 0.32, 2, 0);
  const cell = new THREE.Mesh(new THREE.CylinderGeometry(29, 29, 6, 24), steelMaterial());
  cell.position.set(node.w * 0.32, 8, 0);
  g.add(holder, cell);

  return 16;
}

function oscillator(g: THREE.Group, meshes: THREE.Object3D[], node: SceneNode): number {
  const can = box(68, 18, 42, steelMaterial());
  can.position.y = 9;
  can.userData.nodeId = node.id;
  g.add(can);
  meshes.push(can);

  for (const side of [-1, 1]) {
    const lead = box(4, 5, 10, goldMaterial());
    lead.position.set(side * 26, 5, 0);
    g.add(lead);
  }

  return 19;
}

/** A bay we have no model for: still a slot, still something you can click. */
function genericBay(g: THREE.Group, meshes: THREE.Object3D[], node: SceneNode, grid: THREE.Texture): number {
  cardSlot(g, node, 24);

  if (node.variant === 'socket') {
    const ghost = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(node.w - 26, 52, 10)),
      new THREE.LineBasicMaterial({ color: 0x5f8371, transparent: true, opacity: 0.5 })
    );
    ghost.position.y = 39;
    g.add(ghost);
    bayTarget(g, meshes, node, 40);
    return 68;
  }

  const height = Math.max(48, Math.min(node.h - 22, 130));
  const pcb = box(node.w - 26, height, 8, pcbMaterial(node.w - 26, height, grid));
  pcb.position.y = 13 + height / 2;
  pcb.userData.nodeId = node.id;
  g.add(pcb);
  meshes.push(pcb);

  return 13 + height + 4;
}

function buildRig(scene: Scene, grid: THREE.Texture): BuiltScene {
  const group = new THREE.Group();
  const registry = new Map<string, THREE.Object3D[]>();
  const tracePoints = new Map<string, THREE.Vector3[]>();
  const plate = scene.plates[0];
  if (!plate) return { group, registry, tracePoints };

  // The board and everything standing in it — not the bench under it. Real
  // points, not a box: a box around a bottom-heavy bench frames empty air.
  const focus: THREE.Vector3[] = [];
  for (const fx of [plate.x, plate.x + plate.w]) {
    for (const fz of [plate.y, plate.y + plate.h]) {
      focus.push(new THREE.Vector3(fx, 0, fz), new THREE.Vector3(fx, -10, fz));
    }
  }

  const cx = plate.x + plate.w / 2;
  const cz = plate.y + plate.h / 2;
  const thickness = 9;
  const trayY = -44;

  // The tray: a bent ATX backplate, cut down and laid flat on a bench. It runs
  // past the frame on purpose: the machine is the subject, not the bench.
  const tray = new THREE.Mesh(
    new THREE.BoxGeometry(plate.w + 96, 12, plate.h + 250),
    new THREE.MeshStandardMaterial({ color: 0x252e2b, metalness: 0.6, roughness: 0.5 })
  );
  tray.position.set(cx, trayY, cz + 77);
  tray.receiveShadow = true;
  group.add(tray);

  // The rear lip carries the machine's name, stencilled where a case badge
  // would be if this thing had ever had a case.
  const lip = new THREE.Mesh(
    new THREE.BoxGeometry(plate.w + 96, 112, 16),
    new THREE.MeshStandardMaterial({ color: BENCH.lip, metalness: 0.55, roughness: 0.48 })
  );
  lip.position.set(cx, trayY + 6 + 56, plate.y - 26);
  lip.castShadow = true;
  lip.receiveShadow = true;
  group.add(lip);


  const backGlow = glowBar(plate.w * 0.2, 4, 4, BENCH.neon);
  backGlow.position.set(plate.x + 230, 24, plate.y - 17.2);
  group.add(backGlow);

  const coolGlow = glowBar(plate.w * 0.14, 4, 4, BENCH.neonCool);
  coolGlow.position.set(plate.x + 470, 24, plate.y - 17.2);
  group.add(coolGlow);

  // Neon behind the board, washing the far edge of the bench.
  const magenta = new THREE.PointLight(BENCH.neon, 380, 1700, 1);
  magenta.position.set(plate.x + 320, 14, plate.y - 8);
  const cool = new THREE.PointLight(BENCH.neonCool, 240, 1700, 1);
  cool.position.set(plate.x + plate.w - 300, 14, plate.y - 8);
  group.add(magenta, cool);

  // The board itself, floating on brass posts above the tray. Scavenged boards
  // are never the fresh green of a press shot, so the bench darkens it.
  const boardMat = pcbMaterial(plate.w, plate.h, grid);
  boardMat.color.setHex(0x8d9a92);
  const board = new THREE.Mesh(new THREE.BoxGeometry(plate.w, thickness, plate.h), boardMat);
  board.position.set(cx, -thickness / 2, cz);
  board.receiveShadow = true;
  board.castShadow = true;
  group.add(board);

  // A small corner marking, where a board this old would have had its revision
  // stamped. It lives in the bottom margin, because the top margin is where the
  // upper row's band headings are printed.
  const corner = makeSilk(
    [
      { text: plate.designator, size: 20, color: COLOR.goldText, weight: 700 },
      { text: plate.title, size: 30, color: COLOR.silk, weight: 700 }
    ],
    0.8
  );
  const cornerW = (corner.geometry as THREE.PlaneGeometry).parameters.width;
  const cornerH = (corner.geometry as THREE.PlaneGeometry).parameters.height;
  corner.rotation.x = -Math.PI / 2;
  corner.position.set(
    plate.x + plate.w - 70 - cornerW / 2,
    0.6,
    plate.y + plate.h - 14 - cornerH / 2
  );
  group.add(corner);

  const boardEdge = new THREE.LineSegments(
    new THREE.EdgesGeometry(board.geometry),
    new THREE.LineBasicMaterial({ color: 0x1f7a48 })
  );
  boardEdge.position.copy(board.position);
  group.add(boardEdge);

  const posts: [number, number][] = [
    [plate.x + 54, plate.y + 54],
    [plate.x + plate.w - 54, plate.y + 54],
    [plate.x + 54, plate.y + plate.h - 54],
    [plate.x + plate.w - 54, plate.y + plate.h - 54],
    [plate.x + plate.w * 0.46, plate.y + 42],
    [plate.x + plate.w * 0.46, plate.y + plate.h - 42],
    [plate.x + plate.w * 0.74, plate.y + 42],
    [plate.x + plate.w * 0.74, plate.y + plate.h - 42]
  ];

  for (const [px, pz] of posts) {
    const post = new THREE.Mesh(
      new THREE.CylinderGeometry(8, 9, 29, 12),
      new THREE.MeshStandardMaterial({ color: 0xa9883f, metalness: 0.85, roughness: 0.32 })
    );
    post.position.set(px, -23.5, pz);
    post.castShadow = true;

    const ring = new THREE.Mesh(new THREE.TorusGeometry(9.4, 1.6, 8, 20), goldMaterial());
    ring.rotation.x = Math.PI / 2;
    ring.position.set(px, 0.5, pz);

    const hole = new THREE.Mesh(
      new THREE.CircleGeometry(7.6, 18),
      new THREE.MeshBasicMaterial({ color: 0x050706 })
    );
    hole.rotation.x = -Math.PI / 2;
    hole.position.set(px, 0.45, pz);

    group.add(post, ring, hole);
  }

  // Subsystem bands, painted on the face of the board.
  for (const zone of scene.zones ?? []) {
    const plane = new THREE.Mesh(
      new THREE.PlaneGeometry(zone.w, zone.h),
      new THREE.MeshBasicMaterial({ map: zoneTexture(zone), transparent: true, depthWrite: false })
    );
    plane.rotation.x = -Math.PI / 2;
    plane.position.set(zone.x + zone.w / 2, 0.55, zone.y + zone.h / 2);
    plane.renderOrder = 2;
    group.add(plane);

    if (zone.y < 420) {
      const plate = zonePlate(zone);
      plate.position.set(zone.x + 10 + plate.scale.x / 2, 30, zone.y + 34);
      group.add(plate);
    }
  }



  // Copper, not neon: the bus belongs under the parts, not in front of them.
  for (const trace of scene.traces) {
    const mapper = (p: Point) => new THREE.Vector3(p.x, 2.4, p.y);
    const copper = new THREE.Color(SIGNAL_COLORS[trace.signal]).multiplyScalar(0.5).getHex();
    group.add(pointsToTrace(trace.points, mapper, copper, 0.85));
    tracePoints.set(trace.id, trace.points.map(mapper));
  }

  for (const node of scene.nodes) {
    const nodeGroup = new THREE.Group();
    const meshes: THREE.Object3D[] = [];
    const seated = node.variant === 'seated';
    let top = 16;

    if (seated && node.designator === 'CPU1') top = cpuPart(nodeGroup, meshes, node);
    else if (seated && node.designator === 'MEM1') top = dimmPart(nodeGroup, meshes, node, grid);
    else if (seated && node.designator === 'GFX1') top = gpuPart(nodeGroup, meshes, node, grid);
    else if (seated && node.designator === 'NET1') top = nicPart(nodeGroup, meshes, node, grid);
    else if (seated && node.designator === 'STO1') top = drivePart(nodeGroup, meshes, node, grid);
    else if (node.designator === 'SND1') top = emptyBay(nodeGroup, meshes, node);
    else if (node.designator === 'IO1') top = ioShield(nodeGroup, meshes, node);
    else if (node.designator === 'BIOS') top = romChip(nodeGroup, meshes, node);
    else if (node.designator === 'CLK1') top = oscillator(nodeGroup, meshes, node);
    else top = genericBay(nodeGroup, meshes, node, grid);

    if (node.dim) {
      nodeGroup.traverse((child) => {
        if (child instanceof THREE.Mesh && !child.userData.pick) {
          const material = child.material as THREE.MeshStandardMaterial;
          material.transparent = true;
          material.opacity = 0.45;
        }
      });
    }

    const isBay = node.variant === 'seated' || node.variant === 'socket';
    const label = makeLabel(
      isBay
        ? node.h < 90
          ? [
              {
                text: `${node.designator} · ${node.title}`,
                size: 30,
                color: node.dim ? COLOR.dim : COLOR.goldText,
                weight: 600
              }
            ]
          : [
              { text: node.designator, size: 30, color: COLOR.goldText, weight: 600 },
              { text: node.title, size: 34, color: node.dim ? COLOR.dim : COLOR.silk, weight: 600 },
              {
                text: node.lines[0] ?? node.subtitle,
                size: 24,
                color: node.dim ? '#c4dbc9' : '#e2f1e8',
                weight: 600
              }
            ]
        : node.variant === 'component'
          ? [
              { text: `${node.designator} · ${node.title}`, size: 28, color: COLOR.silk, weight: 600 },
              ...(node.lines[0] ? [{ text: node.lines[0], size: 20, color: COLOR.dim }] : [])
            ]
          : [{ text: `${node.designator} · ${node.title}`, size: 28, color: COLOR.silk, weight: 600 }],
      3,
      isBay
        ? // Sized to the bay it belongs to, as before: the label must not drift
          // over a neighbour's socket now that it floats above the part.
          { w: node.w * 0.92, h: Math.max(node.h * (node.h < 90 ? 0.7 : 0.86), node.h < 90 ? 0 : 96) }
        : { w: node.w * 0.86, h: node.h * 0.6 }
    );
    // Callouts ride a little above their part: at bench angles the board's own
    // band headings run along the near edge, and the two must not sit on top of
    // one another.
    label.position.set(0, top + label.scale.y / 2 + (isBay ? 36 : 12), 0);
    nodeGroup.add(label);

    if (node.severity) {
      const led = new THREE.Mesh(
        new THREE.SphereGeometry(4, 10, 10),
        new THREE.MeshBasicMaterial({ color: SEVERITY[node.severity] })
      );
      led.position.set(node.w / 2 - 16, top + 6, 10);
      nodeGroup.add(led);
    }

    nodeGroup.position.set(node.x + node.w / 2, 0, node.y + node.h / 2);
    group.add(nodeGroup);
    registry.set(node.id, meshes);
    focus.push(new THREE.Vector3(node.x + node.w / 2, top, node.y + node.h / 2));
    focus.push(new THREE.Vector3(node.x + node.w / 2, top + label.scale.y + 26, node.y + node.h / 2));
  }

  return { group, registry, tracePoints, focus };
}

function buildFlat(scene: Scene, grid: THREE.Texture): BuiltScene {
  const group = new THREE.Group();
  const registry = new Map<string, THREE.Object3D[]>();
  const tracePoints = new Map<string, THREE.Vector3[]>();
  const plate = scene.plates[0];
  if (!plate) {
    return { group, registry, tracePoints };
  }

  const depth = plate.kind === 'die' ? 10 : 7;
  const isDie = plate.kind === 'die';
  const isBoard = plate.kind === 'motherboard';
  const onRig = scene.kind === 'rig';

  const board = box(
    plate.w,
    plate.h,
    depth,
    isDie ? bodyMaterial(0x2c2520) : pcbMaterial(plate.w, plate.h, grid)
  );
  board.position.set(plate.x + plate.w / 2, -(plate.y + plate.h / 2), 0);
  group.add(board);

  // World mapping: scene x → X, scene y → -Y.
  const wx = (x: number) => x;
  const wy = (y: number) => -y;
  const faceZ = depth / 2;

  if (isDie) {
    for (let y = plate.y + 26; y < plate.y + plate.h - 20; y += 14) {
      for (const side of [plate.x - 7, plate.x + plate.w - 1]) {
        const pin = box(10, 5, depth + 4, goldMaterial());
        pin.position.set(side, wy(y), 0);
        group.add(pin);
      }
    }

    const pin1 = new THREE.Mesh(
      new THREE.CylinderGeometry(4, 4, 3, 14),
      new THREE.MeshBasicMaterial({ color: COLOR.gold })
    );
    pin1.rotation.x = Math.PI / 2;
    pin1.position.set(plate.x + 22, wy(plate.y + 22), faceZ + 1);
    group.add(pin1);
  } else if (!isBoard) {
    // Bracket and edge fingers of the card itself.
    const bracket = box(16, plate.h - 46, depth + 5, steelMaterial());
    bracket.position.set(plate.x + 16, wy(plate.y + plate.h / 2), 1);
    group.add(bracket);

    const fingers = box(plate.w - 70, 15, depth + 4, goldMaterial());
    fingers.position.set(plate.x + plate.w / 2 + 10, wy(plate.y + plate.h - 10), 1);
    group.add(fingers);

    for (let x = plate.x + plate.w - 34; x > plate.x + 40; x -= 14) {
      const gap = box(6, 17, depth + 5, bodyMaterial(0x0a3520));
      gap.position.set(x, wy(plate.y + plate.h - 10), 1.2);
      group.add(gap);
    }
  }

  if (isBoard) {
    // Mounting holes, so the plate reads as a board rather than a panel.
    for (const [holeX, holeY] of [
      [plate.x + 20, plate.y + 20],
      [plate.x + plate.w - 20, plate.y + 20],
      [plate.x + 20, plate.y + plate.h - 20],
      [plate.x + plate.w - 20, plate.y + plate.h - 20]
    ]) {
      const hole = new THREE.Mesh(new THREE.CylinderGeometry(9, 9, depth + 2, 20), bodyMaterial(0x060807));
      hole.rotation.x = Math.PI / 2;
      hole.position.set(holeX, wy(holeY), 0);
      group.add(hole);

      const ring = new THREE.Mesh(new THREE.TorusGeometry(9.6, 1.5, 8, 22), goldMaterial());
      ring.position.set(holeX, wy(holeY), faceZ + 0.2);
      group.add(ring);
    }

    // Subsystem bands, painted under the sockets they contain.
    for (const zone of scene.zones ?? []) {
      const plane = new THREE.Mesh(
        new THREE.PlaneGeometry(zone.w, zone.h),
        new THREE.MeshBasicMaterial({ map: zoneTexture(zone), transparent: true, depthWrite: false })
      );
      plane.position.set(zone.x + zone.w / 2, wy(zone.y + zone.h / 2), faceZ + 0.55);
      plane.renderOrder = 2;
      group.add(plane);
    }
  }

  const plateLabel = makeSilk(
    onRig
      ? [
          { text: plate.designator, size: 24, color: COLOR.goldText, weight: 600 },
          { text: plate.title, size: 38, color: COLOR.silk, weight: 600 }
        ]
      : [
          { text: plate.designator, size: 15, color: COLOR.goldText, weight: 600 },
          { text: plate.title, size: 32, color: COLOR.silk, weight: 600 },
          { text: plate.subtitle, size: 17, color: COLOR.dim }
        ],
    // The rig's title sits in the board's top margin, where there is room for it
    // to be read at the zoom the whole board is framed at.
    onRig ? 1.05 : 0.62
  );
  const silkW = (plateLabel.geometry as THREE.PlaneGeometry).parameters.width;
  const silkH = (plateLabel.geometry as THREE.PlaneGeometry).parameters.height;
  plateLabel.position.set(
    onRig ? plate.x + 26 + silkW / 2 : plate.x + 80 + silkW / 2,
    wy(plate.y + (onRig ? 16 : 30) + silkH / 2),
    faceZ + 0.5
  );
  group.add(plateLabel);

  // Center the population on the board it sits on.
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const node of scene.nodes) {
    minX = Math.min(minX, node.x);
    minY = Math.min(minY, node.y);
    maxX = Math.max(maxX, node.x + node.w);
    maxY = Math.max(maxY, node.y + node.h);
  }
  const shiftX = scene.nodes.length ? plate.x + plate.w / 2 - (minX + maxX) / 2 : 0;
  const shiftY = scene.nodes.length ? plate.y + plate.h / 2 - (minY + maxY) / 2 : 0;

  for (const node of scene.nodes) {
    const nodeGroup = new THREE.Group();
    const centerY = wy(node.y + shiftY + node.h / 2);
    const meshes: THREE.Object3D[] = [];

    if (node.variant === 'seated') {
      const slotH = 20;
      const slot = box(node.w, slotH, 9, bodyMaterial(0x0a0f0c));
      slot.position.set(0, -node.h / 2 + slotH / 2, 1);

      const contacts: THREE.Object3D[] = [];
      for (let x = -node.w / 2 + 9; x < node.w / 2 - 6; x += 11) {
        const contact = box(4, 2, 10, goldMaterial());
        contact.position.set(x, -node.h / 2 + slotH - 5, 1.5);
        contacts.push(contact);
      }

      const cardH = node.h - slotH - 2;
      const body = box(node.w - 10, cardH, 7, pcbMaterial(node.w - 10, cardH, grid));
      body.userData.nodeId = node.id;
      body.position.set(0, node.h / 2 - cardH / 2, 4.5);
      meshes.push(body);

      // Edge fingers, still in the bay: the part is seated, not glued down.
      const edge = box(node.w - 22, 8, 8, goldMaterial());
      edge.position.set(0, -node.h / 2 + slotH + 2, 5);

      nodeGroup.add(slot, ...contacts, edge, body);

      for (const side of [-1, 1]) {
        const tab = box(12, 26, 11, bodyMaterial(0x121a16));
        tab.position.set(side * (node.w / 2 - 5), -node.h / 2 + 22, 2.5);
        nodeGroup.add(tab);
      }

      // The two parts that ship with a heatsink get one; the rest are bare PCB.
      if (node.designator === 'CPU1' || node.designator === 'GFX1') {
        const spreader = box((node.w - 10) * 0.62, cardH * 0.46, 6, steelMaterial());
        spreader.position.set(0, node.h / 2 - cardH * 0.3, 8.5);

        const fan = new THREE.Mesh(
          new THREE.TorusGeometry(Math.min(node.w, cardH) * 0.15, 3, 8, 24),
          steelMaterial()
        );
        fan.position.set(0, node.h / 2 - cardH * 0.3, 12);
        nodeGroup.add(spreader, fan);
      }
    } else if (node.variant === 'socket') {
      const slot = box(node.w, 18, 9, bodyMaterial(0x0a0f0c));
      slot.position.set(0, -node.h / 2 + 9, 1);

      const bay = box(
        node.w - 8,
        node.h - 24,
        5,
        new THREE.MeshStandardMaterial({ color: 0x0d1a14, roughness: 0.95, transparent: true, opacity: 0.4 })
      );
      bay.position.set(0, 8, 2);
      bay.userData.nodeId = node.id;

      const outline = new THREE.LineSegments(
        new THREE.EdgesGeometry(new THREE.BoxGeometry(node.w - 8, node.h - 24, 5)),
        new THREE.LineBasicMaterial({ color: 0x3f6d55, transparent: true, opacity: 0.7 })
      );
      outline.position.copy(bay.position);

      nodeGroup.add(slot, bay, outline);
      meshes.push(bay);

      for (let x = -node.w / 2 + 9; x < node.w / 2 - 6; x += 11) {
        const contact = box(4, 2, 10, goldMaterial());
        contact.position.set(x, -node.h / 2 + 13, 1.5);
        nodeGroup.add(contact);
      }
    } else if (node.variant === 'component') {
      const body = box(
        node.w * 0.72,
        node.h * 0.72,
        isDie ? 8 : 9,
        bodyMaterial(node.dim ? 0x2a2622 : 0x232a26)
      );
      body.userData.nodeId = node.id;
      meshes.push(body);

      for (const side of [-1, 1]) {
        const lead = box(node.w * 0.16, 7, 6, goldMaterial());
        lead.position.set((side * node.w * 0.44) / 1, -node.h * 0.36, 1);
        meshes.push(lead);
      }

      nodeGroup.add(body, ...meshes.slice(1));
    } else if (node.variant === 'block') {
      const color = node.isEntry ? 0x1d4a2c : node.isExit ? 0x4a2a14 : 0x252f2b;
      const body = box(node.w, node.h, 8, bodyMaterial(color));
      body.userData.nodeId = node.id;
      meshes.push(body);

      const edge = new THREE.Mesh(
        new THREE.BoxGeometry(node.w + 3, node.h + 3, 3),
        new THREE.MeshStandardMaterial({
          color: node.isEntry ? 0x3f8d5c : node.isExit ? 0x8a4a24 : COLOR.icEdge,
          roughness: 0.6,
          metalness: 0.25
        })
      );
      edge.position.z = -2.5;

      nodeGroup.add(body, edge);
    } else {
      const bodyMat = bodyMaterial(COLOR.ic);
      const body = box(node.w, node.h, 9, bodyMat);
      body.userData.nodeId = node.id;
      meshes.push(body);

      for (let x = -node.w / 2 + 14; x < node.w / 2 - 8; x += 16) {
        for (const side of [-1, 1]) {
          const leg = box(6, 6, 10, goldMaterial());
          leg.position.set(x, (side * node.h) / 2, -0.5);
          nodeGroup.add(leg);
        }
      }

      const notch = new THREE.Mesh(
        new THREE.CylinderGeometry(3.4, 3.4, 2, 12),
        new THREE.MeshBasicMaterial({ color: COLOR.gold })
      );
      notch.rotation.x = Math.PI / 2;
      notch.position.set(-node.w / 2 + 14, -node.h / 2 + 12, 5);
      nodeGroup.add(notch, body);
    }

    const isBay = node.variant === 'seated' || node.variant === 'socket';
    const label = makeLabel(
      // A bay on the rig gets three lines at most: the capabilities are the
      // inspector's job, and every extra line shrinks the text that has to be
      // read from across the board.
      isBay && onRig && node.h < 90
        ? // A DIMM slot is barely taller than the card in it: one line, printed
          // above the gold fingers, rather than three squeezed across them.
          [
            {
              text: `${node.designator} · ${node.title}`,
              size: 30,
              color: node.dim ? COLOR.dim : COLOR.goldText,
              weight: 600
            }
          ]
        : isBay && onRig
        ? [
            { text: node.designator, size: 30, color: COLOR.goldText, weight: 600 },
            { text: node.title, size: 34, color: node.dim ? COLOR.dim : COLOR.silk, weight: 600 },
            {
              text: node.lines[0] ?? node.subtitle,
              size: 24,
              // Bold, because a hairline stroke averages away when the board is
              // framed to fit a narrow panel.
              color: node.dim ? '#c4dbc9' : '#e2f1e8',
              weight: 600
            }
          ]
        : isBay
        ? [
            { text: node.designator, size: 15, color: COLOR.goldText, weight: 600 },
            { text: node.title, size: 22, color: node.dim ? COLOR.dim : COLOR.silk, weight: 600 },
            { text: node.subtitle, size: 13, color: COLOR.dim },
            ...(node.meta.length > 0
              ? [{ text: node.meta.join(' · '), size: 12, color: COLOR.faint }]
              : []),
            ...(node.lines.length > 0 ? [{ text: node.lines[0], size: 12, color: COLOR.faint }] : [])
          ]
        : node.variant === 'component' && onRig
        ? [
            { text: node.designator, size: 26, color: COLOR.goldText, weight: 600 },
            { text: node.title, size: 32, color: COLOR.silk, weight: 600 },
            { text: node.subtitle, size: 18, color: COLOR.dim }
          ]
        : node.variant === 'component'
        ? [
            { text: node.designator, size: 16, color: COLOR.goldText, weight: 600 },
            { text: node.title, size: 26, color: COLOR.silk, weight: 600 },
            { text: node.subtitle, size: 16, color: COLOR.dim }
          ]
        : node.variant === 'block'
          ? [
              { text: `${node.designator} · ${node.title}`, size: 20, color: COLOR.silk, weight: 600 },
              { text: node.subtitle, size: 15, color: COLOR.dim },
              ...node.lines.slice(0, 2).map((line) => ({
                text: line.length > 32 ? `${line.slice(0, 31)}…` : line,
                size: 14,
                color: COLOR.faint
              })),
              { text: node.meta.join(' · '), size: 13, color: COLOR.faint }
            ]
          : [
              { text: node.designator, size: 16, color: COLOR.goldText, weight: 600 },
              { text: node.title, size: 28, color: COLOR.silk, weight: 600 },
              { text: node.subtitle, size: 17, color: COLOR.dim },
              { text: node.meta.join(' · '), size: 14, color: COLOR.faint }
            ],
      (isBay || node.variant === 'component') && onRig
        ? 3
        : isBay
          ? node.w < 240
            ? 0.36
            : 0.44
          : node.variant === 'block'
            ? 0.62
            : 0.5,
      (isBay || node.variant === 'component') && onRig
        ? // Short bays (the DIMM slot is only 62 units tall) borrow the gap above
          // them rather than shrinking their designator away.
          { w: node.w * 0.92, h: Math.max(node.h * (node.h < 90 ? 0.7 : 0.86), node.h < 90 ? 0 : 96) }
        : undefined
    );
    if ((isBay || node.variant === 'component') && onRig) {
      // Sit the label inside its own footprint, centred: the bottom of a seated
      // card is its gold edge fingers, and text does not belong on them.
      label.position.set(0, 0, 16);
    } else {
      label.position.set(
        0,
        node.variant === 'seated' ? -node.h / 2 + 40 : node.h * 0.05,
        node.variant === 'seated' ? 16 : isDie ? 16 : 15
      );
    }
    nodeGroup.add(label);

    if (node.severity) {
      const led = new THREE.Mesh(
        new THREE.SphereGeometry(3.4, 10, 10),
        new THREE.MeshBasicMaterial({ color: SEVERITY[node.severity] })
      );
      const ledZ = node.variant === 'seated' ? 13 : node.variant === 'socket' ? 8 : (isDie ? 8 : 9) / 2 + 2;
      led.position.set(node.w / 2 - 12, node.h / 2 - 10, ledZ);
      nodeGroup.add(led);
    }

    if (node.dim) {
      nodeGroup.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          const material = child.material as THREE.MeshStandardMaterial;
          material.transparent = true;
          material.opacity = 0.45;
        }
      });
    }

    nodeGroup.position.set(node.x + shiftX + node.w / 2, centerY, faceZ + 4.5);
    group.add(nodeGroup);
    registry.set(node.id, meshes);
  }

  for (const trace of scene.traces) {
    const mapper = (p: Point) => new THREE.Vector3(p.x + shiftX, wy(p.y + shiftY), faceZ + 1.6);
    group.add(pointsToTrace(trace.points, mapper, signalColor(trace), 1.1));
    tracePoints.set(trace.id, trace.points.map(mapper));
  }

  return { group, registry, tracePoints };
}

/** Only the views that can actually open something advertise a double-click. */
const HINTS: Record<Scene['kind'], string> = {
  rig: 'drag to orbit · scroll to zoom · right-drag to pan · click a socket to read its part',
  rack: 'drag to orbit · scroll to zoom · right-drag to pan · double-click a card to pull it',
  card: 'drag to orbit · scroll to zoom · right-drag to pan · double-click an IC to open its die',
  die: 'drag to orbit · scroll to zoom · right-drag to pan · click a block to read its ops',
  empty: 'drag to orbit · scroll to zoom · right-drag to pan'
};

export function Scene3D({ scene, selected, onSelect, onOpen }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const threeSceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const contentRef = useRef<THREE.Group | null>(null);
  const registryRef = useRef<Map<string, THREE.Object3D[]>>(new Map());
  const tracePointsRef = useRef<Map<string, THREE.Vector3[]>>(new Map());
  const focusRef = useRef<THREE.Vector3[] | null>(null);
  const pulsesRef = useRef<{ mesh: THREE.Mesh; points: THREE.Vector3[]; offset: number }[]>([]);
  const gridRef = useRef<THREE.Texture>(gridTexture());
  const floorRef = useRef<THREE.GridHelper | null>(null);
  const hoverRef = useRef<string | null>(null);
  const selectedRef = useRef<string | null>(selected);
  const callbacksRef = useRef({ onSelect, onOpen });
  callbacksRef.current = { onSelect, onOpen };

  /** Set when the user orbits or zooms, so a resize does not yank the view back. */
  const userMovedRef = useRef(false);
  const sceneKindRef = useRef<Scene['kind']>(scene.kind);

  const viewAnimRef = useRef<{
    from: THREE.Vector3;
    to: THREE.Vector3;
    fromTarget: THREE.Vector3;
    toTarget: THREE.Vector3;
    start: number;
    duration: number;
  } | null>(null);

  const frameScene = (kind: Scene['kind']) => {
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    const content = contentRef.current;
    const scene3D = threeSceneRef.current;
    if (!camera || !controls || !content) return;

    // A zero-height stage during a layout switch makes the aspect NaN, and one
    // NaN projection is enough to wedge the camera for good.
    if (!Number.isFinite(camera.aspect) || camera.aspect <= 0) {
      camera.aspect = 1;
      camera.updateProjectionMatrix();
    }

    const focus = focusRef.current;
    const points: THREE.Vector3[] = focus && focus.length > 0 ? focus : [];
    if (points.length === 0) {
      const box3 = new THREE.Box3().setFromObject(content);
      for (const x of [box3.min.x, box3.max.x]) {
        for (const y of [box3.min.y, box3.max.y]) {
          for (const z of [box3.min.z, box3.max.z]) points.push(new THREE.Vector3(x, y, z));
        }
      }
    }

    const bounds = new THREE.Box3().setFromPoints(points);
    if (bounds.isEmpty()) return;

    const center = new THREE.Vector3();
    const size = new THREE.Vector3();
    bounds.getCenter(center);
    bounds.getSize(size);

    const direction =
      kind === 'rack'
        ? new THREE.Vector3(0.04, 1.05, 1.1).normalize()
        : kind === 'rig'
          ? // Three-quarter view. Straight on, a board is just a rectangle
            // with rectangles on it; from above and to one side, the hardware
            // standing in it reads as a machine.
            new THREE.Vector3(0.19, 0.9, 1).normalize()
          : new THREE.Vector3(0, 0, 1);

    // Fit by projection rather than a bounding sphere: a bench seen at an
    // angle is widest across a diagonal, and a sphere would frame empty air.
    const corners = points;

    const pad = kind === 'rig' ? 0.95 : kind === 'rack' ? 0.93 : 0.9;
    const toView = new THREE.Vector3();
    const fits = (distance: number) => {
      camera.position.copy(center).addScaledVector(direction, distance);
      camera.lookAt(center);
      camera.updateMatrixWorld();
      return corners.every((corner) => {
        // A point behind the camera projects near the middle of the frame, so
        // it would otherwise "fit" and pull the camera inside the board.
        toView.copy(corner).applyMatrix4(camera.matrixWorldInverse);
        if (!Number.isFinite(toView.z) || toView.z > -camera.near) return false;
        const projected = corner.clone().project(camera);
        if (!Number.isFinite(projected.x) || !Number.isFinite(projected.y)) return false;
        return Math.abs(projected.x) <= pad && Math.abs(projected.y) <= pad;
      });
    };

    const from = camera.position.clone();
    const fromTarget = controls.target.clone();

    let near = 10;
    let far = size.length() * 4 + 800;
    for (let step = 0; step < 26; step += 1) {
      const mid = (near + far) / 2;
      if (fits(mid)) far = mid;
      else near = mid;
    }
    const distance = far;

    // A tilted board is bottom-heavy: its parts rise off the far half, so the
    // box centre sits above the thing you actually see. Walk the aim onto the
    // centre of the projected silhouette instead.
    const aim = center.clone();
    for (let pass = 0; pass < 2; pass += 1) {
      camera.position.copy(aim).addScaledVector(direction, distance);
      camera.lookAt(aim);
      camera.updateMatrixWorld();

      let lowX = Infinity;
      let highX = -Infinity;
      let lowY = Infinity;
      let highY = -Infinity;
      for (const corner of corners) {
        const p = corner.clone().project(camera);
        lowX = Math.min(lowX, p.x);
        highX = Math.max(highX, p.x);
        lowY = Math.min(lowY, p.y);
        highY = Math.max(highY, p.y);
      }

      const halfH = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) * distance;
      const halfW = halfH * camera.aspect;
      const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
      const up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
      aim
        .addScaledVector(right, ((lowX + highX) / 2) * halfW)
        .addScaledVector(up, ((lowY + highY) / 2) * halfH);
    }

    // Fog is a depth cue, not a curtain: keep it well behind the bench, or the
    // whole scene fades into the void at this camera distance.
    if (scene3D?.fog instanceof THREE.Fog) {
      scene3D.fog.near = distance * 1.5;
      scene3D.fog.far = distance * 3.4;
    }

    const rest = aim.clone().addScaledVector(direction, distance);
    const start = Number.isFinite(from.x) && Number.isFinite(from.y) && Number.isFinite(from.z) ? from : rest;
    camera.position.copy(start);
    viewAnimRef.current = {
      from: start,
      to: rest,
      fromTarget: Number.isFinite(fromTarget.x) ? fromTarget : aim.clone(),
      toTarget: aim,
      start: performance.now(),
      duration: 620
    };
  };

  const rebuild = () => {
    const scene3D = threeSceneRef.current;
    const content = contentRef.current;
    if (!scene3D || !content) return;

    for (const child of [...content.children]) {
      content.remove(child);
      if (child instanceof THREE.Group) disposeTree(child);
      else disposeTree(child);
    }

    const pulses = pulsesRef.current;
    for (const pulse of pulses) scene3D.remove(pulse.mesh);
    pulsesRef.current = [];

    const built =
      scene.kind === 'rack'
        ? buildRack(scene, gridRef.current)
        : scene.kind === 'rig'
          ? buildRig(scene, gridRef.current)
          : buildFlat(scene, gridRef.current);

    content.add(built.group);
    registryRef.current = built.registry;
    tracePointsRef.current = built.tracePoints;

    const box3 = new THREE.Box3().setFromObject(built.group);
    const center = new THREE.Vector3();
    box3.getCenter(center);
    built.group.position.sub(center);
    content.position.set(0, 0, 0);

    // The focus points are measured before the group is re-centred; move them
    // with the group so the camera frames the machine rather than the bench.
    focusRef.current = built.focus
      ? built.focus.map((point) => point.clone().sub(center))
      : null;

    if (floorRef.current) floorRef.current.visible = scene.kind === 'rack';

    sceneKindRef.current = scene.kind;
    userMovedRef.current = false;
    frameScene(scene.kind);
    applyHighlight(selectedRef.current);
    buildPulses(selectedRef.current);
  };

  const applyHighlight = (id: string | null) => {
    for (const [nodeId, objects] of registryRef.current) {
      const active = nodeId === id;
      for (const object of objects) {
        object.traverse((child) => {
          if (child instanceof THREE.Mesh) {
            const material = child.material as THREE.MeshStandardMaterial;
            if (!material.emissive) return;
            material.emissive.setHex(active ? 0x4a3608 : 0x000000);
            material.emissiveIntensity = active ? 1 : 0;
          }
        });
      }
    }
  };

  const buildPulses = (id: string | null) => {
    const scene3D = threeSceneRef.current;
    if (!scene3D) return;
    for (const pulse of pulsesRef.current) scene3D.remove(pulse.mesh);
    pulsesRef.current = [];
    if (!id) return;

    let index = 0;
    for (const trace of scene.traces) {
      if (trace.fromId !== id && trace.toId !== id) continue;
      const points = tracePointsRef.current.get(trace.id);
      if (!points || points.length < 2) continue;

      const mesh = new THREE.Mesh(
        new THREE.SphereGeometry(3.6, 10, 10),
        new THREE.MeshBasicMaterial({ color: signalColor(trace) })
      );
      scene3D.add(mesh);
      pulsesRef.current.push({ mesh, points, offset: index * 0.22 });
      index += 1;
    }
  };

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(host.clientWidth || 800, host.clientHeight || 600);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.25;
    host.appendChild(renderer.domElement);
    renderer.domElement.className = 'stage-3d';
    rendererRef.current = renderer;

    const scene3D = new THREE.Scene();
    scene3D.background = new THREE.Color(COLOR.void);
    scene3D.fog = new THREE.Fog(COLOR.void, 1600, 4200);
    threeSceneRef.current = scene3D;

    const camera = new THREE.PerspectiveCamera(
      42,
      (host.clientWidth || 800) / (host.clientHeight || 600),
      1,
      12000
    );
    camera.position.set(0, 500, 900);
    cameraRef.current = camera;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.maxPolarAngle = Math.PI * 0.49;
    controls.minDistance = 60;
    controls.maxDistance = 6000;
    controls.target.set(0, 0, 0);
    controls.addEventListener('start', () => {
      viewAnimRef.current = null;
      userMovedRef.current = true;
    });
    controlsRef.current = controls;

    scene3D.add(new THREE.HemisphereLight(0xbfe6cd, 0x102118, 1.05));

    const key = new THREE.DirectionalLight(0xfdf6e3, 2.1);
    key.position.set(600, 1100, 700);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.near = 100;
    key.shadow.camera.far = 4000;
    key.shadow.camera.left = -1400;
    key.shadow.camera.right = 1400;
    key.shadow.camera.top = 1400;
    key.shadow.camera.bottom = -1400;
    key.shadow.bias = -0.0012;
    scene3D.add(key);

    const fill = new THREE.DirectionalLight(0x8fd0b0, 0.85);
    fill.position.set(-800, 500, -600);
    scene3D.add(fill);

    const floor = new THREE.GridHelper(5200, 52, 0x24503a, 0x152b20);
    floor.position.y = -90;
    floor.visible = false;
    (floor.material as THREE.Material).transparent = true;
    (floor.material as THREE.Material).opacity = 0.32;
    scene3D.add(floor);
    floorRef.current = floor;

    const content = new THREE.Group();
    contentRef.current = content;
    scene3D.add(content);

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downAt: { x: number; y: number } | null = null;

    const pick = (event: PointerEvent | MouseEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);

      const targets: THREE.Object3D[] = [];
      for (const objects of registryRef.current.values()) targets.push(...objects);
      const hits = raycaster.intersectObjects(targets, true);

      for (const hit of hits) {
        let current: THREE.Object3D | null = hit.object;
        while (current) {
          const id = current.userData?.nodeId;
          if (typeof id === 'string') return id;
          current = current.parent;
        }
      }

      return null;
    };

    const onPointerDown = (event: PointerEvent) => {
      downAt = { x: event.clientX, y: event.clientY };
    };

    const onPointerUp = (event: PointerEvent) => {
      if (!downAt) return;
      const moved = Math.hypot(event.clientX - downAt.x, event.clientY - downAt.y);
      downAt = null;
      if (moved > 5) return;
      callbacksRef.current.onSelect(pick(event));
    };

    const onDoubleClick = (event: MouseEvent) => {
      const id = pick(event);
      if (id) callbacksRef.current.onOpen(id);
    };

    const onPointerMove = (event: PointerEvent) => {
      const id = pick(event);
      if (id !== hoverRef.current) {
        hoverRef.current = id;
        renderer.domElement.style.cursor = id ? 'pointer' : 'grab';
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('dblclick', onDoubleClick);
    renderer.domElement.addEventListener('pointermove', onPointerMove);

    const resize = () => {
      const width = host.clientWidth;
      const height = host.clientHeight;
      if (width < 2 || height < 2) return;
      renderer.setSize(width, height);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      // The fit depends on the aspect ratio: a board framed in a narrow panel
      // must be re-framed when the panel widens, unless the user has taken
      // over the camera.
      if (!userMovedRef.current) frameScene(sceneKindRef.current);
    };

    const observer = new ResizeObserver(resize);
    observer.observe(host);

    const clock = new THREE.Clock();
    let raf = 0;

    const render = () => {
      raf = requestAnimationFrame(render);
      const delta = clock.getDelta();
      const now = performance.now();

      const anim = viewAnimRef.current;
      if (anim) {
        const t = Math.min(1, (now - anim.start) / anim.duration);
        const eased = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
        camera.position.lerpVectors(anim.from, anim.to, eased);
        controls.target.lerpVectors(anim.fromTarget, anim.toTarget, eased);
        if (t >= 1) viewAnimRef.current = null;
      }

      controls.update();

      for (const pulse of pulsesRef.current) {
        pulse.offset = (pulse.offset + delta * 0.35) % 1;
        const points = pulse.points;
        const total = points.length - 1;
        const scaled = pulse.offset * total;
        const index = Math.min(total - 1, Math.floor(scaled));
        const local = scaled - index;
        pulse.mesh.position.lerpVectors(points[index], points[index + 1], local);
      }

      renderer.render(scene3D, camera);
    };

    render();
    rebuild();

    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('dblclick', onDoubleClick);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      controls.dispose();
      disposeTree(content);
      renderer.dispose();
      renderer.domElement.remove();
      rendererRef.current = null;
      threeSceneRef.current = null;
      cameraRef.current = null;
      controlsRef.current = null;
      contentRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Rebuild geometry when the scene changes.
  useEffect(() => {
    rebuild();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene]);

  // Selection drives the emissive highlight and the signal pulses.
  useEffect(() => {
    selectedRef.current = selected;
    applyHighlight(selected);
    buildPulses(selected);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, scene]);

  return (
    <div className="stage" ref={hostRef}>
      <div className="stage-hint">{HINTS[scene.kind]}</div>
      {scene.nodes.length === 0 && <div className="stage-empty">Nothing on this board.</div>}
    </div>
  );
}
