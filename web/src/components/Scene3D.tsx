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
  const baseline = 44;
  ctx.textBaseline = 'alphabetic';
  ctx.font = '600 34px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillStyle = status;
  ctx.fillText(zone.label, 18, baseline);

  const labelW = ctx.measureText(zone.label).width;
  const verdict = zone.status === 'fault' ? 'FAULT' : zone.status === 'empty' ? 'EMPTY' : 'OK';
  ctx.font = '600 20px ui-monospace, SFMono-Regular, Menlo, monospace';
  const verdictW = ctx.measureText(verdict).width;
  ctx.fillStyle = hexToRgba(status, 0.8);
  ctx.fillText(verdict, w - 18 - verdictW, baseline);

  ctx.font = '400 17px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillStyle = '#9dbcab';
  const captionX = 18 + labelW + 16;
  if (captionX + ctx.measureText(zone.caption).width < w - 18 - verdictW - 14) {
    ctx.fillText(zone.caption, captionX, baseline - 2);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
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

    const box3 = new THREE.Box3().setFromObject(content);
    if (box3.isEmpty()) return;

    const center = new THREE.Vector3();
    const size = new THREE.Vector3();
    box3.getCenter(center);
    box3.getSize(size);

    const vFov = THREE.MathUtils.degToRad(camera.fov);
    const hFov = 2 * Math.atan(Math.tan(vFov / 2) * camera.aspect);
    const margin = kind === 'rack' ? 0.92 : kind === 'rig' ? 1.04 : 1.1;
    // Frame the board's own extents rather than its bounding sphere: a wide,
    // flat board inside a sphere gets framed by a corner that is never on screen.
    const distanceV = size.y / 2 / Math.tan(vFov / 2);
    const distanceH = size.x / 2 / Math.tan(hFov / 2);
    const distance = Math.max(distanceV, distanceH) * margin + size.z / 2;

    // Fog is a depth cue, not a curtain: keep it well behind the board, or the
    // whole scene fades into the void at this camera distance.
    if (scene3D?.fog instanceof THREE.Fog) {
      scene3D.fog.near = distance * 1.5;
      scene3D.fog.far = distance * 3.4;
    }

    const direction =
      kind === 'rack'
        ? new THREE.Vector3(0.04, 1.05, 1.1).normalize()
        : kind === 'rig'
          ? new THREE.Vector3(0.02, 0.34, 1).normalize()
          : new THREE.Vector3(0, 0, 1);
    const offset = direction.multiplyScalar(distance);

    viewAnimRef.current = {
      from: camera.position.clone(),
      to: center.clone().add(offset),
      fromTarget: controls.target.clone(),
      toTarget: center.clone(),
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
        : buildFlat(scene, gridRef.current);

    content.add(built.group);
    registryRef.current = built.registry;
    tracePointsRef.current = built.tracePoints;

    const box3 = new THREE.Box3().setFromObject(built.group);
    const center = new THREE.Vector3();
    box3.getCenter(center);
    built.group.position.sub(center);
    content.position.set(0, 0, 0);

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
      const width = host.clientWidth || 800;
      const height = host.clientHeight || 600;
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
