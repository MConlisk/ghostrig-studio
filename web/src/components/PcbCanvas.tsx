import { useCallback, useEffect, useRef, useState } from 'react';
import type { ComponentSymbol, Plate, Point, Scene, SceneNode, SceneTrace } from '../scene';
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
  steel: '#9fb0a8',
  steelDark: '#5c6b64',
  ic: '#161a1c',
  icHeader: '#20262a',
  icBorder: '#33403a',
  ceramic: '#15120f',
  ceramicEdge: '#3a322a'
};

const MONO = "ui-monospace, 'SFMono-Regular', Menlo, Consolas, monospace";
const SEVERITY = { error: '#f55248', warning: '#ffd630', info: '#40afff' };

function sceneBounds(scene: Scene) {
  const xs: number[] = [];
  const ys: number[] = [];

  for (const plate of scene.plates) {
    xs.push(plate.x, plate.x + plate.w);
    ys.push(plate.y, plate.y + plate.h);
  }

  for (const node of scene.nodes) {
    xs.push(node.x, node.x + node.w);
    ys.push(node.y, node.y + node.h + 20);
  }

  if (xs.length === 0) {
    return { x: 0, y: 0, w: 900, h: 520 };
  }

  const minX = Math.min(...xs) - 60;
  const minY = Math.min(...ys) - 56;
  const maxX = Math.max(...xs) + 60;
  const maxY = Math.max(...ys) + 56;

  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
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

function drawGrid(ctx: CanvasRenderingContext2D, plate: Plate, spacing: number) {
  ctx.save();
  roundRect(ctx, plate.x + 10, plate.y + 10, plate.w - 20, plate.h - 20, 10);
  ctx.clip();

  for (let x = plate.x + 10; x < plate.x + plate.w; x += spacing) {
    const major = Math.round((x - plate.x) / spacing) % 5 === 0;
    ctx.strokeStyle = major ? PCB.gridMajor : PCB.gridMinor;
    ctx.lineWidth = major ? 1 : 0.6;
    ctx.beginPath();
    ctx.moveTo(x, plate.y);
    ctx.lineTo(x, plate.y + plate.h);
    ctx.stroke();
  }

  for (let y = plate.y + 10; y < plate.y + plate.h; y += spacing) {
    const major = Math.round((y - plate.y) / spacing) % 5 === 0;
    ctx.strokeStyle = major ? PCB.gridMajor : PCB.gridMinor;
    ctx.lineWidth = major ? 1 : 0.6;
    ctx.beginPath();
    ctx.moveTo(plate.x, y);
    ctx.lineTo(plate.x + plate.w, y);
    ctx.stroke();
  }

  ctx.restore();
}

function drawMountingHole(ctx: CanvasRenderingContext2D, x: number, y: number, r = 10) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = PCB.gold;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(x, y, r * 0.45, 0, Math.PI * 2);
  ctx.fillStyle = PCB.shadow;
  ctx.fill();
}

