/**
 * The workloads the profiler measures.
 *
 * These are the Act I beats expressed as three runs: a desktop frame, a port
 * scan, and a dictionary probe. They live next to the hardware because the
 * numbers they report are the device's, not the UI's: a workload only calls the
 * installed driver and then reads the counters the bus kept.
 *
 * The ratio that matters is the one the story uses. The stock driver and the
 * fixed driver are handed *the same workload*, so the difference in the
 * readout is the difference in the code — which is the only reason a player
 * would ever open the IDE.
 */

import { makeArray } from '../cscript/values.ts';
import type { Subsystem } from './rig.ts';
import type { Machine } from './hardware.ts';
import { VBLANK_FPS_CAP } from './devices.ts';

export interface Metric {
  label: string;
  value: string;
}

export interface Measurement {
  id: 'desktop' | 'scanner' | 'dictionary';
  title: string;
  driver: string;
  entry: string;
  target: string;
  steps: number;
  cpuCycles: number;
  deviceCycles: number;
  totalCycles: number;
  milliseconds: number;
  metrics: Metric[];
  verdict: 'pass' | 'fail';
}

export const FRAME_TRIANGLES = 3_000;
export const SCAN_PROBES = 65_536;
export const SCAN_DEADLINE_MS = 500;
export const DICTIONARY_PROBES_MEASURED = 256;
export const DICTIONARY_PROBES_FULL = 2_000_000;
/**
 * The dictionary's root index: eight sectors, so a 32-line cache can hold it
 * while buckets stream past. That is the whole point of the fixed driver's LRU
 * — a working set that fits is a working set that hits.
 */
export const INDEX_SECTORS = 8;
export const DICTIONARY_BUDGET_SECONDS = 600;

function driverModule(machine: Machine, subsystem: Subsystem): string {
  const part = machine.rig.sockets.find((s) => s.subsystem === subsystem)?.part;
  if (!part?.driver) {
    throw new Error(`No ${subsystem} driver is seated in this rig.`);
  }
  return part.driver;
}

