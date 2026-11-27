#!/usr/bin/env node
/**
 * The hot-swap contract.
 *
 * Phase 1.6 installs a module over the top of the one already running and
 * carries `@Persist` fields across. The storage fix depends on it: its 32-line
 * LRU cache lives in `@Persist` arrays, so a player who swaps in the fixed
 * build expects the cache that was already warm to stay warm.
 *
 * This check does not trust the snapshot it took. It proves the carry three
 * ways:
 *
 *   1. the interpreter object is a different one (the module really was
 *      replaced, not silently reused),
 *   2. the persisted fields read the same after the swap as before it,
 *   3. re-reading the sectors that were cached does not touch the device.
 *
 * Then it swaps in a build with the `@Persist` attributes stripped, where the
 * same cached reads *must* miss. That control is what makes the first result
 * mean something: if the state were being carried some other way, the stripped
 * build would still hit.
 *
 * Exit code 1 when the contract does not hold, so this can gate a commit.
 */

import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createKestrelRig } from '../src/hw/rig.ts';
import { createMachine } from '../src/hw/hardware.ts';
import { boot } from '../src/hw/bios.ts';
import { makeArray } from '../src/cscript/values.ts';

const here = dirname(fileURLToPath(import.meta.url));
const projectRoot = resolve(here, '..', '..');

const STORAGE_ROM = '/sys/drivers/storage/StorageController.drv';
const DRIVERS = [
  ['gpu', 'LegacyGpuDriver'],
  ['net', 'NetCardDriver'],
  ['storage', 'StorageController'],
];
const MODULE = 'StorageController';
const SECTOR_BYTES = 512;
/** The dictionary's index sectors, plus buckets that stream past them. */
const LBAS = [0, 1, 2, 3, 4, 5, 6, 7, 400, 401, 402];

function source(variant, driverClass, name) {
  return readFileSync(join(projectRoot, 'content', 'act1', variant, driverClass, `${name}.drv`), 'utf8');
}

function fixedRoms() {
  const roms = new Map();
  for (const [driverClass, name] of DRIVERS) {
    roms.set(`/sys/drivers/${driverClass}/${name}.drv`, source('fixed', driverClass, name));
  }
  return roms;
}

function readAll(machine, buffer) {
  for (const lba of LBAS) {
    machine.host.invoke(MODULE, 'ReadSector', [lba, buffer]);
  }
}

function summarise(snapshot) {
  return [...snapshot.entries()]
    .map(([name, value]) => {
      if (value && typeof value === 'object' && value.kind === 'array') {
        const head = value.items.slice(0, 6).join(',');
        return `${name}[${value.items.length}] ${head}${value.items.length > 6 ? '…' : ''}`;
      }
      return `${name}=${value}`;
    })
    .join(' · ');
}

const separator = '─'.repeat(78);
console.log('HOT-SWAP');
console.log(separator);

let failed = false;
function check(ok, message) {
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${message}`);
  if (!ok) failed = true;
}

const machine = createMachine(createKestrelRig());
const report = boot({ rig: machine.rig, bus: machine.bus, host: machine.host, roms: fixedRoms() });

if (report.halted) {
  console.error('The rig did not boot; the hot-swap check cannot run.');
  process.exit(1);
}

const buffer = makeArray({ name: 'byte', array: false }, SECTOR_BYTES);
readAll(machine, buffer);

const warm = machine.bus.storage.sectorReads;
const before = summarise(machine.host.snapshot(MODULE));
const oldInterpreter = machine.host.interpreter(MODULE);
console.log(`  warm cache   ${LBAS.length} sectors · ${warm} sector fetches`);
console.log(`  state        ${before}`);
console.log();

// A new build of the same driver: the version comment moves, the code does not.
const nextBuild = source('fixed', 'storage', MODULE).replace('2.2.0', '2.2.1');
const installation = machine.host.install(nextBuild, STORAGE_ROM);
const newInterpreter = machine.host.interpreter(MODULE);

check(
  installation.diagnostics.every((diagnostic) => diagnostic.severity !== 'error'),
  'the replacement build compiles and installs',
);
check(newInterpreter !== oldInterpreter, 'the running image is a new interpreter, not the old one');

const after = summarise(machine.host.snapshot(MODULE));
check(after === before, `@Persist fields read the same after the swap · ${after}`);

const fetchesBeforeCachedReads = machine.bus.storage.sectorReads;
readAll(machine, buffer);
const cachedFetches = machine.bus.storage.sectorReads - fetchesBeforeCachedReads;
check(
  cachedFetches === 0,
  `${LBAS.length} cached sectors re-read after the swap · ${cachedFetches} device fetches`,
);
console.log();

// Control: the same build with @Persist removed must lose the cache, or the
// first result proves nothing about the carry-over.
const stripped = source('fixed', 'storage', MODULE).replace(/^@Persist[ \t]*\r?\n/gm, '');
machine.host.install(stripped, STORAGE_ROM);

const cold = summarise(machine.host.snapshot(MODULE));
check(cold === '', `a build without @Persist carries nothing · ${cold || '(empty)'}`);

const fetchesBeforeColdReads = machine.bus.storage.sectorReads;
readAll(machine, buffer);
const coldFetches = machine.bus.storage.sectorReads - fetchesBeforeColdReads;
check(
  coldFetches === LBAS.length,
  `control: ${LBAS.length} sectors fetched from the device again · ${coldFetches}`,
);

console.log(separator);
console.log(
  failed
    ? 'FAIL: the hot-swap does not carry @Persist state as Doc 7 §8.7 requires.'
    : 'PASS: a hot-swap keeps @Persist state, and a build without it starts cold.',
);
process.exitCode = failed ? 1 : 0;
