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
| `web/src/hw/roms.ts` | The browser's option ROM map, inlined from `content/act1` |
| `web/src/scene.ts` | Scene grammar, plus `rigScene`: rig → board, zone, socket, part, bus stub |
| `web/src/components/BootScreen.tsx` | The POST log, on the boot screen |
| `web/tools/boot.mjs` | Headless boot + profiler + board projection; exit code gates the behaviour |
| `web/tools/swap.mjs` | Hot-swap check: warm a cache, replace the module, prove it carried |

## Steps

### 1.1 Front end — checked

- [x] Tokenizer: identifiers, numbers, strings, punctuation, `//` and `/* */` comments, `CSC0001` on an unterminated literal.
- [x] Parser: `module Name;`, `@Attribute(args)`, `public`/`private`, `const`, `var`, typed fields, functions with parameters, `if`/`else`, `while`, `for`, `return`, blocks.
- [x] Expressions: assignment and compound assignment, `++`/`--`, precedence climbing over `|| && == != < > <= >= + - * / %`, member access, indexing, calls, `new T[n]`, literals.
- [x] `CSC0200` when `module Name;` does not match the filename; `CSC0201` when a `.drv` has no `@Driver`; `CSC0202` when `@Budget` is attached to a field.
- [x] All six shipped drivers parse, install and boot (`npm run boot`, exit 0), and the same rig projects onto the board (`BOARD` section, all checks pass).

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

### 1.6 Hot-swap — checked

- [x] `ModuleHost.install` snapshots `@Persist` fields from the module it replaces and re-applies them to the new image.
- [x] `npm run swap` warms the fixed `StorageController`'s 32-line cache with 11 sectors, installs a new build over it, and re-reads the same sectors: the `@Persist` fields are identical, the interpreter object is new, and the reads cost **0 device fetches**.
- [x] Control: the same build with its `@Persist` attributes stripped carries nothing, and the same 11 reads all miss. The control is what makes the first result about the carry-over rather than about luck.

### 1.7 The board in 3D — checked

- [x] `scene.ts` → `rigScene`: one motherboard plate, seven subsystem zone bands, one node per socket, the seated part as a card, capability pins as its meta line, the driver and POST result as its lines, and a bus stub from every socket to the backplane spine.
- [x] `Scene3D.tsx`: zone bands are painted with their tint, status and keep-out; seated parts are drawn as cards in a recessed bay with gold contacts, edge fingers and retention clips; CPU and GPU get a heatsink.
- [x] Boot screen: `BootScreen` renders `report.lines` in the order the BIOS produced them, on a CRT panel; selecting a socket highlights its lines.
- [x] Empty sockets and inert parts are visible as empty and inert: `SND1` is a translucent bay labelled `EMPTY`, and the CPU, memory and serial parts print `no driver · inert`.
- [x] `npm run boot` asserts the projection: 1 motherboard, 7 zones, 7 sockets, 6 seated parts, 1 empty bay, 8 bus traces, no fault LEDs on a clean POST.
- [x] The board reads at the size it is actually shown. The camera fits the board's extents rather than its bounding sphere (a wide flat board framed by a sphere sat at 50% of the panel), the fog sits behind the board instead of over it, and the fit is recomputed when the stage resizes unless the user has taken the camera.
- [x] Labels are sized to their socket, not to a fixed unit: a designator, the part model and its driver state fill the bay without crossing into the next one, zone headers sit on one line (a second line was covered by the cards standing in the band), and the DIMM slot — 62 units tall next to a card with gold fingers — prints one line above the fingers.
- [x] The stage hint matches the view. The machine view says `click a socket to read its part`; only the rack, card and die views advertise a double-click, because those are the only views where one opens something.
- [x] The machine view is a bench, not a board taped to the camera. The plate lies flat on a cut-down steel tray on brass standoffs, and the parts stand up out of their sockets: a tower cooler on the CPU, a DIMM upright in its slot, and the graphics, network, storage and audio bays as cards on edge. Face-on, every part was a card seven units thick on a plate seven units thick — squares on a square.
- [x] The bench belongs to someone. The CPU fan is a mismatched red one, the empty audio bay is a slot with a loose 3.5 mm lead dropped beside it, storage is two salvaged drives on a caddy, the ROM has a coin cell next to it, and a magenta strip behind the board washes the far edge. This is set dressing only: the sockets, seated parts, capabilities and bus stubs are still the rig's own data, and the empty bay is still empty.
- [x] The camera is three-quarter, framed by projecting the machine's own points — board corners, part tops, callout tops — and then re-aiming onto the centre of that silhouette. A bounding box framed the bench's empty air, and its centre sat the board low in the panel.
- [x] The fit cannot wedge the view. A zero-height stage during a layout switch made the aspect ratio `NaN`, every fit failed, and the camera stayed black. The resize now ignores degenerate sizes, non-finite projections are rejected, and a camera that finds itself at `NaN` is reset to the fitted position instead of being animated from it. This was found by checking this change: the rack view had been going black for the same reason.
- [x] Labels still carry the facts. Each bay callout sits above its part and is sized to the bay, so it reads at bench angles; each zone band names itself along its near edge, where the parts standing in the band cannot get between it and the camera, and the subtitle is left off because a third line of text in that gutter is what collided with the bay below.
- [x] The upper row's band headings are readable at the default angle. Painted on the board they sat inside the shadow the cooler and the graphics card throw across it — a 153-unit cooler standing in a band hides roughly 170 units of board behind it, which is the whole top margin — so `CPU`, `GFX` and `NET` are drawn as small dark plates that face the camera, the same mechanism the socket callouts use. The lower row keeps its painted headings, which nothing occludes.