function drawMotherboard(ctx: CanvasRenderingContext2D, plate: Plate) {
  ctx.fillStyle = PCB.shadow;
  roundRect(ctx, plate.x + 9, plate.y + 11, plate.w, plate.h, 14);
  ctx.fill();

  ctx.fillStyle = PCB.mask;
  roundRect(ctx, plate.x, plate.y, plate.w, plate.h, 12);
  ctx.fill();

  ctx.fillStyle = PCB.plane;
  roundRect(ctx, plate.x + 12, plate.y + 12, plate.w - 24, plate.h - 24, 9);
  ctx.fill();

  drawGrid(ctx, plate, 26);

  ctx.strokeStyle = PCB.bevel;
  ctx.lineWidth = 1.4;
  roundRect(ctx, plate.x + 0.5, plate.y + 0.5, plate.w - 1, plate.h - 1, 12);
  ctx.stroke();

  drawMountingHole(ctx, plate.x + 26, plate.y + 26);
  drawMountingHole(ctx, plate.x + plate.w - 26, plate.y + 26);
  drawMountingHole(ctx, plate.x + 26, plate.y + plate.h - 26);
  drawMountingHole(ctx, plate.x + plate.w - 26, plate.y + plate.h - 26);

  // PCI slots: recessed connectors with gold contacts, cards sit in them.
  for (const slot of plate.slots) {
    ctx.fillStyle = '#07100a';
    roundRect(ctx, slot.x - 4, slot.y - 2, slot.w + 8, slot.h + 6, 3);
    ctx.fill();

    ctx.strokeStyle = '#2c4a38';
    ctx.lineWidth = 1;
    roundRect(ctx, slot.x - 4, slot.y - 2, slot.w + 8, slot.h + 6, 3);
    ctx.stroke();

    for (let x = slot.x + 6; x < slot.x + slot.w - 4; x += 9) {
      ctx.fillStyle = PCB.goldDark;
      ctx.fillRect(x, slot.y + 2, 3, slot.h - 4);
    }

    ctx.fillStyle = 'rgba(127,174,149,0.55)';
    ctx.font = `8px ${MONO}`;
    ctx.textAlign = 'left';
    ctx.fillText(`PCIe ${slot.index}`, slot.x - 2, slot.y + slot.h + 13);
  }

  ctx.textAlign = 'left';
  ctx.fillStyle = PCB.silkDim;
  ctx.font = `9px ${MONO}`;
  ctx.fillText(plate.designator, plate.x + 44, plate.y + 24);
  ctx.fillText('MOTHERBOARD', plate.x + 44, plate.y + 36);

  ctx.fillStyle = PCB.silk;
  ctx.font = `600 14px ${MONO}`;
  ctx.fillText(truncate(ctx, plate.title, plate.w * 0.5), plate.x + 44, plate.y + 56);

  ctx.fillStyle = PCB.silkDim;
  ctx.font = `10px ${MONO}`;
  ctx.fillText(plate.subtitle, plate.x + 44, plate.y + 72);

  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(232,188,68,0.75)';
  ctx.font = `9px ${MONO}`;
  ctx.fillText('ATX · 6-LAYER · REV 0.2', plate.x + plate.w - 44, plate.y + plate.h - 22);
  ctx.textAlign = 'left';
}

function drawCardPlate(ctx: CanvasRenderingContext2D, plate: Plate) {
  ctx.fillStyle = PCB.shadow;
  roundRect(ctx, plate.x + 6, plate.y + 8, plate.w, plate.h, 8);
  ctx.fill();

  ctx.fillStyle = PCB.mask;
  roundRect(ctx, plate.x, plate.y, plate.w, plate.h, 7);
  ctx.fill();

  ctx.fillStyle = PCB.plane;
  roundRect(ctx, plate.x + 10, plate.y + 10, plate.w - 20, plate.h - 20, 5);
  ctx.fill();

  drawGrid(ctx, plate, 22);

  ctx.strokeStyle = PCB.bevel;
  ctx.lineWidth = 1.4;
  roundRect(ctx, plate.x + 0.5, plate.y + 0.5, plate.w - 1, plate.h - 1, 7);
  ctx.stroke();

  // Steel bracket with its screw tab.
  ctx.fillStyle = PCB.steelDark;
  roundRect(ctx, plate.x + 8, plate.y + 8, 15, plate.h - 30, 2);
  ctx.fill();
  ctx.fillStyle = PCB.steel;
  roundRect(ctx, plate.x + 9, plate.y + 9, 12, plate.h - 32, 2);
  ctx.fill();
  ctx.fillStyle = PCB.shadow;
  ctx.beginPath();
  ctx.arc(plate.x + 16, plate.y + 34, 4, 0, Math.PI * 2);
  ctx.fill();

  // Gold edge fingers.
  const fingerTop = plate.y + plate.h - 18;
  ctx.fillStyle = PCB.goldDark;
  ctx.fillRect(plate.x + 34, fingerTop, plate.w - 60, 16);
  for (let x = plate.x + 38; x < plate.x + plate.w - 30; x += 12) {
    ctx.fillStyle = PCB.gold;
    ctx.fillRect(x, fingerTop + 1, 6, 14);
  }

  drawMountingHole(ctx, plate.x + plate.w - 22, plate.y + 22, 7);

  ctx.textAlign = 'left';
  ctx.fillStyle = PCB.silkDim;
  ctx.font = `9px ${MONO}`;
  ctx.fillText('CARD · CLASS', plate.x + 36, plate.y + 24);

  ctx.fillStyle = PCB.silk;
  ctx.font = `600 15px ${MONO}`;
  ctx.fillText(truncate(ctx, plate.title, plate.w - 120), plate.x + 36, plate.y + 46);

  ctx.fillStyle = PCB.silkDim;
  ctx.font = `10px ${MONO}`;
  ctx.fillText(truncate(ctx, plate.subtitle, plate.w - 120), plate.x + 36, plate.y + 62);

  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(232,188,68,0.75)';
  ctx.font = `9px ${MONO}`;
  ctx.fillText('REV 1.0', plate.x + plate.w - 34, plate.y + 42);
  ctx.textAlign = 'left';
}

