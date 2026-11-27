# Phase roadmap — the machine

Phase 1 of the [project roadmap](../roadmap.md). Written when the order of work changed: hardware first, story last.

## Goal

A rig you can power on, and numbers you can argue with.

Concretely: the six Act I drivers compile and install; the BIOS enumerates the parts that are seated and loads each part's option ROM; POST halts on a driver that will not compile; boot reaches a hand-off; and the three documented symptoms measure out of the command model instead of being asserted in a document.

That last point is the real test. The story's claims — 24 FPS, 15% GPU, a scan too slow to avoid heuristic flags, a four-hour crack — are *outputs* of this phase, not inputs to the profiler. If the stock driver is swapped for the fixed one and the number does not move, the machine is wrong.

## Architecture decision

The machine's runtime is TypeScript in `web/src/`, not C# in `src/`.

Reason: this workspace has no .NET SDK, so anything written in C# cannot be compiled, run or verified here. The IDE also has to execute and hot-swap drivers in the browser, and a runtime that is already on the client avoids a server round trip per keystroke. `src/GhostRig.Analysis` (Roslyn) stays where it is: a read-only C# explorer, untouched by this phase.

If the project later needs the runtime server-side, `web/src/cscript` and `web/src/hw` are pure modules with no DOM or React dependency, which keeps a port mechanical.

## What exists today

| Path | What it is |
| --- | --- |
| `web/src/cscript/lexer.ts` | Tokens with line/column, comments, strings, numbers |
| `web/src/cscript/parser.ts` | `module Name;` header, attributes, fields, functions, statements, expressions |
| `web/src/cscript/ast.ts` | The syntax tree, and the `CSC####` diagnostic codes in one table |
| `web/src/cscript/values.ts` | 64-bit wrapping `int`, arrays, host objects, host commands |
| `web/src/cscript/interpreter.ts` | Scopes, control flow, step metering, per-entry-point budget |
| `web/src/cscript/module.ts` | Compile, install, hot-swap, `@Persist` carry-over |
| `web/src/hw/rig.ts` | Subsystems, sockets, parts, capability pins |
| `web/src/hw/devices.ts` | GPU, NIC, storage with a cycle model and telemetry |
| `web/src/hw/hardware.ts` | The `Hardware` and `TransferMode` host objects |
| `web/src/hw/bios.ts` | POST, bus link test, option ROM loading, hand-off |
| `web/src/hw/workloads.ts` | The three Act I workloads and their measurements |
| `web/tools/boot.mjs` | Headless boot + profiler; exit code gates the behaviour |

## Steps

### 1.1 Front end — checked

- [x] Tokenizer: identifiers, numbers, strings, punctuation, `//` and `/* */` comments, `CSC0001` on an unterminated literal.
- [x] Parser: `module Name;`, `@Attribute(args)`, `public`/`private`, `const`, `var`, typed fields, functions with parameters, `if`/`else`, `while`, `for`, `return`, blocks.
- [x] Expressions: assignment and compound assignment, `++`/`--`, precedence climbing over `|| && == != < > <= >= + - * / %`, member access, indexing, calls, `new T[n]`, literals.
- [x] `CSC0200` when `module Name;` does not match the filename; `CSC0201` when a `.drv` has no `@Driver`; `CSC0202` when `@Budget` is attached to a field.
- [x] All six shipped drivers parse.

### 1.2 Runtime — checked

- [x] Values: `int` wraps to signed 64-bit, `byte` masks to 8 bits, `bool`, `string`, `null`, arrays, host objects.
- [x] Scopes: block scope, function scope, module fields; const assignment rejected.
- [x] Steps: one per statement and per expression node; `@Budget(n)` read from the entry point; `CSC0400` when exceeded.
- [x] `cycles = steps × 1000 / ipc_milli` (Doc 7 §8.4), reported per invocation.
- [x] Every `Hardware.*` call reaches a device — the runtime has no other way to touch the machine.

### 1.3 Devices — checked, and calibrated

