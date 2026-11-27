# GHOSTRIG Studio

A C# IDE that draws code the way hardware is drawn. A **namespace is a motherboard**, each **class is a PCI card** in a slot, each **method is an IC** on that card, and **fields, properties, events and constants are the discrete components** around them. Calls and references are copper traces; dead code is a dead trace; a method body is the die inside its chip.

The whole system is a **3D explorer**: motherboards lie flat in a rack, cards stand up in their slots, ICs and discrete parts are extruded from the board, and you orbit, zoom, click and descend through the machine. The front end is **Roslyn**: real solutions, real compilations, real control-flow graphs. The hardware metaphor is how the compiler's facts become legible — not a toy language and not a synthetic graph.

| C# | Board |
| --- | --- |
| Namespace | Motherboard (`MB01`, `MB02`, …) |
| Class / struct / record / interface / enum | PCI card in a slot (`PCI1`, `PCI2`, …) |
| Method / constructor / operator | IC package on the card (`U1`, `U2`, …) |
| Field / property | Discrete component: resistor, capacitor, flash, socket, … |
| Event | Header / connector (`J`) |
| `const` | Test point (`TP`) |
| Method body | IC die: the control-flow graph |
| Reference, inheritance, implementation | Copper trace (`reference`, `inherit`, `implement`) |
| Unused private member | Dimmed part + **dead trace** fault |

## The three views

**Rack** — every namespace is a motherboard lying in the rack with PCI slots; every class is a card standing in one of them. Cards show their part count, bus links and fault LED, and the board silk carries the namespace:

![Rack view](docs/images/rack.png)

**Card** — one class population, pulled from the slot. Methods are DIP packages with gold legs and designators; state members are discrete parts with reference designators (`R1`, `C1`, `M1`, `J1`, …). Internal references run as copper tubes from IC pad to part lead:

![Card view](docs/images/card.png)

**Die** — a method's Roslyn control-flow graph inside its ceramic package: basic blocks as raised functional units, `true`/`false`/`exit` traces, branch predicates, operations and a static step estimate:

![Die view](docs/images/die.png)

## What it does today (v0.3)

- **A bootable machine** — the Kestrel K7 rig boots in the browser from the same six option ROMs the headless harness uses. The machine view is the first screen: the board shows its subsystem zones, every socket and the part seated in it, and the POST log runs on the boot screen. Selecting a socket reads its capabilities, option ROM and POST result.
- **A navigable 3D machine** — a three.js scene with an orbit camera: drag to orbit, scroll to zoom, right-drag to pan, click to select and highlight, double-click to descend, signal pulses travelling the selected net. Boards cast shadows onto a floor grid, cards stand perpendicular to their motherboards, ICs and dies extrude out of their faces.
- **Opens real C# workspaces** — `.sln`, `.slnx`, `.csproj` or a directory. MSBuild resolves project and package references exactly as `dotnet build` would.
- **Four-level board model** — namespace → motherboard, type → card, method → IC, state member → component. The tree and the canvas use the same grammar.
- **Component symbols from the CLR type** — `int` is a resistor, `float` a capacitor, `bool` an LED, `string` flash, arrays a resistor network, `Task` a crystal, object references a socket, events a header, `const` a test point. Deterministic, documented in [docs/csharp-to-pcb.md](docs/csharp-to-pcb.md).
- **Size-preserving views** — PCB traces with 45° chamfers, gold edge fingers, steel brackets, mounting holes, silkscreen grid, fault LEDs, and an animated signal pulse along the selected net.
- **Circuit integrity analyzer** driven by the compiler:
  - `GHOST1001` **Dead trace** — private/internal member with no references anywhere in the solution.
  - `GHOST1002` **Open pin** — a parameter never read in the method body.
  - `GHOST1003` **Orphan card** — non-public type with no traces in or out.
  - Every Roslyn warning/error (`CS####`) with file and line.
- **Source side by side** — Monaco shows the declaration behind any card, IC, component or CFG block; faults jump to their line.
- **Build** — runs `dotnet build` on the open workspace and streams the real output.

Cost figures are **static estimates** (1 per operation, +2 per call), labelled as such everywhere. Nothing claims runtime metering.

## Quick start

Requires the **.NET 9 SDK** and **Node 20+**.

```bash
dotnet build GhostRig.sln

cd web && npm install && npm run build && cd ..

dotnet run --project src/GhostRig.Server     # http://localhost:3000
GHOSTRIG_WORKSPACE=/path/to/YourSolution.sln dotnet run --project src/GhostRig.Server
```