function drawDiePlate(ctx: CanvasRenderingContext2D, plate: Plate) {
  ctx.fillStyle = PCB.shadow;
  roundRect(ctx, plate.x + 7, plate.y + 9, plate.w, plate.h, 10);
  ctx.fill();

  const gradient = ctx.createLinearGradient(plate.x, plate.y, plate.x, plate.y + plate.h);
  gradient.addColorStop(0, '#1d1813');
  gradient.addColorStop(0.5, PCB.ceramic);
  gradient.addColorStop(1, '#0c0a08');
  ctx.fillStyle = gradient;
  roundRect(ctx, plate.x, plate.y, plate.w, plate.h, 8);
  ctx.fill();

  ctx.strokeStyle = PCB.ceramicEdge;
  ctx.lineWidth = 1.2;
  roundRect(ctx, plate.x + 0.5, plate.y + 0.5, plate.w - 1, plate.h - 1, 8);
  ctx.stroke();

  // Lead frame.
  for (let y = plate.y + 24; y < plate.y + plate.h - 18; y += 13) {
    ctx.fillStyle = PCB.goldDark;
    ctx.fillRect(plate.x - 9, y, 12, 6);
    ctx.fillRect(plate.x + plate.w - 3, y, 12, 6);
  }

  ctx.beginPath();
  ctx.arc(plate.x + 22, plate.y + 22, 4, 0, Math.PI * 2);
  ctx.fillStyle = PCB.gold;
  ctx.fill();

  ctx.textAlign = 'left';
  ctx.fillStyle = PCB.silkDim;
  ctx.font = `9px ${MONO}`;
  ctx.fillText('IC DIE · METHOD CONTROL FLOW', plate.x + 36, plate.y + 26);

  ctx.fillStyle = PCB.silk;
  ctx.font = `600 13px ${MONO}`;
  ctx.fillText(truncate(ctx, plate.title, plate.w - 90), plate.x + 36, plate.y + 46);

  ctx.fillStyle = PCB.silkDim;
  ctx.font = `9px ${MONO}`;
  ctx.fillText(truncate(ctx, plate.subtitle, plate.w - 90), plate.x + 36, plate.y + 62);
}

