# Restart brief — GHOSTRIG on C# and MonoGame

**Written 27 November 2026, when the browser prototype was set aside and the project restarted.**

The prototype got the machine's *behaviour* right and its *architecture* wrong. That is worth saying plainly, because the useful part of it is small, portable and already committed: six driver files that carry the game's actual design, a cycle model calibrated to the story's readouts, a board grammar that was read on screen and fixed twice, and a set of language and naming decisions. Everything else — the TypeScript runtime, the React shell, the three.js scene — is a reference implementation, not a foundation.

This brief exists so the first commit of the restart does not re-litigate what is already settled, and does not repeat the four traps that cost the prototype the most time. It is not a design document for the game; `spec-reconciled.md` and the story are. It is the run-up to `dotnet new sln`.

**What is in here:** the decision and what it rules out (§1), the rules every file answers to (§2), what to carry across with exact paths and numbers (§3), what to leave behind (§4), a project layout to start from (§5), the data model (§6), the data-oriented skeleton in concrete C# (§7), the CScript runtime's port notes (§8), how to verify any of this without a window (§9), the first milestone plan with acceptance tests (§10), the traps (§11), and the open questions with recommendations (§12).

---

## 0. How to read it

| You are about to… | Read |
| --- | --- |
| create the solution and the first project files | §2, §5, §10 (M0) |
| port the rig, devices, bus and BIOS | §3, §6, §7, §11 |
| port the CScript runtime | §8, §11 |
| reproduce the three measurements | §3.2, Appendix A |
| draw the board in MonoGame | §3.5, §10 (M5) |
| decide something that is still open | §12 |

Every path named below exists in this repository today. Every number was produced by `cd web && npm run boot` and `npm run swap` in the prototype, which is the only reason they are worth carrying: they were measured by a machine, not asserted in a document.

---

## 1. The decision, and what it rules out

The game is **C# using MonoGame**, with a **data-oriented architecture**, and **all content is data that is loaded**. That ruling settles more than the choice of engine, because three of the four shapes that were on the table are now dead.

| Shape | Status | Why |
| --- | --- | --- |
| TypeScript machine running in the browser (the prototype) | **Built, set aside** | The machine shared a runtime and a thread with the renderer, and a C# kernel cannot sit on a TypeScript simulator. |
| ASP.NET host owns the machine; browser is a client | **Rejected** | Adds a process boundary and a transport to a single-player game, and makes the OS's own clock a network concern. |
| C# machine compiled to WASM in a Web Worker | **Rejected** | Same problem as the prototype in a different language: the machine's performance becomes the browser's problem. |
| **C# engine, MonoGame host, machine in-process** | **This** | One process, one owner of the clock, no transport, no browser. |

Two consequences follow, and both simplify the work:

1. **There is no client/server split to design.** `src/GhostRig.Server`, the `/api/*` surface and the React app were the *previous product* (a Roslyn code explorer). They are not part of the game, and the game does not need an HTTP API. The roadmap's open question — "where does the C# machine run: ASP.NET host or WASM worker" (`spec-reconciled.md` §8) — is answered by this table: in the MonoGame process.
2. **"The web app is a client" stops being a design constraint.** It was written when the renderer was a browser. In MonoGame the renderer is in the same process, which raises the real question the prototype never had to answer: how the machine's step clock and the renderer's frame stay independent. §7.1 answers it as a recommendation.

**What this brief does not decide:** whether the machine's simulation runs on its own thread or is sliced inside the frame. My recommendation is a dedicated sim thread with a command in / snapshot out queue (§7.1), but it is a scheduling choice, not an architectural one, and either can pass the gates in §9.

---

## 2. The rules that shape every file

These are the user's rulings plus the constraints that follow from them. A file that breaks one of these is wrong even if it runs.

### 2.1 The engine is C#; the in-game languages are narrow

| Layer | Language | Why |
| --- | --- | --- |
| Rig, devices, bus, BIOS, kernel, syscalls, terminal, shell, module loader, profiler, libraries | **C#** | It is the engine. It has to hold the player's frame rate no matter how badly the in-game rig is performing. |
| In-game application logic | **CScript** | The player reads and fixes this. Metered, deterministic, synchronous. |
| In-game front end (UI, video) | **Cforms** (`.cform`) | Presentation kept out of the logic, so a layout change is not a logic rebuild. |
| Drivers | **CScript**, mostly declarations | A driver declares entry points and capabilities, and carries the few functions whose inefficiency the player is meant to find. |

The load-bearing part of this table is the last row. A driver is not an abstraction over the hardware that the engine could bypass — it is **the only path** from software to a device. If the engine ever calls a device directly "for convenience", the game has no mechanics, because there is nothing to fix.

### 2.2 Content is data

Rig layout, parts, capability pins, device costs, workloads, drivers, board geometry, apps, pages, story beats: all of it loads from files at startup or on demand. Nothing that a designer would want to change belongs in a `const` in a `.cs` file.

