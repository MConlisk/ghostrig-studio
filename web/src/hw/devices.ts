/**
 * Simulated devices.
 *
 * Every device is a command sink with a cycle model. A driver hands it work;
 * the device charges what the work actually costs on this board — arbitration
 * to get the bus, a command word, an interrupt on completion, and the device's
 * own processing. Nothing here reads a clock or sleeps, so the simulation is
 * deterministic and replayable, which is what the step meter and the profiler
 * need.
 *
 * The constants are tuned to the story's readouts, not measured from real
 * silicon: with a 3,000-triangle frame on this bus the stock GPU driver lands on
 * ~24 FPS at ~16% GPU utilisation, and the stock storage driver on a full
 * 4 GiB pass inside a working day. Where the story gives a number (24 FPS, 15%,
 * "four-hour estimate"), the model is calibrated to reproduce it; the roadmap
 * records that as calibration, not as measurement.
 */

import type { CsArray } from '../cscript/values.ts';
import type { Capability } from './rig.ts';

/** One command's cost on the shared bus: arbitration window plus command word. */
export const BUS_ARBITRATION_CYCLES = 450;
export const BUS_COMMAND_CYCLES = 64;
/** A completion interrupt costs the CPU this much, and blocks the bus. */
export const BUS_INTERRUPT_CYCLES = 1_000;

export const GPU_RASTER_CYCLES_PER_TRIANGLE = 300;

export const NETWORK_PAYLOAD_CYCLES_PER_PACKET = 32;

export const STORAGE_SECTOR_BYTES = 512;
export const STORAGE_CPU_BYTE_CYCLES = 8;
export const STORAGE_DMA_BYTE_CYCLES = 1;
/** A flush is one command to the array: the driver must win the bus to do it. */
export const STORAGE_FLUSH_CYCLES = BUS_ARBITRATION_CYCLES + BUS_COMMAND_CYCLES;

/** The panel cannot show more than this; a faster card just idles at vblank. */
export const VBLANK_FPS_CAP = 60;

/** `TransferMode.CPU` and `TransferMode.DMA`, mirrored into CScript by the bus. */
export const TRANSFER_CPU = 0;
export const TRANSFER_DMA = 1;

const commandCycles = () => BUS_ARBITRATION_CYCLES + BUS_COMMAND_CYCLES;

/** Deterministic sector contents: the same LBA always reads the same byte. */
export function byteAt(offset: number): number {
  const scrambled = Math.imul(offset ^ 0x9e3779b9, 0x85ebca6b) >>> 0;
  return (scrambled >>> 24) & 0xff;
}

function capabilityNumber(capabilities: Capability[], name: string, fallback: number): number {
  const found = capabilities.find((c) => c.name === name)?.value;
  return typeof found === 'number' ? found : fallback;
}

export class GpuDevice {
  readonly model: string;
  readonly maxDrawBatch: number;
  readonly bufferFrames: number;

  commands = 0;
  interrupts = 0;
  triangles = 0;
  busCycles = 0;
  rasterCycles = 0;

  constructor(model: string, capabilities: Capability[]) {
    this.model = model;
    this.maxDrawBatch = capabilityNumber(capabilities, 'MaxDrawBatch', 64);
    this.bufferFrames = capabilityNumber(capabilities, 'BufferFrames', 2);
  }

  reset(): void {
    this.commands = 0;
    this.interrupts = 0;
    this.triangles = 0;
    this.busCycles = 0;
    this.rasterCycles = 0;
  }

  /** One command, one interrupt, one triangle — the stock driver's pattern. */
  drawSingle(): void {
    this.issue(1);
  }

  /**
   * A batch request. A card with `MaxDrawBatch` 64 splits anything larger into
   * 64-triangle commands, so over-asking costs the same as asking the right
   * size: the card protects itself, the driver still pays.
   */
  draw(count: number): void {
    let remaining = Math.max(0, Math.trunc(count));
    if (remaining === 0) return;
    while (remaining > 0) {
      const chunk = Math.min(remaining, this.maxDrawBatch);
      this.issue(chunk);
      remaining -= chunk;
    }
  }

  private issue(triangles: number): void {
    this.commands += 1;
    this.interrupts += 1;
    this.busCycles += commandCycles();
    this.triangles += triangles;
    this.rasterCycles += triangles * GPU_RASTER_CYCLES_PER_TRIANGLE;
  }

