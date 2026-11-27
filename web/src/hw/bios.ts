/**
 * The BIOS: power-on self test, option ROM loading, and hand-off.
 *
 * The BIOS is deliberately boring and deliberately honest. It enumerates what
 * is physically present, proves each part answers on the bus, loads each part's
 * option ROM from `/sys/drivers/<class>/<module>.drv`, compiles it, and refuses
 * to boot if a driver will not compile. It does not benchmark: a real POST does
 * not tell you the desktop is running at 24 FPS, and neither does this one.
 *
 * What it does prove is the rule the game is built on: *the hardware talks to
 * the OS through drivers, and the driver is the thing that ships with the part*.
 * A part with a broken driver does not boot. A part with a *slow* driver boots
 * perfectly, then runs at 24 FPS — which is the player's problem to find.
 */

import type { Diagnostic } from '../cscript/ast.ts';
import type { ModuleHost } from '../cscript/module.ts';
import type { Capability, Part, Rig } from './rig.ts';
import { SUBSYSTEM_LABEL, partsOf } from './rig.ts';
import type { HardwareBus } from './hardware.ts';

export type PostLevel = 'ok' | 'info' | 'warn' | 'fail';

export interface PostLine {
  level: PostLevel;
  text: string;
}

export interface PartReport {
  designator: string;
  subsystem: string;
  model: string;
  driver: string | null;
  romPath: string | null;
  entryPoints: string[];
  capabilities: Capability[];
  diagnostics: Diagnostic[];
  ok: boolean;
}

export interface BootReport {
  rigName: string;
  board: string;
  clockHz: number;
  lines: PostLine[];
  parts: PartReport[];
  installed: string[];
  halted: boolean;
  handoff: string;
}

export interface BootOptions {
  rig: Rig;
  bus: HardwareBus;
  host: ModuleHost;
  /** Absolute path → source text, e.g. `/sys/drivers/net/NetCardDriver.drv`. */
  roms: Map<string, string>;
}

const WIDTH = 38;

function pad(text: string): string {
  return text.length >= WIDTH ? text : text + ' '.repeat(WIDTH - text.length);
}

export function romPathFor(part: Part): string | null {
  if (!part.driver || !part.driverClass) return null;
  return `/sys/drivers/${part.driverClass}/${part.driver}.drv`;
}

export function boot(options: BootOptions): BootReport {
  const { rig, bus, host, roms } = options;
  const lines: PostLine[] = [];
  const reports: PartReport[] = [];

  const say = (level: PostLevel, text: string) => {
    lines.push({ level, text });
  };

  say('info', `GHOSTRIG BIOS 1.0 · ${rig.board}`);
  say('ok', `${pad('CPU1  Kestrel K7')}1 core · 64-bit · ${(rig.clockHz / 1_000_000).toFixed(0)} MHz`);
  say('ok', `${pad('MEM1  DDR-1')}${Math.round(rig.memoryBytes / (1024 * 1024))} MiB`);
  say('ok', `${pad('BUS   Kestrel backplane')}${rig.sockets.length} sockets · ${partsOf(rig).length} parts`);

  for (const link of bus.selfTest()) {
    say('ok', `${pad('LINK  ' + link.part)}${link.result}`);
  }

  let halted = false;

  for (const socket of rig.sockets) {
    if (!socket.part) {
      say('info', `${pad(`----  ${socket.designator} ${socket.bus}`)}empty socket`);
      continue;
    }

    const part = socket.part;
    const report: PartReport = {
      designator: socket.designator,
      subsystem: SUBSYSTEM_LABEL[part.subsystem],
      model: part.model,
      driver: part.driver,
      romPath: romPathFor(part),
      entryPoints: [],
      capabilities: part.capabilities,
      diagnostics: [],
      ok: true,
    };

    if (!part.driver || !report.romPath) {
      say(
        'info',
        `${pad(`${socket.designator}  ${part.model}`)}no driver · inert`,
      );
      reports.push(report);
      continue;
    }

    const source = roms.get(report.romPath);
    if (source === undefined) {
      report.ok = false;
      halted = true;
      say('fail', `${pad(`${socket.designator}  ${part.model}`)}no option ROM at ${report.romPath}`);
      reports.push(report);
      continue;
    }

    say('info', `${pad(`${socket.designator}  ROM`)}${report.romPath}`);

    const installation = host.install(source, report.romPath);
    report.diagnostics = installation.diagnostics;
    report.entryPoints = installation.entryPoints;

    const errors = installation.diagnostics.filter((d) => d.severity === 'error');
    if (errors.length > 0) {
      report.ok = false;
      halted = true;
      for (const error of errors) {
        say(
          'fail',
          `${pad(`${socket.designator}  ${error.code}`)}${error.message} (line ${error.line})`,
        );
      }
      reports.push(report);
      continue;
    }

    const entry = installation.entryPoints[0] ?? '(none)';
    const budget = host.interpreter(installation.name)?.budgetFor(entry) ?? 0;
    say(
      'ok',
      `${pad(`${socket.designator}  ${installation.name}`)}${entry} · ${budget.toLocaleString('en-US')} steps`,
    );
    reports.push(report);
  }

  const installed = host.installedNames();
  const failed = reports.filter((r) => !r.ok).length;

  if (failed > 0) {
    say('fail', `POST halted: ${failed} driver${failed === 1 ? '' : 's'} rejected.`);
  } else {
    say('ok', `${pad('ROM   ') }${installed.length} modules installed · ${installed.join(' ')}`);
  }

  const handoff = halted
    ? '/boot/kernel — not reached'
    : '/boot/kernel — not installed (phase 2: the kernel is the next build)';
  say(halted ? 'fail' : 'info', `${pad('HANDOFF')}${handoff}`);

  return {
    rigName: rig.name,
    board: rig.board,
    clockHz: rig.clockHz,
    lines,
    parts: reports,
    installed,
    halted,
    handoff,
  };
}

/** The POST log as plain text, for a terminal, a log file, or the 3D screen. */
export function bootLogText(report: BootReport): string {
  return report.lines.map((line) => line.text).join('\n');
}