- [x] Capability pins come from the part: `MaxDrawBatch`, `BufferFrames`, `MaxBatch`, `RingSize`, `SectorBytes`, `ClockHz`.
- [x] A batch larger than the part supports is split by the part, so over-asking costs what the card can actually do.
- [x] Costs: 450-cycle arbitration + 64-cycle command, 1,000-cycle interrupt, 300 cycles per triangle, 32 cycles per packet of payload, 8 cycles per CPU byte, 1 cycle per DMA byte.
- [x] Deterministic sector contents (`byteAt`), so two runs of the same workload are identical.
- [x] Telemetry: commands, interrupts, packets, sectors, bytes moved, flushes, and derived rates.

The constants are **calibrated to the story's readouts**. Recorded here so nobody mistakes the output for measurement of real hardware.

### 1.4 BIOS — checked

- [x] POST banner, CPU, memory, socket and part counts.
- [x] Bus link test: one command per device, then counters reset.
- [x] Option ROM path `/sys/drivers/<class>/<module>.drv`, with the file's `module` matched to the part's driver.
- [x] A missing ROM halts POST; a compile error halts POST and prints `CSC####` with a line number.
- [x] An empty socket and a part with no driver are reported honestly rather than hidden.

### 1.5 Boot sequence — partial

- [x] POST ends with a hand-off line naming `/boot/kernel`.
- [ ] The kernel does not exist yet. Boot stops at the hand-off (phase 2).

### 1.6 Hot-swap — written, not checked

- [x] `ModuleHost.install` snapshots `@Persist` fields from the module it replaces and re-applies them to the new image.
- [ ] No run has swapped a module and compared state before and after. The storage fix depends on this (its 32-line cache is `@Persist`), so it must be checked before phase 2 relies on it.

### 1.7 The board in 3D — not started

The rig exists as data. It does not exist on screen yet.

- [ ] `scene.ts`: rig → plate, subsystem → zone band, socket → slot, part → card, capability → pin label, driver failure → fault LED.
- [ ] `Scene3D.tsx`: draw zones and seated parts; keep the existing picking and pulse behaviour.
- [ ] Boot screen: the POST log on a panel, in the order the BIOS produced it.
- [ ] Empty sockets and inert parts are visible as empty and inert.

### 1.8 The authoring loop — not started

- [ ] Recompile on edit, swap on success, keep `@Persist` state, re-run the workload, update the number. The runtime supports all of it; nothing in the UI drives it yet.

## How this gets checked

The phase's own gate, already in place and passing:

```
cd web && npm run boot
```

- exit 0: both rigs boot, each stock driver misses its target, each fixed driver meets it.
- exit 1: a rig failed to boot, a stock driver met its target, or a fixed driver missed it.

Then, for 1.7:

- [ ] `npm run build` passes.
- [ ] The dev server renders the rig with a part in each zone and an empty audio socket.
- [ ] The boot screen shows the POST log the harness prints.
- [ ] Clicking a part selects the card the tree selects.

Not checkable here: whether a player reads the board and finds the NIC without being told. That needs a person at a screen.

## Out of scope

The kernel, shell, IDE, apps, pages and story. Phase 1 ends at a hand-off line and a measured machine.

## Open questions

1. **Chassis topology** (`spec-reconciled.md` §8) is still unresolved. The story's bay is power-down, slot-in, reboot — a backplane with modules. This phase draws one board with subsystem zones, because that is what the existing scene maths supports; the backplane can replace the plate later without changing the rig data model. Confirm or overrule.
2. **Does the BIOS benchmark?** It does not — POST proves parts answer and drivers compile, and the *profiler* measures. That keeps "the desktop is at 24 FPS" a discovery rather than a boot message. Confirm.
3. **Calibration drift.** Three numbers land slightly off the story: 23.7 FPS against 24, 16.4% GPU against 15, and a 49.8% payload share where the story quotes 31%. The last is the same metric at a different batch size (8 versus the story's implicit smaller ring). Accept the model as it is, or tune the constants to hit the quoted figures exactly?
4. **`@Persist` semantics across a *failed* install.** Today a module that fails to compile is not installed, so its predecessor's state survives — which is the sensible behaviour, but it is an assumption, not a documented rule. Doc 7 §8.7 should decide it.