function drawGlyph(ctx: CanvasRenderingContext2D, symbol: ComponentSymbol, cx: number, cy: number) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = '#d6e4da';
  ctx.fillStyle = '#d6e4da';
  ctx.lineWidth = 1.3;
  ctx.lineJoin = 'round';

  switch (symbol) {
    case 'resistor':
      ctx.beginPath();
      ctx.moveTo(-17, 0);
      ctx.lineTo(-11, 0);
      for (let i = 0; i < 4; i++) {
        ctx.lineTo(-8 + i * 4, i % 2 === 0 ? -7 : 7);
      }
      ctx.lineTo(8, 0);
      ctx.lineTo(17, 0);
      ctx.stroke();
      break;

    case 'capacitor':
      ctx.beginPath();
      ctx.moveTo(-17, 0);
      ctx.lineTo(-4, 0);
      ctx.moveTo(-4, -8);
      ctx.lineTo(-4, 8);
      ctx.moveTo(4, -8);
      ctx.lineTo(4, 8);
      ctx.moveTo(4, 0);
      ctx.lineTo(17, 0);
      ctx.stroke();
      break;

    case 'led':
      ctx.beginPath();
      ctx.moveTo(-17, 0);
      ctx.lineTo(-6, 0);
      ctx.moveTo(-6, -7);
      ctx.lineTo(-6, 7);
      ctx.lineTo(5, 0);
      ctx.closePath();
      ctx.moveTo(5, -7);
      ctx.lineTo(5, 7);
      ctx.moveTo(5, 0);
      ctx.lineTo(17, 0);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(7, -10);
      ctx.lineTo(12, -14);
      ctx.moveTo(12, -14);
      ctx.lineTo(9, -13.5);
      ctx.moveTo(12, -14);
      ctx.lineTo(11.5, -11);
      ctx.stroke();
      break;

    case 'memory':
      ctx.beginPath();
      ctx.rect(-11, -7, 22, 14);
      ctx.stroke();
      for (let i = 0; i < 4; i++) {
        const px = -7 + i * 5;
        ctx.beginPath();
        ctx.moveTo(px, 7);
        ctx.lineTo(px, 11);
        ctx.moveTo(px, -7);
        ctx.lineTo(px, -11);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(-17, 0);
      ctx.lineTo(-11, 0);
      ctx.moveTo(11, 0);
      ctx.lineTo(17, 0);
      ctx.stroke();
      break;

    case 'crystal':
      ctx.beginPath();
      ctx.rect(-6, -8, 12, 16);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-17, 0);
      ctx.lineTo(-6, 0);
      ctx.moveTo(6, 0);
      ctx.lineTo(17, 0);
      ctx.moveTo(-12, -7);
      ctx.lineTo(-12, 7);
      ctx.moveTo(12, -7);
      ctx.lineTo(12, 7);
      ctx.stroke();
      break;

    case 'header':
      ctx.beginPath();
      ctx.rect(-18, -8, 36, 16);
      ctx.stroke();
      for (let i = 0; i < 4; i++) {
        ctx.beginPath();
        ctx.rect(-14 + i * 8, -4, 5, 8);
        ctx.stroke();
      }
      break;

    case 'network':
      ctx.beginPath();
      ctx.rect(-12, -7, 24, 14);
      ctx.stroke();
      for (let i = 0; i < 4; i++) {
        const px = -8 + i * 6;
        ctx.beginPath();
        ctx.moveTo(px, -7);
        ctx.lineTo(px, 7);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(-18, 0);
      ctx.lineTo(-12, 0);
      ctx.moveTo(12, 0);
      ctx.lineTo(18, 0);
      ctx.stroke();
      break;

    case 'jumper':
      ctx.beginPath();
      ctx.moveTo(-17, 0);
      ctx.lineTo(-8, 0);
      ctx.moveTo(8, 0);
      ctx.lineTo(17, 0);
      ctx.stroke();
      for (const px of [-8, 0, 8]) {
        ctx.beginPath();
        ctx.arc(px, 0, 2.2, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.rect(-6, -5, 12, 10);
      ctx.stroke();
      break;

    case 'socket':
      ctx.beginPath();
      ctx.rect(-12, -9, 24, 18);
      ctx.stroke();
      for (let i = 0; i < 3; i++) {
        const py = -6 + i * 6;
        ctx.beginPath();
        ctx.moveTo(-12, py);
        ctx.lineTo(-17, py);
        ctx.moveTo(12, py);
        ctx.lineTo(17, py);
        ctx.stroke();
      }
      break;

    case 'testpoint':
      ctx.beginPath();
      ctx.arc(0, 0, 5.5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-15, 0);
      ctx.lineTo(-5.5, 0);
      ctx.moveTo(5.5, 0);
      ctx.lineTo(15, 0);
      ctx.stroke();
      break;
  }

  ctx.restore();
}

function drawSeverity(ctx: CanvasRenderingContext2D, node: SceneNode, x: number, y: number, radius = 3.4) {
  if (!node.severity) return;
  const color = SEVERITY[node.severity];
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.shadowColor = color;
  ctx.shadowBlur = 8;
  ctx.fill();
  ctx.shadowBlur = 0;
}

function drawCardNode(ctx: CanvasRenderingContext2D, node: SceneNode, selected: boolean, hovered: boolean) {
  ctx.save();
  ctx.globalAlpha = node.dim ? 0.6 : 1;

  ctx.fillStyle = 'rgba(0,0,0,0.6)';
  roundRect(ctx, node.x + 4, node.y + 6, node.w, node.h, 5);
  ctx.fill();

  const gradient = ctx.createLinearGradient(node.x, node.y, node.x + node.w, node.y + node.h);
  gradient.addColorStop(0, '#14522c');
  gradient.addColorStop(0.55, '#0e4224');
  gradient.addColorStop(1, '#0a3520');
  ctx.fillStyle = gradient;
  roundRect(ctx, node.x, node.y, node.w, node.h, 4);
  ctx.fill();

  ctx.strokeStyle = selected ? PCB.gold : '#1f6b41';
  ctx.lineWidth = selected ? 1.8 : 1;
  roundRect(ctx, node.x + 0.5, node.y + 0.5, node.w - 1, node.h - 1, 4);
  ctx.stroke();

  if (selected || hovered) {
    ctx.strokeStyle = selected ? 'rgba(232,188,68,0.4)' : 'rgba(148,200,172,0.22)';
    ctx.lineWidth = 4;
    roundRect(ctx, node.x - 2, node.y - 2, node.w + 4, node.h + 4, 6);
    ctx.stroke();
  }

  // Steel bracket + screw hole.
  ctx.fillStyle = PCB.steelDark;
  ctx.fillRect(node.x + 6, node.y + 6, 11, node.h - 24);
  ctx.fillStyle = PCB.steel;
  ctx.fillRect(node.x + 7, node.y + 7, 8, node.h - 26);
  ctx.fillStyle = PCB.shadow;
  ctx.beginPath();
  ctx.arc(node.x + 11, node.y + 22, 3, 0, Math.PI * 2);
  ctx.fill();

  // Populated board silhouette: two packages and a row of passives.
  for (let i = 0; i < 2; i++) {
    const w = i === 0 ? 62 : 44;
    const h = 26;
    const x = node.x + 26 + i * 70;
    const y = node.y + 94;
    ctx.fillStyle = '#101513';
    roundRect(ctx, x, y, w, h, 2);
    ctx.fill();
    ctx.strokeStyle = '#2a3a31';
    ctx.lineWidth = 1;
    roundRect(ctx, x, y, w, h, 2);
    ctx.stroke();
    for (let px = x + 5; px < x + w - 3; px += 8) {
      ctx.fillStyle = PCB.goldDark;
      ctx.fillRect(px, y + h, 3, 3);
    }
  }

  for (let i = 0; i < 4; i++) {
    ctx.fillStyle = '#1c241f';
    ctx.fillRect(node.x + 28 + i * 26, node.y + 138, 11, 7);
    ctx.fillStyle = PCB.goldDark;
    ctx.fillRect(node.x + 26 + i * 26, node.y + 140, 2, 3);
    ctx.fillRect(node.x + 39 + i * 26, node.y + 140, 2, 3);
  }

  // Edge fingers entering the slot.
  const fingerTop = node.y + node.h - 16;
  for (let x = node.x + 24; x < node.x + node.w - 12; x += 11) {
    ctx.fillStyle = PCB.gold;
    ctx.fillRect(x, fingerTop, 6, 16);
  }

  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(232,188,68,0.85)';
  ctx.font = `8px ${MONO}`;
  ctx.fillText(node.designator, node.x + 24, node.y + 18);

  drawSeverity(ctx, node, node.x + node.w - 14, node.y + 16);

  ctx.fillStyle = PCB.silk;
  ctx.font = `600 12px ${MONO}`;
  ctx.fillText(truncate(ctx, node.title, node.w - 34), node.x + 24, node.y + 36);

  ctx.fillStyle = PCB.silkDim;
  ctx.font = `9px ${MONO}`;
  ctx.fillText(truncate(ctx, node.subtitle, node.w - 32), node.x + 24, node.y + 52);

  ctx.fillStyle = 'rgba(148,188,168,0.62)';
  ctx.font = `8px ${MONO}`;
  ctx.fillText(node.meta.join(' · '), node.x + 24, node.y + 66);

  ctx.restore();
}

function drawIcNode(ctx: CanvasRenderingContext2D, node: SceneNode, selected: boolean, hovered: boolean) {
  ctx.save();
  ctx.globalAlpha = node.dim ? 0.55 : 1;

  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  roundRect(ctx, node.x + 4, node.y + 6, node.w, node.h, 6);
  ctx.fill();

  // DIP legs.
  for (let x = node.x + 14; x < node.x + node.w - 8; x += 15) {
    ctx.fillStyle = PCB.goldDark;
    ctx.fillRect(x, node.y - 4, 5, 5);
    ctx.fillRect(x, node.y + node.h - 1, 5, 5);
  }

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

  ctx.beginPath();
  ctx.arc(node.x + 14, node.y + node.h - 14, 2.6, 0, Math.PI * 2);
  ctx.fillStyle = PCB.gold;
  ctx.fill();

  ctx.textAlign = 'left';
  ctx.fillStyle = PCB.silkDim;
  ctx.font = `9px ${MONO}`;
  ctx.fillText(node.designator, node.x + 12, node.y + 16);

  drawSeverity(ctx, node, node.x + node.w - 14, node.y + 14);

  ctx.fillStyle = PCB.silk;
  ctx.font = `600 13px ${MONO}`;
  ctx.fillText(truncate(ctx, node.title, node.w - 60), node.x + 12, node.y + 36);

  ctx.fillStyle = PCB.silkDim;
  ctx.font = `10px ${MONO}`;
  ctx.fillText(truncate(ctx, node.subtitle, node.w - 24), node.x + 12, node.y + 53);

  const meta = node.meta.join(' · ');
  if (meta) {
    ctx.fillStyle = 'rgba(148,188,168,0.62)';
    ctx.font = `9px ${MONO}`;
    ctx.fillText(truncate(ctx, meta, node.w - 24), node.x + 12, node.y + node.h - 12);
  }

  for (const pad of node.pads) {
    const color = SIGNAL_COLORS[pad.signal];
    ctx.fillStyle = PCB.gold;
    roundRect(ctx, pad.x - 4, pad.y - 7, 8, 14, 2);
    ctx.fill();
    ctx.fillStyle = color;
    roundRect(ctx, pad.x - 1.6, pad.y - 3.4, 3.2, 6.8, 1);
    ctx.fill();
  }

  ctx.restore();
}

function drawComponentNode(ctx: CanvasRenderingContext2D, node: SceneNode, selected: boolean, hovered: boolean) {
  ctx.save();
  ctx.globalAlpha = node.dim ? 0.62 : 1;

  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  roundRect(ctx, node.x + 3, node.y + 4, node.w, node.h, 3);
  ctx.fill();

  ctx.fillStyle = '#1a211d';
  roundRect(ctx, node.x, node.y, node.w, node.h, 3);
  ctx.fill();

  ctx.strokeStyle = selected ? PCB.gold : hovered ? '#4d6a5b' : '#2c3a33';
  ctx.lineWidth = selected ? 1.6 : 1;
  roundRect(ctx, node.x + 0.5, node.y + 0.5, node.w - 1, node.h - 1, 3);
  ctx.stroke();

  // Solder pads on both leads.
  for (const pad of node.pads) {
    ctx.fillStyle = PCB.gold;
    roundRect(ctx, pad.x - 3, pad.y - 8, 6, 16, 1.5);
    ctx.fill();
  }

  drawGlyph(ctx, node.symbol ?? 'testpoint', node.x + 30, node.y + node.h / 2);

  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(232,188,68,0.8)';
  ctx.font = `8px ${MONO}`;
  ctx.fillText(node.designator, node.x + 54, node.y + 15);

  ctx.fillStyle = PCB.silk;
  ctx.font = `600 11px ${MONO}`;
  ctx.fillText(truncate(ctx, node.title, node.w - 66), node.x + 54, node.y + 29);

  ctx.fillStyle = PCB.silkDim;
  ctx.font = `9px ${MONO}`;
  ctx.fillText(truncate(ctx, node.subtitle, node.w - 66), node.x + 54, node.y + 42);

  drawSeverity(ctx, node, node.x + node.w - 10, node.y + 10, 3);

  ctx.restore();
}

function drawBlockNode(ctx: CanvasRenderingContext2D, node: SceneNode, selected: boolean, hovered: boolean) {
  ctx.save();

  ctx.fillStyle = 'rgba(0,0,0,0.5)';
  roundRect(ctx, node.x + 3, node.y + 5, node.w, node.h, 5);
  ctx.fill();

  ctx.fillStyle = node.isEntry ? '#13291b' : node.isExit ? '#26170f' : '#141a17';
  roundRect(ctx, node.x, node.y, node.w, node.h, 4);
  ctx.fill();

  ctx.strokeStyle = selected ? PCB.gold : node.isEntry ? '#3f8d5c' : node.isExit ? '#8a4a24' : '#2b3a32';
  ctx.lineWidth = selected ? 1.8 : 1;
  roundRect(ctx, node.x + 0.5, node.y + 0.5, node.w - 1, node.h - 1, 4);
  ctx.stroke();

  if (selected || hovered) {
    ctx.strokeStyle = selected ? 'rgba(232,188,68,0.3)' : 'rgba(148,200,172,0.16)';
    ctx.lineWidth = 4;
    roundRect(ctx, node.x - 2, node.y - 2, node.w + 4, node.h + 4, 6);
    ctx.stroke();
  }

  for (const pad of node.pads) {
    ctx.fillStyle = PCB.gold;
    roundRect(ctx, pad.x - 5, pad.y - 3, 10, 6, 1.5);
    ctx.fill();
    ctx.fillStyle = SIGNAL_COLORS[pad.signal];
    roundRect(ctx, pad.x - 2.6, pad.y - 1.2, 5.2, 2.4, 1);
    ctx.fill();
  }

  ctx.textAlign = 'left';
  ctx.fillStyle = node.isEntry ? '#9ff0bb' : node.isExit ? '#ffb877' : PCB.silkDim;
  ctx.font = `9px ${MONO}`;
  ctx.fillText(node.designator, node.x + 12, node.y + 16);

  ctx.fillStyle = PCB.silk;
  ctx.font = `600 11px ${MONO}`;
  ctx.fillText(node.title, node.x + 44, node.y + 16);

  ctx.fillStyle = 'rgba(214,232,222,0.82)';
  ctx.font = `10px ${MONO}`;
  ctx.fillText(truncate(ctx, node.subtitle ?? '', node.w - 24), node.x + 12, node.y + 38);

  for (let i = 0; i < node.lines.length; i++) {
    ctx.fillStyle = 'rgba(150,180,164,0.7)';
    ctx.font = `9px ${MONO}`;
    ctx.fillText(truncate(ctx, node.lines[i], node.w - 24), node.x + 12, node.y + 54 + i * 12);
  }

  ctx.fillStyle = 'rgba(148,188,168,0.55)';
  ctx.font = `8px ${MONO}`;
  ctx.fillText(node.meta.join(' · '), node.x + 12, node.y + node.h - 10);

  ctx.restore();
}

function drawNode(ctx: CanvasRenderingContext2D, node: SceneNode, selected: boolean, hovered: boolean) {
  switch (node.variant) {
    case 'card':
      drawCardNode(ctx, node, selected, hovered);
      break;
    case 'component':
      drawComponentNode(ctx, node, selected, hovered);
      break;
    case 'block':
      drawBlockNode(ctx, node, selected, hovered);
      break;
    default:
      drawIcNode(ctx, node, selected, hovered);
  }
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
  scene: Scene,
  selected: string | null,
  hovered: string | null,
  time: number
) {
  for (const trace of scene.traces) {
    const color = SIGNAL_COLORS[trace.signal];
    const active = (selected && (trace.fromId === selected || trace.toId === selected)) || hovered === trace.id;
    const bus = scene.kind === 'rack';

    ctx.strokeStyle = 'rgba(0,0,0,0.45)';
    ctx.lineWidth = active ? 5 : bus ? 5 : 4;
    tracePath(ctx, trace);
    ctx.stroke();

    ctx.strokeStyle = color;
    ctx.globalAlpha = active ? 1 : 0.72;
    ctx.lineWidth = active ? 2.6 : bus ? 2.4 : 1.9;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    tracePath(ctx, trace);
    ctx.stroke();
    ctx.globalAlpha = 1;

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
    }
  }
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
    const b = sceneBounds(scene);
    const w = sizeRef.current.w || canvas.clientWidth || 1200;
    const h = sizeRef.current.h || canvas.clientHeight || 800;
    // A rack is an overview, so it may shrink further than a single board,
    // which stays above the point where silkscreen stops being readable.
    const minZoom = scene.kind === 'rack' ? 0.28 : 0.45;
    const k = Math.max(minZoom, Math.min(w / b.w, h / b.h, 1.15));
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

      for (const plate of current.plates) {
        if (plate.kind === 'motherboard') drawMotherboard(ctx, plate);
        else if (plate.kind === 'card') drawCardPlate(ctx, plate);
        else drawDiePlate(ctx, plate);
      }

      drawTraces(ctx, current, selectedId, hoveredId, time);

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