Boot the machine (headless):

```bash
cd web && npm run boot     # POST log, board projection, then stock vs fixed profiler; exit 1 if the behaviour drifts
cd web && npm run swap     # hot-swap check: a warm @Persist cache survives a driver swap; exit 1 if it does not
```

Front-end development:

```bash
cd web && npm run dev     # http://localhost:5173, proxies /api to :3000
```

### Headless CLI

```bash
dotnet run --project src/GhostRig.Cli -- atlas
dotnet run --project src/GhostRig.Cli -- board PacketDriver
dotnet run --project src/GhostRig.Cli -- netlist PacketDriver SendQueue
dotnet run --project src/GhostRig.Cli -- diagnostics
```

`--json` emits exactly what the UI consumes. (`board` and `netlist` are the server-side names for the card population and the die.)

## The sample

`samples/GhostRig.Sample.NetCard` ports the Act I netcard puzzle to C#: an eight-packet queue sent once per packet (polled) versus once per batch (DMA), with the original bus-arbitration accounting. It deliberately ships dead private methods and an unused parameter so the integrity analyzer has something real to find.

```
$ dotnet run --project src/GhostRig.Cli -- diagnostics
warning GHOST1001  NetCardDevice.cs:59  Dead trace: private method 'EstimateLegacyCycles' is never referenced…
warning GHOST1001  PacketDriver.cs:69   Dead trace: private method 'ProbeLink' is never referenced…
warning GHOST1001  Program.cs:39        Dead trace: private method 'PrintBanner' is never referenced…
info    GHOST1002  NetCardDevice.cs:53  Open pin: parameter 'slot' of 'DescribeTelemetry' is never read.
```

## Repository layout

| Path | Purpose |
| --- | --- |
| `src/GhostRig.Analysis` | Roslyn front-end: workspace loading, type scanning, integrity rules, card + die construction, build runner. |
| `src/GhostRig.Server` | ASP.NET Core minimal API and static host for the IDE. |
| `src/GhostRig.Cli` | `ghostrig` command: atlas / board / netlist / diagnostics / build. |
| `web` | React + TypeScript IDE: three.js 3D renderer (`Scene3D`), scene grammar (`scene.ts`), tree, inspector, Monaco source pane. |
| `samples/GhostRig.Sample.NetCard` | The Act I netcard puzzle as real C#. |
| `web/src/cscript` | The CScript front end and runtime: tokenizer, parser, interpreter, step budget, hot-swap. |
| `web/src/hw` | The rig: sockets, parts, capability pins, simulated GPU/NIC/storage, BIOS, workloads. |
| `docs` | Architecture, the C#-to-PCB mapping, the specification reconciliation, and the roadmap with its per-section plans. |
| `content/act1` | The Act I CScript drivers: stock and fixed builds of the three hardware fixes. |

## Design notes

- Every visual fact comes from the compiler. If a trace is drawn, Roslyn reported that reference.
- `scene.ts` is pure geometry grammar — plates, nodes, routed traces in board coordinates. `Scene3D.tsx` extrudes it: motherboard slabs on the XZ plane, cards standing on Y, dies and ICs raised on Z. The same scene data drives hit-testing, so what you click is what you see.
- Analysis runs once per workspace and is cached server-side; every view is a projection of the same immutable `SolutionAnalysis`.
- The metaphor is load-bearing: dead members, coupling and branch cost become visible without reading every line.
- Cross-motherboard dependencies are counted on the card (`bus links`) rather than drawn as traces that would have to leave their board.

See [docs/architecture.md](docs/architecture.md) for the pipeline and [docs/csharp-to-pcb.md](docs/csharp-to-pcb.md) for the mapping rules.

## Roadmap

v0.3 is a read-only semantic explorer, and it stays one. The game is being built beneath it in six phases — **hardware, OS, libraries, apps, pages, story** — tracked in [docs/roadmap.md](docs/roadmap.md). Each phase gets its own roadmap in [docs/roadmaps](docs/roadmaps) before work on it starts, recording what is checked and what is not.

Phase 1 is the machine: a CScript front end and runtime (`web/src/cscript`), a simulated rig with a real cycle model (`web/src/hw`), and a BIOS that POSTs it and loads each part's driver from `content/act1`.

```bash
cd web && npm run boot     # BIOS POST, then the stock and fixed profiler
```

## License

MIT — see [LICENSE](LICENSE).
