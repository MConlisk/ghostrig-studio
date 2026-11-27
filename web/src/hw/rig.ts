/**
 * The rig: what is physically in the machine.
 *
 * Doc 7 §11 and Design Philosophy §2 make the board a *capability* view rather
 * than a decoration: a part advertises the surfaces its driver may use
 * (`MaxBatch`, `MaxDrawBatch`, `RingSize`, …), and a driver that asks for more
 * than the part offers gets less. The rig is therefore data, not geometry: the
 * 3D scene projects this list onto zones, sockets and cards, and the BIOS walks
 * the same list to enumerate parts.
 *
 * The Act I machine is a Kestrel-era box. Its numbers are calibrated so the
 * documented symptoms come out of the simulation rather than being asserted:
 * the frame rate, the GPU's idle percentage and the dictionary estimate all
 * fall out of the command model in `devices.ts`.
 */

export type Subsystem =
  | 'compute'
  | 'graphics'
  | 'network'
  | 'storage'
  | 'audio'
  | 'io'
  | 'logic';

/** Drawing order for zones on the board, and for the POST's part listing. */
export const SUBSYSTEM_ORDER: Subsystem[] = [
  'compute',
  'graphics',
  'network',
  'storage',
  'audio',
  'io',
  'logic',
];

export const SUBSYSTEM_LABEL: Record<Subsystem, string> = {
  compute: 'CPU',
  graphics: 'GFX',
  network: 'NET',
  storage: 'STO',
  audio: 'SND',
  io: 'IO',
  logic: 'LOGIC',
};

export interface Capability {
  name: string;
  value: number | string;
  unit?: string;
}

export interface Part {
  designator: string;
  subsystem: Subsystem;
  model: string;
  vendor: string;
  /** Module name of the option ROM, or null for a part with no driver. */
  driver: string | null;
  /** Driver class directory: `/sys/drivers/<driverClass>/<driver>.drv`. */
  driverClass: 'gpu' | 'net' | 'storage' | null;
  capabilities: Capability[];
}

export interface Socket {
  designator: string;
  subsystem: Subsystem;
  bus: string;
  width: number;
  part: Part | null;
}

export interface Rig {
  /** The player names this at first start; "MY RIG" is the label until then. */
  name: string;
  board: string;
  clockHz: number;
  memoryBytes: number;
  /** The volume the dictionary cracker has to read. */
  volumeBytes: number;
  sockets: Socket[];
}

/**
 * 130 MHz: the Kestrel K7's core clock. Chosen so the stock GPU driver's
 * command pattern lands on the story's 24 FPS at ~16% utilisation for a
 * 3,000-triangle frame — the model is calibrated to the readout.
 */
export const CLOCK_HZ = 130_000_000;
export const MEMORY_BYTES = 4 * 1024 * 1024 * 1024;
export const VOLUME_BYTES = 4 * 1024 * 1024 * 1024;

function socket(
  designator: string,
  subsystem: Subsystem,
  bus: string,
  width: number,
  part: Part | null,
): Socket {
  return { designator, subsystem, bus, width, part };
}

/**
 * The Act I rig. Empty sockets are real: the audio bay has nothing fitted, and
 * the POST says so rather than hiding it, because a missing part is a fact the
 * player can act on later.
 */
export function createKestrelRig(name = 'MY RIG'): Rig {
  return {
    name,
    board: 'Kestrel K7',
    clockHz: CLOCK_HZ,
    memoryBytes: MEMORY_BYTES,
    volumeBytes: VOLUME_BYTES,
    sockets: [
      socket('CPU1', 'compute', 'host', 64, {
        designator: 'CPU1',
        subsystem: 'compute',
        model: 'Kestrel K7',
        vendor: 'Kestrel Instruments',
        driver: null,
        driverClass: null,
        capabilities: [
          { name: 'Cores', value: 1 },
          { name: 'Clock', value: '130 MHz' },
          { name: 'Width', value: 64, unit: 'bit' },
        ],
      }),
      socket('MEM1', 'compute', 'ddr', 64, {
        designator: 'MEM1',
        subsystem: 'compute',
        model: 'DDR-1 4 GiB',
        vendor: 'Kestrel Instruments',
        driver: null,
        driverClass: null,
        capabilities: [{ name: 'Size', value: '4096 MiB' }],
      }),
      socket('GFX1', 'graphics', 'pcie', 16, {
        designator: 'GFX1',
        subsystem: 'graphics',
        model: 'Kestrel OM-1 Rasteriser',
        vendor: 'Kestrel Instruments',
        driver: 'LegacyGpuDriver',
        driverClass: 'gpu',
        capabilities: [
          { name: 'MaxDrawBatch', value: 64 },
          { name: 'BufferFrames', value: 2 },
          { name: 'Raster', value: 'Kestrel OM-1' },
        ],
      }),
      socket('NET1', 'network', 'pcie', 4, {
        designator: 'NET1',
        subsystem: 'network',
        model: 'OM-1 Port Sniffer',
        vendor: 'Kestrel Instruments',
        driver: 'NetCardDriver',
        driverClass: 'net',
        capabilities: [
          { name: 'MaxBatch', value: 8 },
          { name: 'RingSize', value: 64 },
          { name: 'CoalesceCap', value: 8 },
        ],
      }),
      socket('STO1', 'storage', 'sata', 4, {
        designator: 'STO1',
        subsystem: 'storage',
        model: 'Cryo-class Array',
        vendor: 'Cryo Systems',
        driver: 'StorageController',
        driverClass: 'storage',
        capabilities: [
          { name: 'SectorBytes', value: 512 },
          { name: 'QueueDepth', value: 32 },
          { name: 'DmaWidth', value: 512, unit: 'byte' },
        ],
      }),
      socket('SND1', 'audio', 'pcie', 1, null),
      socket('IO1', 'io', 'isa', 8, {
        designator: 'IO1',
        subsystem: 'io',
        model: 'Kestrel Serial',
        vendor: 'Kestrel Instruments',
        driver: null,
        driverClass: null,
        capabilities: [{ name: 'Ports', value: 2 }],
      }),
    ],
  };
}

export function partsOf(rig: Rig): Part[] {
  return rig.sockets.flatMap((s) => (s.part ? [s.part] : []));
}

export function capability(part: Part, name: string): number | string | undefined {
  return part.capabilities.find((c) => c.name === name)?.value;
}

export function numericCapability(part: Part, name: string, fallback: number): number {
  const value = capability(part, name);
  return typeof value === 'number' ? value : fallback;
}