### 1.8 The authoring loop — not started

- [ ] Recompile on edit, swap on success, keep `@Persist` state, re-run the workload, update the number. The runtime supports all of it; nothing in the UI drives it yet.

## How this gets checked

The phase's own gate, already in place and passing:

```
cd web && npm run boot
```

- exit 0: both rigs boot, each stock driver misses its target, each fixed driver meets it.
- exit 1: a rig failed to boot, a stock driver met its target, or a fixed driver missed it.

Hot-swap, its own gate:

```
cd web && npm run swap
```

- exit 0: a warm `@Persist` cache survives a module replacement with zero device fetches, and the same build without `@Persist` starts cold.
- exit 1: state was lost across the swap, or the control unexpectedly kept it.

Then, for 1.7:

- [x] `npm run build` passes.
- [x] `npm run boot` asserts the board's structure on every run, not just once.
- [x] The built app is served by the ASP.NET host and loads the machine view.
- [ ] A person has read the board and found the NIC without being told. That is the real acceptance test and it needs a human at a screen; it is not claimed here. What has been checked is narrower: the board was read at 1024 px and 1600 px against 2×-scale captures, the zones, sockets, seated parts and the `SND1 EMPTY` bay were legible, and clicking that bay puts `SOCKET · SND1 / empty bay / pcie · 1-wide` in the inspector.
- [x] The bench view was read the same way: at a 664 px-wide stage in a 1400×950 window, and in 1.7×–5× captures, the zones name themselves, every socket carries its designator, part and driver state, the `SND1` callout still says `EMPTY / no part seated`, and the cards stand up out of the board rather than lying on it. The rack view was opened once to confirm the new fit did not break it; the card and die views were not re-opened.

## Out of scope

The kernel, shell, IDE, apps, pages and story. Phase 1 ends at a hand-off line and a measured machine.

## Open questions

1. **Chassis topology** (`spec-reconciled.md` §8) is still unresolved. The story's bay is power-down, slot-in, reboot — a backplane with modules. This phase draws one board with subsystem zones, because that is what the existing scene maths supports; the backplane can replace the plate later without changing the rig data model. Confirm or overrule.
2. **Does the BIOS benchmark?** It does not — POST proves parts answer and drivers compile, and the *profiler* measures. That keeps "the desktop is at 24 FPS" a discovery rather than a boot message. Confirm.
3. **Calibration drift.** Three numbers land slightly off the story: 23.7 FPS against 24, 16.4% GPU against 15, and a 49.8% payload share where the story quotes 31%. The last is the same metric at a different batch size (8 versus the story's implicit smaller ring). Accept the model as it is, or tune the constants to hit the quoted figures exactly?
4. **`@Persist` semantics across a *failed* install.** Today a module that fails to compile is not installed, so its predecessor's state survives — which is the sensible behaviour, but it is an assumption, not a documented rule. Doc 7 §8.7 should decide it.