function percent(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

export function formatDuration(seconds: number): string {
  if (seconds < 1) return `${(seconds * 1000).toFixed(0)} ms`;
  if (seconds < 90) return `${seconds.toFixed(1)} s`;
  if (seconds < 5400) return `${(seconds / 60).toFixed(1)} min`;
  return `${(seconds / 3600).toFixed(1)} h`;
}

/** Beat 1: one 3,000-triangle frame, presented through the seated GPU driver. */
export function measureDesktop(machine: Machine): Measurement {
  const { bus, host, rig } = machine;
  const driver = driverModule(machine, 'graphics');

  bus.reset();

  const frame = makeArray({ name: 'Triangle', array: false }, FRAME_TRIANGLES);
  for (let i = 0; i < FRAME_TRIANGLES; i += 1) frame.items[i] = i;

  const run = host.invoke(driver, 'Present', [frame]);

  const deviceCycles = bus.gpu.frameCycles();
  const totalCycles = deviceCycles + run.cycles;
  const milliseconds = totalCycles === 0 ? 0 : (totalCycles / rig.clockHz) * 1000;
  const fps = milliseconds === 0 ? VBLANK_FPS_CAP : Math.min(VBLANK_FPS_CAP, 1000 / milliseconds);
  const busy = totalCycles === 0 ? 0 : bus.gpu.rasterCycles / totalCycles;

  return {
    id: 'desktop',
    title: 'Desktop frame',
    driver,
    entry: 'Present',
    target: '≥ 55 FPS for a 3,000-triangle frame',
    steps: run.steps,
    cpuCycles: run.cycles,
    deviceCycles,
    totalCycles,
    milliseconds,
    verdict: fps >= 55 ? 'pass' : 'fail',
    metrics: [
      { label: 'Frame rate', value: `${fps.toFixed(1)} FPS` },
      { label: 'GPU busy', value: percent(busy) },
      { label: 'Commands', value: bus.gpu.commands.toLocaleString('en-US') },
      { label: 'Interrupts', value: bus.gpu.interrupts.toLocaleString('en-US') },
      { label: 'Frame time', value: `${milliseconds.toFixed(1)} ms` },
    ],
  };
}

/** Beat 3: a 65,536-probe port scan, queued through the seated NIC driver. */
export function measureScan(machine: Machine): Measurement {
  const { bus, host, rig } = machine;
  const driver = driverModule(machine, 'network');

  bus.reset();

  const queue = makeArray({ name: 'Packet', array: false }, SCAN_PROBES);
  for (let i = 0; i < SCAN_PROBES; i += 1) queue.items[i] = i;

  const run = host.invoke(driver, 'SendQueue', [queue]);

  const deviceCycles = bus.net.elapsedCycles();
  const totalCycles = deviceCycles + run.cycles;
  const milliseconds = totalCycles === 0 ? 0 : (totalCycles / rig.clockHz) * 1000;

  return {
    id: 'scanner',
    title: 'Port scan',
    driver,
    entry: 'SendQueue',
    target: `≤ ${SCAN_DEADLINE_MS} ms for ${SCAN_PROBES.toLocaleString('en-US')} probes`,
    steps: run.steps,
    cpuCycles: run.cycles,
    deviceCycles,
    totalCycles,
    milliseconds,
    verdict: milliseconds <= SCAN_DEADLINE_MS ? 'pass' : 'fail',
    metrics: [
      { label: 'Elapsed', value: `${milliseconds.toFixed(0)} ms` },
      { label: 'Payload share', value: percent(bus.net.commandEfficiency()) },
      { label: 'Commands', value: bus.net.commands.toLocaleString('en-US') },
      { label: 'Interrupts', value: bus.net.interrupts.toLocaleString('en-US') },
      { label: 'Packets', value: bus.net.packets.toLocaleString('en-US') },
    ],
  };
}

/**
 * Beat 4: the dictionary. A sampled run — 256 probes over a 4 GiB volume —
 * extrapolated to the full 2,000,000-probe crack, because running the whole
 * thing through the interpreter at the stock driver's cost is millions of VM
 * steps per second of simulated time.
 */
export function measureDictionary(machine: Machine): Measurement {
  const { bus, host, rig } = machine;
  const driver = driverModule(machine, 'storage');

  bus.reset();

  const sectorBytes = bus.storage.sectorBytes;
  const volumeSectors = Math.floor(rig.volumeBytes / sectorBytes);
  const buffer = makeArray({ name: 'byte', array: false }, sectorBytes);

  let cpuCycles = 0;
  let steps = 0;
  let entries = 0;

  for (let probe = 0; probe < DICTIONARY_PROBES_MEASURED; probe += 1) {
    const indexSector = probe % INDEX_SECTORS;
    const bucket =
      INDEX_SECTORS +
      ((Math.imul(probe, 2654435761) >>> 0) % Math.max(1, volumeSectors - INDEX_SECTORS));

    for (const lba of [indexSector, bucket]) {
      const run = host.invoke(driver, 'ReadSector', [lba, buffer]);
      cpuCycles += run.cycles;
      steps += run.steps;
      entries += 1;
    }
  }

  const deviceCycles = bus.storage.totalCycles();
  const totalCycles = deviceCycles + cpuCycles;
  const perProbe = totalCycles / DICTIONARY_PROBES_MEASURED;
  const estimatedSeconds = (perProbe * DICTIONARY_PROBES_FULL) / rig.clockHz;

  const requestedBytes = entries * sectorBytes;
  const cacheEfficiency =
    requestedBytes === 0 ? 0 : Math.max(0, 1 - bus.storage.bytesMoved / requestedBytes);

  return {
    id: 'dictionary',
    title: 'Dictionary probe',
    driver,
    entry: 'ReadSector',
    target: `full crack ≤ ${formatDuration(DICTIONARY_BUDGET_SECONDS)}`,
    steps,
    cpuCycles,
    deviceCycles,
    totalCycles,
    milliseconds: (totalCycles / rig.clockHz) * 1000,
    verdict: estimatedSeconds <= DICTIONARY_BUDGET_SECONDS ? 'pass' : 'fail',
    metrics: [
      { label: 'Full crack', value: formatDuration(estimatedSeconds) },
      { label: 'Cache efficiency', value: percent(cacheEfficiency) },
      { label: 'Sector fetches', value: bus.storage.sectorReads.toLocaleString('en-US') },
      { label: 'Byte reads', value: bus.storage.byteReads.toLocaleString('en-US') },
      { label: 'Flushes', value: bus.storage.flushes.toLocaleString('en-US') },
    ],
  };
}

export function measureAll(machine: Machine): Measurement[] {
  return [measureDesktop(machine), measureScan(machine), measureDictionary(machine)];
}