  /** Bus, raster and interrupt handling are serial on this board. */
  frameCycles(): number {
    return this.busCycles + this.rasterCycles + this.interrupts * BUS_INTERRUPT_CYCLES;
  }

  /** Share of the frame the rasteriser was actually working. */
  utilisation(): number {
    const total = this.frameCycles();
    return total === 0 ? 0 : this.rasterCycles / total;
  }

  fps(clockHz: number): number {
    const total = this.frameCycles();
    if (total === 0) return VBLANK_FPS_CAP;
    return Math.min(VBLANK_FPS_CAP, clockHz / total);
  }
}

export class NetDevice {
  readonly model: string;
  readonly maxBatch: number;
  readonly ringSize: number;

  commands = 0;
  interrupts = 0;
  packets = 0;
  busCycles = 0;
  payloadCycles = 0;

  constructor(model: string, capabilities: Capability[]) {
    this.model = model;
    this.maxBatch = capabilityNumber(capabilities, 'MaxBatch', 8);
    this.ringSize = capabilityNumber(capabilities, 'RingSize', 64);
  }

  reset(): void {
    this.commands = 0;
    this.interrupts = 0;
    this.packets = 0;
    this.busCycles = 0;
    this.payloadCycles = 0;
  }

  sendSingle(): void {
    this.issue(1);
  }

  sendBatch(count: number): void {
    let remaining = Math.max(0, Math.trunc(count));
    if (remaining === 0) return;
    while (remaining > 0) {
      const chunk = Math.min(remaining, this.maxBatch);
      this.issue(chunk);
      remaining -= chunk;
    }
  }

  private issue(packets: number): void {
    this.commands += 1;
    this.interrupts += 1;
    this.busCycles += commandCycles();
    this.packets += packets;
    this.payloadCycles += packets * NETWORK_PAYLOAD_CYCLES_PER_PACKET;
  }

  /** The scan is bus-bound: command windows plus the interrupts they raise. */
  elapsedCycles(): number {
    return this.busCycles + this.interrupts * BUS_INTERRUPT_CYCLES;
  }

  /** Payload as a share of the bus window it was carried in. */
  commandEfficiency(): number {
    return this.busCycles === 0 ? 0 : this.payloadCycles / this.busCycles;
  }
}

export class StorageDevice {
  readonly model: string;
  readonly sectorBytes: number;

  commands = 0;
  byteReads = 0;
  sectorReads = 0;
  flushes = 0;
  busCycles = 0;
  transferCycles = 0;
  flushCycles = 0;
  bytesMoved = 0;

  constructor(model: string, capabilities: Capability[]) {
    this.model = model;
    this.sectorBytes = capabilityNumber(capabilities, 'SectorBytes', STORAGE_SECTOR_BYTES);
  }

  reset(): void {
    this.commands = 0;
    this.byteReads = 0;
    this.sectorReads = 0;
    this.flushes = 0;
    this.busCycles = 0;
    this.transferCycles = 0;
    this.flushCycles = 0;
    this.bytesMoved = 0;
  }

  /** A single byte across the bus, CPU-driven: one command per byte. */
  readByte(offset: number): number {
    this.commands += 1;
    this.byteReads += 1;
    this.busCycles += commandCycles();
    this.transferCycles += STORAGE_CPU_BYTE_CYCLES;
    this.bytesMoved += 1;
    return byteAt(offset);
  }

  /**
   * One command for a whole sector. `dma` moves bytes at the array's width;
   * CPU mode still pays per byte, which is how a block read can be slower than
   * it looks.
   */
  readSector(lba: number, buffer: CsArray | null, offset: number, dma: boolean): void {
    this.commands += 1;
    this.sectorReads += 1;
    this.busCycles += commandCycles();
    this.transferCycles += this.sectorBytes * (dma ? STORAGE_DMA_BYTE_CYCLES : STORAGE_CPU_BYTE_CYCLES);
    this.bytesMoved += this.sectorBytes;

    if (!buffer) return;
    const base = lba * this.sectorBytes;
    for (let i = 0; i < this.sectorBytes; i += 1) {
      const at = offset + i;
      if (at < 0 || at >= buffer.items.length) continue;
      buffer.items[at] = byteAt(base + i);
    }
  }

  /** Discarding the sector cache. Cheap to write, disastrous to call per byte. */
  flushCache(): void {
    this.commands += 1;
    this.flushes += 1;
    this.flushCycles += STORAGE_FLUSH_CYCLES;
  }

  totalCycles(): number {
    return this.busCycles + this.transferCycles + this.flushCycles;
  }
}