The test is mechanical: **could a new Act be added without recompiling the engine?** If not, that content is in the wrong place. (The engine's own constants — fixed-step size, array capacities, pool sizes — are not content and should be code.)

### 2.3 Data-oriented, and allocation-free in the tick

> "Every place a design pattern or pooling factory can be used to increase performance, it should be used. Without an architecture built in this structure, the game becomes unplayable."

The user's reason is not purity; it is that this game *displays* performance numbers. A profiler that reports a driver's simulated cost while the engine itself stutters is a lie the player can see. So:

- The simulation state is **structs in arrays**, iterated by systems in a fixed order.
- References between things are **handles** (index + generation), not object pointers.
- Anything created per command, per event or per frame comes from a **pool** that is allocated once.
- No `class` in the tick path; no `List<T>` growth; no LINQ; no `foreach` over an interface; no boxing; no string formatting; no `Dictionary` lookups in the hot loop.
- Object-oriented design is fine and encouraged **at the edges**: content loaders, validators, tooling, the editor, the debug UI.

A useful way to hold the line: the engine's tick is allowed to be boring and array-shaped; everything a human touches is allowed to be pleasant and object-shaped. The boundary between them is the load step.

### 2.4 Determinism

The same content plus the same command sequence must produce the same state, byte for byte. This is not a nicety: the step meter, the budget, the profiler readouts and any future replay or save all depend on it. Practical rules:

- One simulation thread. Input arrives as a queued command, applied at a defined point in the tick.
- Never iterate a `Dictionary` or a `HashSet` in the tick — iteration order is not contractual.
- No wall clock, no `Random` without a seeded instance owned by the sim, no `DateTime.Now`, no floating-point accumulation across ticks where an integer works.
- Content is loaded in a defined order and given stable ids at load, so ids do not depend on file system enumeration order.

### 2.5 The frame must not depend on the machine

The in-game desktop running at 24 FPS is a **number in the simulation**, derived from cycles. The game must still present at 60. The temptation in MonoGame is to throttle or stutter the renderer to "show" the slow machine; that is exactly backwards, and it is the one thing that would make the game unplayable in the way the user described.

Corollary: a driver invocation that costs 2,000,000 interpreted steps must not be allowed to block a present. Budget the invocation, slice it, or run it off the render thread (§8.7).

### 2.6 The flaw travels with the part

Every purchase is also a new bug. The stock driver is the one that shipped with the part; the player's fix is a diff against something real. This is why the drivers are content and not tutorial text, and why every part in the rig data carries the driver that came in its box.

---

## 3. What to carry across

### 3.1 The six driver files — the game's actual design

```
content/act1/stock/gpu/LegacyGpuDriver.drv          16 lines
content/act1/stock/net/NetCardDriver.drv            16 lines
content/act1/stock/storage/StorageController.drv    20 lines
content/act1/fixed/gpu/LegacyGpuDriver.drv          26 lines
content/act1/fixed/net/NetCardDriver.drv            26 lines
content/act1/fixed/storage/StorageController.drv    71 lines
```

These are language-independent in substance: they are the beats. Copy them as they are; do not "improve" them while porting the runtime, or the acceptance numbers stop meaning anything.

| Beat | Stock | Fixed |
| --- | --- | --- |
| Desktop | `Hardware.DrawSingle(frame[i])` — one command and one interrupt per triangle | `Hardware.Draw(frame, drawn, count)` in `Hardware.MaxDrawBatch` chunks |
| Port scan | `Hardware.SendPacket(queue[i])` — one command and one interrupt per packet | `Hardware.SendPacketBatch(queue, sent, count)` in `Hardware.MaxBatch` chunks |
| Dictionary | 512 `Hardware.ReadByte` in `TransferMode.CPU` per sector, plus `Hardware.FlushCache()` after **every** byte | one `Hardware.ReadSector(..., TransferMode.DMA)` per miss, no per-read flush, and a 32-line LRU |

The storage fix is the one to read carefully, because it is the only driver with state:

```csharp
const int SectorBytes = 512;
const int CacheLines = 32;

@Persist var cacheTag  = new int[CacheLines];   // lba + 1, so zeroed memory cannot hit sector 0
@Persist var cacheStamp = new int[CacheLines];
@Persist var cacheData = new byte[CacheLines * SectorBytes];
@Persist var tick = 0;
```

`@Persist` is what makes the fix worth making mid-run: the cache the stock driver kept throwing away survives the hot-swap. That is the whole point of beat 4 and it must be ported as behaviour, not as a flag.

### 3.2 The numbers, and the constants that produce them

| Beat | Workload | Stock | Fixed |
| --- | --- | --- | --- |
| Desktop | 3,000-triangle frame | 23.7 FPS, GPU 16.4%, 3,000 commands | 60.0 FPS (vblank cap), GPU 92.5%, 47 commands |
| Port scan | 65,536 probes, 500 ms deadline | 771 ms, payload share 6.2%, 65,536 commands | 97 ms, payload share 49.8%, 8,192 commands |
| Dictionary | 4 GiB volume, 2,000,000 probes (sampled at 256) | 4.6 h, cache efficiency 0%, 262,144 byte reads | 5.0 min, cache efficiency 48.4%, 264 sector fetches |

Hot-swap: 11 warmed sectors survive a module replacement with **0 device fetches**; the same build with `@Persist` stripped loses all 11.

The constants are **calibrated to the story's readouts**, not measured from silicon. That is a recorded decision, and it should stay recorded: put them in content (§6.3), and let one golden test pin the three numbers. Do not tune them to make a new number prettier without saying so.

| Constant | Value | Role |
| --- | --- | --- |
| `clockHz` | 130,000,000 | Kestrel K7 core clock; converts cycles to display time |
| Bus arbitration | 450 cycles | paid once per command |
| Command word | 64 cycles | paid once per command |
| Interrupt | 1,000 cycles | paid per completed command; the cost of chatty drivers |
| Triangle raster | 300 cycles | GPU work per triangle |
| Packet payload | 32 cycles | NIC work per packet |
| CPU byte transfer | 8 cycles | storage, `TransferMode.CPU` |
| DMA byte transfer | 1 cycle | storage, `TransferMode.DMA` |
| Sector | 512 bytes | storage granularity |
| Vblank cap | 60 FPS | the panel cannot show more; a faster card idles |
| `ipcMilli` | 1,000 | `cycles = steps × 1000 / ipcMilli`, so one step is one cycle |

### 3.3 The simulation semantics the numbers depend on

Port these as rules, not as formulas transcribed from another language. Each one is load-bearing for a beat:

- **R1 — a command costs arbitration plus a command word, and completes with an interrupt.** `514 + 1,000` cycles per command, every device. This single rule is why every stock driver is slow.
- **R2 — a batch larger than the part supports is split by the part.** A card with `MaxDrawBatch` 64 turns a request for 3,000 into 47 commands. Over-asking costs what the card can do, so the fix is the driver's chunk size, not a magic number.
- **R3 — the GPU frame is serial.** `bus + raster + interrupts × 1,000`; utilisation is `raster / total`. This is why the stock desktop is pinned at 16% GPU: the card is idle waiting for commands.
- **R4 — a flush is a command.** 514 cycles, and the stock storage driver issues one per byte read. The cost is in winning the bus, not in the cache.
- **R5 — the scan is bus-bound, not payload-bound.** Elapsed is commands and interrupts; efficiency is `payloadCycles / busCycles`. It is a measure of how much of the bus window carried data, not a hit rate.
- **R6 — sector contents are deterministic.** `byteAt(offset)` in `web/src/hw/devices.ts`; port the arithmetic exactly (unsigned 32-bit multiply, high byte) or the bytes the storage driver reads change and every cache result with them.
- **R7 — the dictionary is sampled, then extrapolated.** 256 probes over the volume, scaled to 2,000,000. Running the full crack through an interpreter is not a test anyone will wait for.
- **R8 — the index is 8 sectors and the cache is 32 lines.** The fixed driver's LRU works because the working set fits. Change either number and the 48.4% evaporates; the relationship is the lesson, so it belongs in content and in a comment.
- **R9 — cache efficiency is `1 − bytesMoved / requestedBytes`.** Bytes moved counts what the device transferred; the stock driver moves a byte per read and flushes, so it never accumulates a working set.
- **R10 — budgets are per entry point.** 500,000 steps by default, 2,000,000 with `@Budget`, `CSC0400` on overrun. Nested calls share the caller's budget.
- **R11 — installing a module that fails to compile changes nothing.** The predecessor keeps running and its `@Persist` state survives. (Sensible, but not a documented rule; see §12.)
- **R12 — a module's name must match its filename.** `CSC0200`; a `.drv` without `@Driver` is `CSC0201`. The BIOS refuses to boot on an error, and an empty socket is reported as empty, not as a failure.

### 3.4 The machine's data

The rig is data (`web/src/hw/rig.ts`). Copy the facts, keep the shape.

| Socket | Subsystem | Bus | Width | Part | Capabilities | Driver |
| --- | --- | --- | --- | --- | --- | --- |
| `CPU1` | compute | host | 64 | Kestrel K7 | 1 core, 130 MHz, 64-bit | — |
| `MEM1` | compute | ddr | 64 | DDR-1 4 GiB | 4096 MiB | — |
| `GFX1` | graphics | pcie | 16 | Kestrel OM-1 Rasteriser | `MaxDrawBatch` 64, `BufferFrames` 2 | `LegacyGpuDriver` |
| `NET1` | network | pcie | 4 | OM-1 Port Sniffer | `MaxBatch` 8, `RingSize` 64, `CoalesceCap` 8 | `NetCardDriver` |
| `STO1` | storage | sata | 4 | Cryo-class Array | `SectorBytes` 512, `QueueDepth` 32, `DmaWidth` 512 | `StorageController` |
| `SND1` | audio | pcie | 1 | *(empty)* | — | — |
| `IO1` | io | isa | 8 | Kestrel Serial | 2 ports | — |

Three facts about this table that are easy to lose in a rewrite:

- **The empty socket is data.** `SND1` is fitted with nothing, the POST says `empty socket`, and the board draws an empty bay. A missing part is a fact the player can act on later, not a hole in the schema.
- **A part with no driver is inert, not broken.** `CPU1`, `MEM1` and `IO1` have no option ROM; POST says `no driver · inert`.
- **Capabilities are the contract.** Only these are visible to a driver as pins: `MaxDrawBatch`, `BufferFrames`, `MaxBatch`, `RingSize`, `SectorBytes`, `ClockHz`, `TransferWidth`. Anything a driver needs and cannot see is a capability the part forgot to advertise — which is a content bug, not a runtime one.

The rig itself: `Kestrel K7`, 130 MHz, 4 GiB, 4 GiB volume, name set by the player at first start (`MY RIG` is the label until then).

### 3.5 The board's geometry — art reference, not final

The prototype drew the board as a **salvage bench**: a plate lying flat on a steel tray on brass standoffs, parts standing up out of their sockets (tower cooler, upright DIMM, cards on edge, two salvaged drives on a caddy), a coin cell by the ROM, a dangling 3.5 mm lead in the empty audio bay, magenta wash behind the far edge. That read well at 1024 px and 1400 px and is worth keeping as the visual target.

The layout that was read on screen, in board coordinates (1240 × 900, bus spine at y = 852):

| Zone | Label | x | y | w | h | Socket | Socket box |
| --- | --- | --- | --- | --- | --- | --- | --- |
| compute | CPU | 26 | 104 | 360 | 356 | `CPU1` | 52,164 196×186 |
| | | | | | | `MEM1` | 52,368 310×62 |
| graphics | GFX | 402 | 104 | 470 | 356 | `GFX1` | 428,170 418×206 |
| network | NET | 888 | 104 | 326 | 356 | `NET1` | 912,170 278×168 |
| storage | STO | 26 | 476 | 360 | 300 | `STO1` | 52,540 310×176 |
| audio | SND | 402 | 476 | 240 | 300 | `SND1` | 428,540 192×108 |
| io | IO | 658 | 476 | 246 | 300 | `IO1` | 682,540 198×150 |
| logic | LOGIC | 920 | 476 | 294 | 300 | — | — |

Two lessons from getting this on screen, both cheap to inherit:

- **A heading painted on the board sits in the shadow of the part standing in its band.** The upper row's `CPU`, `GFX` and `NET` headings became camera-facing plates; a 153-unit cooler hides ~170 units of board, which was the whole top margin.
- **Frame the machine by projecting its own points** (board corners, part tops, callout tops), not its bounding sphere or box. A wide flat board framed by a sphere sat at 50% of the panel, and a box framed the bench's empty air.

Keep the grammar and the data behind it: rig → plate, subsystem → zone, socket → bay, part → card, capability → pin, command → trace. The renderer can be rewritten; the mapping should not be.

### 3.6 The documents that still stand

| File | What to take from it |
| --- | --- |
| `docs/spec-reconciled.md` | Naming, file formats, the language boundary (§3.7), the v1 slice (§4). Authoritative except where the restart changes it. |
| `docs/roadmap.md` | Phase order (hardware → OS → libraries → apps → pages → story) and the checked/not-checked discipline. |
| `docs/roadmaps/phase1-hardware.md` | What was actually verified in the machine, and the honest gap list. |
| `docs/roadmaps/phase2-os.md` | The OS plan: kernel, mounts, shell, IDE. Written before the restart; the *content* survives, the *paths* do not. |
| `docs/roadmaps/act1-drivers.md` | Why the six drivers exist and what was never checked about them (Doc 7 §11 conformance). |
| `content/act1/**` | The three fixes, as files. |

---

## 4. What to leave behind, and why

| Prototype asset | Verdict | Reason |
| --- | --- | --- |
| `web/src/hw/*.ts` (1,100 lines) | **Reference only** | Correct behaviour, wrong shape: classes with fields, `Map`s, per-call allocation. Read it for the semantics (§3.3) and rewrite it in arrays. |
| `web/src/cscript/*.ts` (2,000 lines) | **Reference only** | Same. But the diagnostics, the budget rules and `@Persist` semantics are worth matching exactly. |
| `web/src/components/Scene3D.tsx`, `scene.ts` | **Art reference** | The bench, the zone/socket grammar and the camera-fit lessons carry; three.js does not. |
| `web/src/App.tsx`, React shell, `CodePane` (Monaco) | **Dropped** | The IDE is a MonoGame surface or a separate tool; it is not a web page. |
| `src/GhostRig.Analysis` (Roslyn, 2,140 lines) | **Dropped from the game** | It is a code explorer, not the game. It stays in the repo as the earlier product and as evidence about Roslyn; it is not the CScript front end. |
| `src/GhostRig.Server`, `/api/*` | **Dropped** | No client/server boundary in the game (§1). |
| `web/tools/boot.mjs`, `swap.mjs` | **Port the idea, not the code** | Headless gates with exit codes are the right pattern; they become `GhostRig.Headless`. |
| `.scratch/`, `artifacts/` | **Disposable** | Untracked; do not carry them into the new branch. |

**Do not port line-by-line.** The prototype's structure is the thing being replaced. The port is a re-expression of the same behaviour against §3.3, and the golden numbers are the proof that the re-expression is faithful — not a diff of the source.

A practical note on the repository: the old `web/` and `src/` can stay where they are while the new solution is built beside them. Deleting them is a separate decision, best made when the parity gate in §13 passes, not before. Keeping them costs nothing and gives the restart a working reference to compare against.

---

## 5. The solution to start from

The single most valuable decision in the restart is this split, because it is what makes the game testable without a window — which is the prototype's biggest practical inheritance, since this workspace has no display.

```
GhostRig.sln
├─ src/
│  ├─ GhostRig.Core/          ← the machine. No MonoGame reference. No I/O in the tick.
│  │   ├─ Sim/                fixed-step loop, clock, command queue, event loop
│  │   ├─ Rig/                sockets, parts, capabilities (structs + handles)
│  │   ├─ Devices/            GpuDevice, NetDevice, StorageDevice as arrays + systems
│  │   ├─ Bios/               POST, option ROM loading, hand-off
│  │   ├─ Script/             CScript lexer, parser, bytecode, VM, module host
│  │   ├─ Os/                 kernel, mounts, syscalls (phase 2)
│  │   └─ Telemetry/          counters the profiler reads
│  ├─ GhostRig.Content/       ← loading and validation. Object-oriented, allowed to allocate.
│  │   ├─ RigDefinition.cs    rig.json → RigDefinition
│  │   ├─ DeviceCosts.cs      costs.json → cost table
│  │   ├─ WorkloadDefinition.cs
│  │   └─ ContentValidator.cs every id, path and capability a rig names must resolve
│  ├─ GhostRig.Game/          ← MonoGame. Render, input, audio, frame pacing. No game rules.
│  │   ├─ Program.cs
│  │   ├─ GhostRigGame.cs     Update/Draw; owns the sim thread or the slice budget
│  │   ├─ Render/             board, parts, POST screen, terminal, profiler panel
│  │   └─ Content/            MonoGame Content Pipeline assets (textures, fonts, shaders)
│  ├─ GhostRig.Headless/      ← the gates. Core only. `dotnet run` in CI, exit code meaningful.
│  │   ├─ boot, swap, profile, determinism, alloc
│  └─ GhostRig.Tools/         ← content authoring aids (validate, inspect, disassemble)
├─ tests/
│  └─ GhostRig.Core.Tests/    unit tests for parser, VM, costs, POST
└─ content/
   ├─ act1/{stock,fixed}/…    ← the six drivers, unchanged
   ├─ rig/kestrel-k7.json
   ├─ devices/costs.json
   ├─ workloads/act1.json
   └─ boards/bench.json
```

**The dependency rules, which are the whole point:**

| Rule | Why |
| --- | --- |
| `GhostRig.Core` does not reference MonoGame. | The machine must be testable with `dotnet run`, in CI, on a box with no GPU and no display. This is the one rule that would have saved the prototype its worst constraint. |
| `GhostRig.Game` does not contain simulation rules. | If the renderer can decide a number, the number is not the machine's. |
| `GhostRig.Headless` references `Core` and `Content` only. | If a gate needs `Game`, the rule above was broken. |
| `Content` may allocate and may use reflection-based JSON during load. | Load happens once; the tick never runs through it. |
| `Core` never reads a file. | `Content` produces the definition; `Core` receives it and freezes it. That keeps replay, tests and tools honest. |

**Tooling reality, checked in this workspace:** .NET SDK 9.0.321 is installed at `~/.dotnet` (not on `PATH`; `export PATH="$HOME/.dotnet:$PATH"` first) and `global.json` pins 9.0.100 with `rollForward: latestFeature`. `MonoGame.Framework.DesktopGL` 3.8.6.1 restores from NuGet. `DISPLAY` is unset, so a MonoGame window cannot open here; that is a limitation to plan around, not a reason to skip the split. If the MonoGame project templates are not installed, the project file is a `net9.0` target plus one `PackageReference` — do not lose a day to tooling.

---

## 6. The data model

### 6.1 Content on disk

```
content/
├─ act1/stock/gpu/LegacyGpuDriver.drv        the driver as shipped with the part
├─ act1/fixed/gpu/LegacyGpuDriver.drv        the player's fix (reference copy, not loaded)
├─ rig/kestrel-k7.json                       board, clock, memory, sockets, parts, capabilities
├─ devices/costs.json                        the cycle model's constants
├─ workloads/act1.json                       the three beats as data
└─ boards/bench.json                         zone and socket geometry, tints, labels
```

Layout mirrors the machine's own paths where it can: a rig names a driver by `/sys/drivers/gpu/LegacyGpuDriver.drv`, and the loader resolves that to `content/act1/<build>/gpu/LegacyGpuDriver.drv`. Keeping the in-game path as the identity is what lets the IDE, the BIOS and the file system agree later without a translation table.

### 6.2 `rig/kestrel-k7.json`

```json
{
  "id": "kestrel-k7",
  "name": "MY RIG",
  "board": "Kestrel K7",
  "clockHz": 130000000,
  "memoryBytes": 4294967296,
  "volumeBytes": 4294967296,
  "sockets": [
    { "designator": "CPU1", "subsystem": "compute", "bus": "host", "width": 64,
      "part": { "model": "Kestrel K7", "vendor": "Kestrel Instruments",
                "driver": null,
                "capabilities": [ { "name": "Cores", "value": 1 },
                                  { "name": "Clock", "value": "130 MHz" },
                                  { "name": "Width", "value": 64, "unit": "bit" } ] } },
    { "designator": "SND1", "subsystem": "audio", "bus": "pcie", "width": 1, "part": null }
  ]
}
```

Two schema decisions worth making now, because they are expensive later:

- **`part: null` is legal.** The empty bay is content, not an error (§3.4).
- **Capabilities are `name`/`value`/`unit`**, where `value` is a number or a string. Drivers only ever see the numeric ones as pins; strings are for the panel and the inspector. Validate at load that every capability a driver reads exists on the part that ships it.

### 6.3 `devices/costs.json`

```json
{
  "arbitrationCycles": 450,
  "commandCycles": 64,
  "interruptCycles": 1000,
  "rasterCyclesPerTriangle": 300,
  "payloadCyclesPerPacket": 32,
  "cpuByteCycles": 8,
  "dmaByteCycles": 1,
  "sectorBytes": 512,
  "vblankFpsCap": 60,
  "ipcMilli": 1000,
  "dictionary": { "indexSectors": 8, "cacheLines": 32, "measuredProbes": 256, "fullProbes": 2000000 }
}
```

These are the story's calibration, not physics (§3.2). Putting them in content means the golden test can load them, and a future Act II part can ship a different bus without a recompile. It also means a change is a diff someone can review — which is how calibration stays honest.

### 6.4 `workloads/act1.json`

```json
{
  "beats": [
    { "id": "desktop",    "entry": "Present",    "triangles": 3000, "target": "fps>=55" },
    { "id": "scanner",    "entry": "SendQueue",  "probes": 65536,  "deadlineMs": 500 },
    { "id": "dictionary", "entry": "ReadSector", "volumeBytes": 4294967296,
      "measuredProbes": 256, "fullProbes": 2000000, "budgetSeconds": 600 }
  ]
}
```

A workload is a description of work handed to whichever driver is installed. It must never name the driver: the point of the pair is that stock and fixed receive the *same* workload and produce different numbers.

### 6.5 Drivers stay text

`.drv` files are loaded as source, compiled by the in-game compiler, and installed. They are not generated into C# and they are not parsed by Roslyn. Two consequences:

- The BIOS must be able to report `CSC####` with file and line for a file the player just edited (§3.3, R12).
- The engine may never special-case a driver by name. If `NetCardDriver` is slower than `OptiLinkDriver`, that has to be because of what the files say.

### 6.6 Loading rules

1. **Resolve, then validate, then freeze.** One pass resolves every id, path, capability and workload reference; a broken reference names the file and the key. A rig that fails validation does not start the game.
2. **Intern strings at load.** The tick compares `SymbolId` (an `int`) or a fixed-size hash, never a `string`.
3. **Turn names into indices.** `Subsystem`, `SocketId`, `PartId`, `DriverId`, `EntryPointId` are dense `int`s after load. The renderer and the debug UI may map back to names; the systems never do.
4. **Copy into arrays.** The loader produces `RigDefinition` (classes, friendly); the core copies it into `RigState` (arrays of structs) and drops the definition. Nothing in the tick holds a reference to a loaded object.
5. **No content reload in the tick.** Reloading a driver is a module install (a queue command), not a file read.

### 6.7 Do not put gameplay data through the Content Pipeline

The MonoGame Content Pipeline is for textures, fonts, shaders and audio: `.xnb` files built by the asset tool. Simulation data — rigs, costs, workloads, board geometry — belongs in plain JSON loaded by `GhostRig.Content` with `System.Text.Json` (source-generated, so no reflection at runtime). Mixing them means a designer cannot change a cost without a MonoGame build step, and the headless gates need the build tool to exist.

---

## 7. The data-oriented skeleton, in concrete C#

### 7.1 The clocks, and how they relate

There are three, and conflating them is the classic failure in a game about performance.

| Clock | Unit | Owner | Used for |
| --- | --- | --- | --- |
| Frame | wall time, fixed step (1/60 s) | MonoGame | presentation, input polling, camera |
| Sim step | machine cycles | `GhostRig.Core` | device costs, syscalls, driver invocation |
| Diegetic | simulated cycles → displayed ms | content/story | the trace countdown, "four-hour estimate" |

The relationship to implement:

```
frame accumulator  →  N sim steps of `cyclesPerStep`  →  device cycles accumulate
device cycles      →  / clockHz * 1000 = simulated ms  →  the FPS/efficiency readouts
```

`cyclesPerStep` is a tuning value (start at something like one command's cost, 514 cycles) and belongs in the cost table's neighbourhood, not in the renderer. The in-game FPS is `min(60, clockHz / frameCycles)` — a **derived number**, never a render throttle (§2.5).

For scheduling, two acceptable shapes:

- **Sim thread (recommended).** `Core` runs its loop on a dedicated thread; the game posts input commands into a lock-free ring and reads a published snapshot at frame start. Driver invocations of any length cannot stall a present. This is the shape that survives phase 2's kernel and phase 4's profiler without rework.
- **Sliced in-frame.** The frame gives the sim a cycle budget and the sim returns when it is exhausted; a long invocation resumes next frame. Simpler, but every system has to be re-entrant at a step boundary, which is a constraint on the VM you will regret.

Either way: **the sim never reads wall time**, and the renderer never writes sim state.

### 7.2 The command queue — the actual hot path

Every device interaction in the game is one of these. Make it a struct in a ring, preallocated, and the whole per-command path becomes allocation-free by construction.

```csharp
enum CommandKind : byte { DrawSingle, Draw, SendPacket, SendPacketBatch,
                          ReadByte, ReadSector, FlushCache }

readonly struct Command
{
    public readonly CommandKind Kind;
    public readonly int Count;     // triangles / packets / bytes
    public readonly int Arg0;      // lba, offset
    public readonly int Arg1;      // buffer handle, slot
    public readonly uint Client;   // which module issued it, for telemetry
}

sealed class CommandRing
{
    readonly Command[] _items;     // allocated once, power-of-two length
    int _head, _tail;

    public bool TryEnqueue(in Command command) { /* … */ }
    public bool TryDequeue(out Command command) { /* … */ }
    public int Count => (_tail - _head) & (_items.Length - 1);

    // Drain in one pass. A switch, not a virtual call.
    public void Drain(DeviceArrays devices, Telemetry telemetry)
    {
        while (TryDequeue(out var command))
        {
            switch (command.Kind)
            {
                case CommandKind.Draw: devices.Gpu.Draw(command.Count); break;
                case CommandKind.ReadSector: devices.Storage.ReadSector(command.Arg0, command.Arg1); break;
                // …
            }
            telemetry.Record(in command);
        }
    }
}
```

Why this shape rather than `IDeviceCommand.Execute()`: a virtual call per command is an interface dispatch the JIT may not devirtualise, it prevents inlining the cost arithmetic, and it makes the command's cost invisible to a profiler. The switch is one branch on data that is already in cache.

### 7.3 Devices as arrays

```csharp
struct GpuDevice
{
    public int MaxDrawBatch, BufferFrames;
    public int Commands, Interrupts, Triangles, BusCycles, RasterCycles;

    public void Draw(int triangles) { /* split by MaxDrawBatch, add costs in place */ }
    public readonly int FrameCycles => BusCycles + RasterCycles + Interrupts * 1_000;
    public readonly float Utilisation => FrameCycles == 0 ? 0 : (float)RasterCycles / FrameCycles;
}
```

Telemetry is fields on the device, not a separate event log: the profiler reads counters, and the fix is measured by the difference between two resets. When Acts II–IV add parts, `GpuDevice[]` with a `DeviceSlot` index becomes the shape; keep the accessors taking a slot from day one if the story is close, because retrofitting an index through every call site is the tax for getting it "simple" now.

### 7.4 Handles, pools, free lists

- **Handles:** `readonly record struct Handle(int Index, int Generation)`. A stale handle answers a lookup failure instead of touching another object's memory. Used for modules, buffers, open files, events.
- **Pools:** fixed-capacity arrays with a free list; `Rent`/`Return`, never `new` in the tick. Command rings, event records, render list entries.
- **Buffers:** driver arrays (`Triangle[]`, `Packet[]`, `byte[]`) are the biggest allocation risk. They come from a pool keyed by size class, and a driver that asks for more than the pool can give fails with a diagnostic rather than a reallocation.
- **Capacities are code, not content**: they are engine limits, and a content file that asks for more should be rejected at load.

### 7.5 Strings

- Intern at load: `StringTable.Get(string) -> SymbolId`.
- The renderer formats into a preallocated `char[]` / `Span<char>` and draws glyphs from an atlas. `string.Format`, interpolation and `ToString()` in `Draw` allocate every frame and are the most common cause of a 60 → 45 FPS drop in a MonoGame project.
- Error messages, diagnostics and the profiler's text are built only when they change (a value crossing a threshold, a new POST line), not per frame.

### 7.6 What may stay object-oriented

Content loading, validation, authoring tools, the editor, the debug overlay, unit test fixtures. The rule is one-directional: **objects may describe the machine; the machine is not made of objects.** If a `class` ends up inside `GhostRig.Core/Sim`, `Devices` or `Script`, it needs a reason that survives review.

### 7.7 Measure the rules, don't trust them

Two cheap gates, both runnable headless (§9):

- **Allocation gate:** `GC.GetAllocatedBytesForCurrentThread()` before and after a fixed number of sim ticks in Release; the delta must be zero (after a warm-up tick). This catches the accidental `string` or `List` far earlier than a frame-time graph.
- **Frame budget:** `BenchmarkDotNet` on one tick with a full command ring, so the cost of the machine is a number in the README and not an opinion.

---

## 8. The CScript runtime in C#

### 8.1 Keep the language; own the front end

CScript is not C# with attributes. It has `module Name;`, `@Driver`, `@Budget`, `@Persist`, `CSC####` diagnostics, 64-bit wrapping `int`, a step meter and instruction-boundary hot-swap. Roslyn gives none of that and allocates at every turn. **Recommendation: keep the hand-written front end** (a port of `web/src/cscript`'s lexer, parser and diagnostic table), because it is the only thing that can produce the contract the game shows the player.

If the CScript specification's own implementation (Doc 7 §13, `src/Ghostrig.CScript`) ever appears, it wins over a port. Until then, the prototype is the reference for behaviour and the spec is the reference for names.

### 8.2 Bytecode, not a tree-walker

Doc 7 fixes per-instruction step counts (§8.4), instruction-boundary hot-swap (§8.7) and a published cost table. Those are observable behaviours — a player reading `Compiler.Disassemble` sees instruction costs — so a tree-walker that counts nodes is reproducing the *appearance* of the contract, not the contract.

A compact bytecode also makes the hot path trivially allocation-free:

```csharp
readonly struct Instruction
{
    public readonly OpCode Op;      // byte
    public readonly byte A, B;      // slots / arity
    public readonly int C;          // constant pool or jump target
}
```

Stack and frame storage are preallocated arrays sized from the module's own metadata at install time. Values are a tagged struct with an 8-byte payload — never `object` — so an `int` loop allocates nothing and a `byte[]` is a handle into the buffer pool.

### 8.3 Values, without boxing

```csharp
enum ValueTag : byte { Null, Int, Bool, Byte, String, Array, HostObject, HostCommand }

readonly struct Value
{
    public readonly ValueTag Tag;
    public readonly long Payload;   // int / bool / byte / SymbolId / handle
}
```

The prototype's `Value` union is correct in spirit and allocates in practice; this shape is the port's main mechanical win, and it is what makes the allocation gate passable.

### 8.4 Steps and budgets

- One step per instruction (that is what the bytecode buys).
- Default budget 500,000; `@Budget(2,000,000)` raises it; nested calls share the caller's budget; overrun raises `CSC0400` with the module, entry point and count.
- Check the budget every N instructions (a mask on a power-of-two counter), not every instruction — a branch per step costs more than the accounting is worth, and the contract only requires the count at the boundary.
- `cycles = steps × 1000 / ipcMilli` with `ipcMilli` 1,000 → one step, one cycle. Keep the formula even though it is the identity today: it is the documented seam for an interpreter with a different cost ratio.

### 8.5 `@Persist` and hot-swap

- A module's persisted globals are a fixed, typed region — arrays included — snapshotted on install of a replacement and re-applied to the new image.
- Install order matters and must match the prototype: compile → if **any** error, install nothing (R11) → otherwise snapshot the predecessor's `@Persist` region → build the new frame storage → apply the snapshot by field name → swap the module pointer at the next instruction boundary.
- The gate is behavioural: warm 11 sectors through the fixed storage driver, replace the module, re-read the same 11 and observe **0 device fetches**. Then strip `@Persist` from the same build and observe all 11 miss. The control is what makes the first result mean something.

### 8.6 The host boundary

`Hardware` and `TransferMode` are host objects resolved by name at compile time into a small enum of commands (or into the `CommandKind` ring directly). The properties that matter:

- A driver cannot read a clock, sleep, open a file or await. That is not a policy; it is the absence of any such member, and it is why every flaw in the game is structural by construction.
- An unknown member is a **compile** error, not a silent null. The prototype already fails on unresolvable members; keep that.
- Every command is measured on the device that receives it, and the device decides what the command costs. The driver never sees a cost.

### 8.7 Do not run 2,000,000 steps in a frame

The browser prototype got away with blocking a tab for a dictionary run; the game cannot block a present. Three options, in order of preference:

1. **Sim on its own thread** (§7.1). The work happens off the render path and the frame is untouched.
2. **Invocation as a job with a slice budget**: the VM runs until its budget or its slice expires, yields at an instruction boundary, and resumes next tick. Correct, but every system that can call a driver must tolerate "not finished yet".
3. **Reduce the sample**: keep the dictionary sampled at 256 probes (R7). This is already what the harness does, and it is not a cheat — the extrapolation is the story's own arithmetic.

The kernel (phase 2) needs option 1 or 2 anyway, because a `cat` is a chain of syscalls, each an entry point. Choose before the VM is written; it shapes the VM's API.

---

## 9. Verification without a window

`DISPLAY` is unset in this workspace. A MonoGame window cannot open. That is not a reason to defer verification until a desktop appears — it is the reason for the project split in §5, and it is also how the prototype was verified for its whole life.

### 9.1 Headless first

`GhostRig.Headless` boots the machine, runs the workloads, compares against committed expectations, and exits non-zero on a difference. No graphics device, no window, no MonoGame reference. It is also the fastest way to know a port is faithful, before a single triangle is drawn.

### 9.2 The gates

| Command | Passes when |
| --- | --- |
| `dotnet run --project src/GhostRig.Headless -- boot` | POST enumerates 7 sockets / 6 parts / 1 empty; all six drivers compile and install; the log matches `tests/golden/post-act1.txt` line for line; exit 0 |
| `… -- profile --build stock` | the three measurements equal §3.2 within the stated tolerance; **each misses its target**; exit 0 |
| `… -- profile --build fixed` | the three measurements equal §3.2; **each meets its target**; exit 0 |
| `… -- swap` | 11 warm sectors carry across an install with 0 fetches, and the `@Persist`-stripped control loses all 11; exit 0 |
| `… -- determinism` | two runs produce the same state hash after N ticks; exit 0 |
| `… -- alloc` | the allocation delta over a fixed tick run is zero; exit 0 |
| `dotnet test` | parser, VM, cost model and POST unit tests pass |

Exit codes, not parsed stdout, are the contract — the same discipline the prototype's `npm run boot` and `npm run swap` had. Print the numbers anyway: a gate that hides its readout gets ignored.

### 9.3 Golden files, and why the whole log

Commit `post-act1.txt` (the POST log) and `measurements.json` (the six rows) as expectations, not as documentation. A port that produces the right three numbers but a different POST order has broken the boot path silently; a line-by-line comparison catches it for free.

Tolerance: the numbers are deterministic, so the gate can demand exact equality on integer counters and a tight epsilon on derived floats (FPS, percentages, formatted durations). If a value needs a looser tolerance, the port has introduced float accumulation the prototype did not have.

### 9.4 What needs a human, and what does not

- **Not human:** everything above.
- **Human:** does the board read? Can a person find the NIC without being told? Is the POST log legible at the window's default size? The prototype never got its human acceptance test — record that honestly rather than inferring it from a screenshot being legible to me.

MonoGame without a display: if a window ever has to run in CI, `xvfb-run` is the standard answer, but do not make the gates depend on it. The split exists so they don't.

---

## 10. The first milestones

Each has one acceptance test. Do not start the next until it passes; the order is chosen so that a wrong assumption is caught before it is replicated.

### M0 — The skeleton that proves the split

- [ ] `GhostRig.sln` with `Core`, `Content`, `Game`, `Headless`, `Tools`, `tests`.
- [ ] `Core` has no MonoGame reference; a test asserts it (read the `.csproj`, not the intent).
- [ ] One `dotnet run --project src/GhostRig.Headless` prints `ghostrig: ok` and exits 0.
- [ ] `Directory.Build.props` keeps warnings as errors and nullable on for `Core`.

**Acceptance:** `dotnet build GhostRig.sln` is clean, and `Headless` builds and runs with no graphics package restored.

### M1 — Devices and costs, from data

- [ ] `costs.json` loaded into a frozen cost table; no cycle constant appears in `Core`.
- [ ] `GpuDevice`, `NetDevice`, `StorageDevice` as structs in arrays with the §3.3 rules.
- [ ] The three workloads run against **hard-coded command patterns** (a stub "stock" that issues single commands and a stub "fixed" that batches) — no interpreter yet.
- [ ] `measurements.json` golden file holds §3.2.

**Acceptance:** `-- profile --build stock|fixed` reproduces all six rows from data. This is the proof that the *model* survived the restart, before the language is ported.

### M2 — CScript front end

- [ ] Lexer, parser, diagnostic table (`CSC0001`, `CSC0200`–`CSC0202`, `CSC0301`, `CSC0400`), 64-bit wrapping arithmetic, `byte` masking.
- [ ] Module name vs filename enforced; `.drv` without `@Driver` rejected; `@Budget` on a field rejected.
- [ ] All six committed drivers parse with zero errors.
- [ ] Golden: the exact diagnostics for one deliberately broken file.

**Acceptance:** `dotnet test` covers the six files and the broken one; `Headless -- compile` exits 0 for the six and non-zero, with the expected `CSC####`, for the broken one.

### M3 — VM, host boundary, BIOS

- [ ] Bytecode compiler and VM; step counting; budget enforcement; `CSC0400` at the boundary.
- [ ] `Hardware`/`TransferMode` host objects; unknown members are compile errors.
- [ ] Buffer pool for driver arrays; no allocation in a measured invocation (gate).
- [ ] BIOS: enumerate, link test, ROM load by in-game path, halt on error, hand-off line.
- [ ] `-- boot` matches `post-act1.txt`.

**Acceptance:** `-- boot` and both `-- profile` runs pass, with the VM doing the work instead of the stubs from M1.

### M4 — Hot-swap

- [ ] `@Persist` regions snapshotted and re-applied; install-at-instruction-boundary.
- [ ] `-- swap` passes, including the stripped-`@Persist` control.
- [ ] A failed compile leaves the running module and its state untouched.

**Acceptance:** `-- swap` exits 0 with 0 fetches on the warm path and 11 misses on the control.

### M5 — The board in MonoGame

- [ ] `bench.json` loaded; board, zones, sockets and parts drawn from **rig data**, not from geometry in the renderer.
- [ ] Empty bay drawn as empty; inert part drawn as inert; POST fault lights a part.
- [ ] Camera fit by projected points, with the degenerate-size and non-finite guards the prototype needed.
- [ ] Text through a glyph atlas; `Draw` allocation-free (gate on `Update`+`Draw` together).

**Acceptance:** the board opens on a machine with a display, and a person can find `NET1` without being told. If there is no display available, say so — do not claim it.

### M6 — The machine runs beside the frame

- [ ] Sim thread (or slice) wired; a 2,000,000-step invocation does not drop a present.
- [ ] Profiler panel reads device counters; the three numbers appear in-game and match the headless gate.
- [ ] Input: click a socket, read its part, capabilities and POST result.

**Acceptance:** measured frame time stays at the target while a stock driver runs; the in-game readout equals the gate's.

After M6 the restart has parity with the prototype's *machine*, and phase 2 (the OS) can start from a real foundation. That is the boundary this brief is trying to make cheap.

---

## 11. Traps

Ordered roughly by how much time they cost the prototype.

1. **Do not make the game stutter to show a slow machine.** The in-game FPS is derived from cycles (§2.5). Throttling the renderer is the one mistake that makes the game unplayable in the way the brief exists to prevent.
2. **Do not hard-code the calibration in C#.** Costs in `costs.json`, one golden test, one recorded note that they are calibrated to the story. A constant buried in a system will be "tidied" by someone and the numbers will drift silently.
3. **Port `byteAt` exactly.** `((offset ^ 0x9e3779b9) * 0x85ebca6b) >>> 24 & 0xff`, unsigned 32-bit. A signed multiply or a different shift gives plausible bytes and different cache behaviour, and every dictionary number moves.
4. **A flush is a bus command (514 cycles), and the stock driver flushes per byte.** If a port makes `FlushCache` cheap or free, the stock storage driver stops being slow and beat 4 disappears.
5. **Over-asking is split by the device, not clamped by the driver.** `MaxDrawBatch` 64 means 3,000 triangles is 47 commands. That 47 is a result; a port that computes `ceil` in the driver and hides the split changes the readout.
6. **The dictionary's 48.4% depends on 8 index sectors fitting in a 32-line cache.** Change either and the fixed driver looks either pointless or magical.
7. **The scan's "payload share" is not a hit rate.** It is `payloadCycles / busCycles`, so it cannot exceed the arithmetic — 49.8% is the ceiling at `MaxBatch` 8, which is why the story's 31% needs a smaller ring, not a bug.
8. **Keep the dictionary sampled at 256.** A full 2,000,000-probe run through the VM is minutes of wall time per gate, and the extrapolation is what the story quotes.
9. **`@Persist` tags are `lba + 1`.** Zeroed memory must not read as a hit on sector 0. This looks like an off-by-one and is not.
10. **A failed install keeps the old module and its state.** Sensible, assumed, and not yet documented (R11, §12). Decide it once, in the spec, and test it.
11. **The module name must match the filename.** `CSC0200`. If the port derives the module name from the file instead of comparing, the player can rename a driver and the BIOS will happily install the wrong one.
12. **Do not let the BIOS benchmark.** POST proves parts answer and drivers compile; the profiler measures. A boot message saying "24 FPS" turns a discovery into an assertion.
13. **Do not iterate a `Dictionary` in the tick.** Determinism dies quietly, and the failure appears weeks later as a save that will not replay.
14. **Do not use the Content Pipeline for gameplay data.** It couples a cost change to a MonoGame asset build and to the gates (§6.7).
15. **Do not put `string` work in `Draw`.** Glyph atlas, char buffers, format only on change (§7.5). This is the most common single cause of a frame-rate collapse in MonoGame.
16. **`GhostRig.Core` must never reference MonoGame.** The moment it does, the headless gates need a graphics device and the whole verification strategy in §9 is gone. Assert it in a test.
17. **The empty socket and the inert part are facts, not errors.** `SND1` is empty, `CPU1` has no driver, POST says so, and the board draws it. A schema that requires a part in every socket deletes a piece of the game.
18. **Tooling:** SDK at `~/.dotnet` (not on `PATH`), `global.json` rollForward `latestFeature`, `MonoGame.Framework.DesktopGL` 3.8.6.1 restores, no `DISPLAY` here. Budget minutes, not hours, for setup.

---

## 12. Open questions, with recommendations

These are the questions the restart should answer before the milestone named. Each has a recommendation so the work can start without a meeting; a different answer changes the shape of the code, so it should be a recorded decision, not a drift.

| # | Question | Recommendation | Decide before |
| --- | --- | --- | --- |
| 1 | Where does the machine run? | **In the MonoGame process**, sim on its own thread (§1, §7.1). Settled by choosing MonoGame. | M0 |
| 2 | Is the in-game compiler hand-written or Roslyn? | **Hand-written**, keeping `CSC####`, `module`, `@Driver`, `@Budget`, `@Persist`. Roslyn cannot express them and allocates. | M2 |
| 3 | Bytecode now, or a tree-walker first? | **Bytecode.** Per-instruction step counts and instruction-boundary hot-swap are the contract, and retrofitting them is a rewrite. | M3 |
| 4 | Content format | **JSON + `System.Text.Json` source generation**, validated at load. Binary only if a load-time measurement says so. | M1 |
| 5 | How do sim and frame share state? | **Command ring in, immutable snapshot out.** The renderer never touches sim arrays. | M6 |
| 6 | Is `@Persist` preserved across a *failed* install? | **Yes** — nothing installed, nothing lost. Write it down in the spec and test it. | M4 |
| 7 | Chassis topology: one plate, or a backplane with modules? | **One plate for now**, drawn as the bench; the rig data model already separates socket from part, so a backplane is a renderer and content change later. | M5 |
| 8 | Does Cforms exist yet as a language? | **Not in the restart.** Ship the machine and the drivers; Cforms is a phase-5 shape. Say so instead of inventing a parser. | phase 2+ |
| 9 | How much of the old tree stays? | **Keep `web/` and `src/` untouched until parity (§13)**, then delete in one commit. They are the reference for behaviour. | after M6 |
| 10 | What is the first story-visible surface? | **The profiler and the POST log**, both of which exist as data in M1/M3. Do not build UI screens before the numbers are real. | M6 |

Two questions the prototype answered the hard way, recorded so they are not reopened:

- **The board is a capability view; the IDE is an efficiency view.** Neither replaces the other (§3.1 of `spec-reconciled.md`). A rewrite that collapses them into one screen has removed the loop the game is built on.
- **Drivers cannot read a clock.** It is the absence of an API, not a rule in a document. Add a `Clock` host object only for the kernel (phase 2), and never for a driver.

---

## 13. What "the port is done" means

The restart is at parity when, on one machine with no graphics device:

1. all six committed drivers compile and install from `content/act1`;
2. `boot` produces the same POST log as the prototype, line for line;
3. `profile` reproduces §3.2 for stock and fixed, with every stock row missing its target and every fixed row meeting it;
4. `swap` carries 11 sectors across an install with 0 fetches, and the control loses them;
5. `determinism` and `alloc` pass;
6. on a machine with a display, the bench reads and a person finds `NET1` unprompted.

Items 1–5 are mechanical and should be gates from M1 onward. Item 6 is the one the prototype never got, and it should not be claimed until someone has actually looked.

---

## 14. Reading order for the first day

1. `content/act1/stock/storage/StorageController.drv`, then the fixed one — the game in 91 lines.
2. `docs/spec-reconciled.md` §3.1, §3.3, §3.7 — the verbs, the language, the boundary.
3. `web/src/hw/devices.ts` — the cycle model, as behaviour to reproduce and code to discard.
4. `web/src/hw/bios.ts` — the boot contract, and the honesty about empty and inert parts.
5. `web/src/cscript/module.ts` — install, `@Persist`, and why a failed compile installs nothing.
6. `docs/roadmaps/phase2-os.md` — what the machine has to support next, which is the reason the seams in §5 and §7.1 matter.
7. This brief, §10, and start at M0.

---

## Appendix A — formulas the golden test pins

With `clockHz = 130,000,000`, `ipcMilli = 1,000`, `commandCycles = 450 + 64 = 514`:

```
cycles(steps)            = steps * 1000 / ipcMilli
ms(cycles)               = cycles / clockHz * 1000

gpu.frameCycles          = commands * 514 + triangles * 300 + interrupts * 1000
gpu.fps                  = min(60, clockHz / gpu.frameCycles)
gpu.utilisation          = rasterCycles / gpu.frameCycles

net.elapsedCycles        = commands * 514 + interrupts * 1000
net.payloadCycles        = packets * 32
net.commandEfficiency    = payloadCycles / (commands * 514)

storage.totalCycles      = busCycles + transferCycles + flushCycles
storage.transferBytes    = sectorReads * 512 * (dma ? 1 : 8)
storage.flushCycles      = flushes * 514
cacheEfficiency          = 1 - bytesMoved / requestedBytes

dictionary.estimateSec   = (totalCycles / measuredProbes) * fullProbes / clockHz
desktop.fps              = min(60, 1000 / ms)
```

Two checks against the committed numbers, so a port can be debugged without the harness:

- **Stock desktop:** 3,000 commands → bus 1,542,000 + raster 900,000 + interrupts 3,000,000 = 5,442,000 device cycles; plus the driver's CPU steps → ~41.9 ms → **23.7 FPS**, raster share **16.4%**.
- **Fixed desktop:** 47 commands → bus 24,158 + raster 900,000 + interrupts 47,000 = 971,158; the panel caps it at **60.0 FPS**, raster share **92.5%**.

If a port lands outside those by more than rounding, the difference is in the command count, not in the clock — check the split at `MaxDrawBatch` before touching any constant.
