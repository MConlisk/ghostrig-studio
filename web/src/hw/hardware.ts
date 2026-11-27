/**
 * The `Hardware` object a CScript driver sees.
 *
 * This is the seam the whole design turns on: a driver does not call into the
 * engine, it issues commands to a part. Every member here is either a
 * capability pin (read-only, advertised by the seated part) or a command (a
 * call that costs bus time and is measured). There is no escape hatch — no
 * clock, no file, no sleep — which is why every flaw in the game has to be a
 * flaw in how commands are structured.
 *
 * `TransferMode` is exposed the same way, as a host object, because the storage
 * driver reads `TransferMode.CPU` and `TransferMode.DMA` and the bus has to be
 * the thing that decides what those mean.
 */

import { CscriptError } from '../cscript/interpreter.ts';
import type { Span } from '../cscript/ast.ts';
import { DIAGNOSTIC } from '../cscript/ast.ts';
import type { CsArray, HostCommand, HostObject, Value } from '../cscript/values.ts';
import { isArray } from '../cscript/values.ts';
import { ModuleHost } from '../cscript/module.ts';
import {
  GpuDevice,
  NetDevice,
  StorageDevice,
  TRANSFER_CPU,
  TRANSFER_DMA,
} from './devices.ts';
import { partsOf, type Rig } from './rig.ts';

function command(
  name: string,
  invoke: (args: Value[], span?: Span) => Value,
): HostCommand {
  return { kind: 'command', name, invoke };
}

function fail(message: string, span?: Span): never {
  throw new CscriptError(DIAGNOSTIC.CSC0301, message, span ?? { line: 0, column: 0 });
}

function requireNumber(args: Value[], index: number, commandName: string, span?: Span): number {
  const value = args[index];
  if (typeof value !== 'number') {
    fail(`${commandName}: argument ${index + 1} must be an int.`, span);
  }
  return value;
}

function requireArray(args: Value[], index: number, commandName: string, span?: Span): CsArray {
  const value = args[index];
  if (!isArray(value)) {
    fail(`${commandName}: argument ${index + 1} must be an array.`, span);
  }
  return value;
}

export class HardwareBus {
  readonly rig: Rig;
  readonly gpu: GpuDevice;
  readonly net: NetDevice;
  readonly storage: StorageDevice;

  private readonly commands: Record<string, HostCommand>;

  constructor(rig: Rig) {
    this.rig = rig;
    const parts = partsOf(rig);

    const gfx = parts.find((p) => p.subsystem === 'graphics');
    const nic = parts.find((p) => p.subsystem === 'network');
    const disk = parts.find((p) => p.subsystem === 'storage');

    this.gpu = new GpuDevice(gfx?.model ?? 'none', gfx?.capabilities ?? []);
    this.net = new NetDevice(nic?.model ?? 'none', nic?.capabilities ?? []);
    this.storage = new StorageDevice(disk?.model ?? 'none', disk?.capabilities ?? []);

    this.commands = {
      DrawSingle: command('Hardware.DrawSingle', (_args) => {
        this.gpu.drawSingle();
        return null;
      }),

      Draw: command('Hardware.Draw', (args, span) => {
        requireArray(args, 0, 'Hardware.Draw', span);
        requireNumber(args, 1, 'Hardware.Draw', span);
        const count = requireNumber(args, 2, 'Hardware.Draw', span);
        this.gpu.draw(count);
        return null;
      }),

      SendPacket: command('Hardware.SendPacket', (_args) => {
        this.net.sendSingle();
        return null;
      }),

      SendPacketBatch: command('Hardware.SendPacketBatch', (args, span) => {
        requireArray(args, 0, 'Hardware.SendPacketBatch', span);
        requireNumber(args, 1, 'Hardware.SendPacketBatch', span);
        const count = requireNumber(args, 2, 'Hardware.SendPacketBatch', span);
        this.net.sendBatch(count);
        return null;
      }),

      ReadByte: command('Hardware.ReadByte', (args, span) => {
        const offset = requireNumber(args, 0, 'Hardware.ReadByte', span);
        return this.storage.readByte(offset);
      }),

      ReadSector: command('Hardware.ReadSector', (args, span) => {
        const lba = requireNumber(args, 0, 'Hardware.ReadSector', span);
        const buffer = requireArray(args, 1, 'Hardware.ReadSector', span);
        const offset = requireNumber(args, 2, 'Hardware.ReadSector', span);
        const mode = requireNumber(args, 3, 'Hardware.ReadSector', span);
        this.storage.readSector(lba, buffer, offset, mode === TRANSFER_DMA);
        return null;
      }),

      FlushCache: command('Hardware.FlushCache', () => {
        this.storage.flushCache();
        return null;
      }),
    };
  }

  reset(): void {
    this.gpu.reset();
    this.net.reset();
    this.storage.reset();
  }

  /** Capability pins, as numbers or strings, exactly as the part advertises them. */
  private pins(): Record<string, number | string> {
    return {
      MaxDrawBatch: this.gpu.maxDrawBatch,
      BufferFrames: this.gpu.bufferFrames,
      MaxBatch: this.net.maxBatch,
      RingSize: this.net.ringSize,
      SectorBytes: this.storage.sectorBytes,
      ClockHz: this.rig.clockHz,
      TransferWidth: 64,
    };
  }

  /** The `Hardware` identifier inside a driver. */
  host(): HostObject {
    const self = this;
    return {
      kind: 'hostObject',
      label: 'Hardware',
      get(name: string) {
        const pin = self.pins()[name];
        if (pin !== undefined) return pin;
        const found = self.commands[name];
        if (found) return found;
        return undefined;
      },
      names() {
        return [...Object.keys(self.pins()), ...Object.keys(self.commands)].sort();
      },
    };
  }

  /** The `TransferMode` identifier inside a driver. */
  transferMode(): HostObject {
    return {
      kind: 'hostObject',
      label: 'TransferMode',
      get(name: string) {
        if (name === 'CPU') return TRANSFER_CPU;
        if (name === 'DMA') return TRANSFER_DMA;
        return undefined;
      },
      names: () => ['CPU', 'DMA'],
    };
  }

  /**
   * Bus link test: one command per device, then reset. This is what the BIOS
   * does to prove the parts answer, before any driver is trusted with them.
   */
  selfTest(): { part: string; result: string }[] {
    this.reset();
    this.gpu.drawSingle();
    this.net.sendSingle();
    this.storage.readSector(0, null, 0, true);

    const links = [
      {
        part: this.gpu.model,
        result: `${this.gpu.commands} command · ${this.gpu.interrupts} interrupt`,
      },
      {
        part: this.net.model,
        result: `${this.net.commands} command · ${this.net.interrupts} interrupt`,
      },
      {
        part: this.storage.model,
        result: `${this.storage.commands} command · ${this.storage.sectorReads} sector`,
      },
    ];

    this.reset();
    return links;
  }
}

/** The three things a booted machine is: a rig, a bus, and installed modules. */
export interface Machine {
  rig: Rig;
  bus: HardwareBus;
  host: ModuleHost;
}

export function createMachine(rig: Rig): Machine {
  const bus = new HardwareBus(rig);
  const host = new ModuleHost({
    Hardware: bus.host(),
    TransferMode: bus.transferMode(),
  });
  return { rig, bus, host };
}
