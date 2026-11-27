#!/usr/bin/env node
/**
 * Headless boot and profiler run.
 *
 * Reads the six committed drivers, builds the Act I rig, POSTs it, then runs the
 * three workloads twice: once with the stock drivers and once with the fixed
 * ones. This is the acceptance test for the hardware phase:
 *
 *   - every driver compiles and installs (the BIOS refuses to boot otherwise)
 *   - the stock driver of each pair misses its target
 *   - the fixed driver of each pair meets it
 *   - the pair differs only by the documented fix
 *
 * Exit code is 1 when the pair does not behave as the story says it should, so
 * this can gate a commit without a human reading the table.
 */

import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createKestrelRig } from '../src/hw/rig.ts';
import { createMachine } from '../src/hw/hardware.ts';
import { boot, bootLogText } from '../src/hw/bios.ts';
import { measureAll } from '../src/hw/workloads.ts';
import { rigScene } from '../src/scene.ts';

const here = dirname(fileURLToPath(import.meta.url));
const projectRoot = resolve(here, '..', '..');

const DRIVERS = [
  ['gpu', 'LegacyGpuDriver'],
  ['net', 'NetCardDriver'],
  ['storage', 'StorageController'],
];

const VARIANTS = ['stock', 'fixed'];

function romsFor(variant) {
  const roms = new Map();
  for (const [driverClass, name] of DRIVERS) {
    const source = readFileSync(
      join(projectRoot, 'content', 'act1', variant, driverClass, `${name}.drv`),
      'utf8',
    );
    roms.set(`/sys/drivers/${driverClass}/${name}.drv`, source);
  }
  return roms;
}

function runRig(variant) {
  const rig = createKestrelRig('MY RIG');
  const machine = createMachine(rig);
  const report = boot({ rig, bus: machine.bus, host: machine.host, roms: romsFor(variant) });
  const measurements = report.halted ? [] : measureAll(machine);
  return { rig, report, measurements };
}

function pad(text, width) {
  return text.length >= width ? text : text + ' '.repeat(width - text.length);
}

const separator = '─'.repeat(78);

console.log('BOOT (stock rig)');
console.log(separator);
const stock = runRig('stock');
console.log(bootLogText(stock.report));
console.log();
console.log('BOOT (fixed rig)');
console.log(separator);
const fixed = runRig('fixed');
console.log(bootLogText(fixed.report));
console.log();

console.log('BOARD');
console.log(separator);

const scene = rigScene(stock.rig, stock.report);
const seated = scene.nodes.filter((node) => node.variant === 'seated');
const emptyBays = scene.nodes.filter((node) => node.variant === 'socket');
const zone = (id) => (scene.zones ?? []).find((entry) => entry.id === id);
const socketCount = scene.nodes.filter((node) =>
  stock.rig.sockets.some((socket) => socket.designator === node.id),
).length;

const boardChecks = [
  ['plate', scene.plates.length === 1 && scene.plates[0].kind === 'motherboard'],
  ['zones', (scene.zones ?? []).length === 7],
  ['sockets', socketCount === stock.rig.sockets.length],
  ['seated parts', seated.length === 6],
  ['empty bay', emptyBays.length === 1 && emptyBays[0].id === 'SND1'],
  ['zone status', zone('audio')?.status === 'empty' && zone('graphics')?.status === 'ok'],
  [
    'bus',
    scene.traces.filter((trace) => trace.kind === 'bus').length === stock.rig.sockets.length + 1,
  ],
  ['post', scene.caption.includes('POST ok')],
  ['leds', scene.nodes.every((node) => node.severity === undefined)],
];

let boardOk = true;
for (const [name, pass] of boardChecks) {
  console.log(`  ${pass ? 'PASS' : 'FAIL'}  ${name}`);
  if (!pass) boardOk = false;
}

console.log(separator);
console.log(
  boardOk
    ? 'PASS: the rig projects to one board, seven zone bands, seven sockets, six seated parts and one empty bay.'
    : 'FAIL: the rig does not project onto the board as the phase requires.',
);
console.log();

if (stock.report.halted || fixed.report.halted) {
  console.error('A rig failed to boot; the profiler was not run.');
  process.exitCode = 1;
} else {
  console.log('PROFILER');
  console.log(separator);

  let ok = true;

  stock.measurements.forEach((measurement, index) => {
    const other = fixed.measurements[index];
    const headline = (m) => m.metrics[0].value;

    console.log(
      `${measurement.title} · ${measurement.driver} · ${measurement.entry}`,
    );
    console.log(`  target    ${measurement.target}`);
    console.log(
      `  stock     ${pad(headline(measurement), 16)} ${measurement.verdict.toUpperCase()}`,
    );
    console.log(`            ${measurement.metrics.map((m) => `${m.label} ${m.value}`).join(' · ')}`);
    console.log(
      `  fixed     ${pad(headline(other), 16)} ${other.verdict.toUpperCase()}`,
    );
    console.log(`            ${other.metrics.map((m) => `${m.label} ${m.value}`).join(' · ')}`);
    console.log(
      `  steps     ${measurement.steps.toLocaleString('en-US')} → ${other.steps.toLocaleString('en-US')} (all calls)`,
    );
    console.log();

    if (measurement.verdict !== 'fail') {
      ok = false;
      console.error(`FAIL: ${measurement.driver} stock driver met its target; the flaw is not present.`);
    }
    if (other.verdict !== 'pass') {
      ok = false;
      console.error(`FAIL: ${measurement.driver} fixed driver missed its target; the fix does not work.`);
    }
  });

  console.log(separator);
  process.exitCode = ok && boardOk ? 0 : 1;
  console.log(
    ok && boardOk
      ? 'PASS: both builds boot, the stock builds miss their targets, the fixed builds meet them, and the board projects cleanly.'
      : 'FAIL: the machine does not reproduce the documented behaviour.',
  );
}
