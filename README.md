# GHOSTRIG Studio

A C# IDE that draws code the way a PCB is drawn: types are IC packages, members are pads, calls are copper traces, control flow is a netlist, and dead code is a dead trace.

GHOSTRIG Studio is the C# successor to the GHOSTRIG / CScript circuit-board programming concept. Instead of a toy visual language, the front end is **Roslyn**: real solutions, real compilations, real control-flow graphs. The IDE renders those facts onto a physical-board metaphor so structure, coupling and cost become visible at a glance.

```
  ┌───────────────────────────────────────────────────────────────────────────┐
  │  GHOSTRIG STUDIO   netcard / PacketDriver / SendQueue      Reload  Build  │
  ├───────────────┬───────────────────────────────────────────┬───────────────┤
  │ WORKSPACE     │                                           │ NETLIST       │
  │ NetCard       │      ███ solder-mask board ███            │ Int32 Send... │
  │  ▸ Program    │   ┌────────┐   ┌────────┐   ┌────────┐    │ B1 L42        │
  │  ▸ PacketDriver│  │ ENTRY  │──▶│ BLOCK  │──▶│ BLOCK  │    │  !(queue...)  │
  │    • SendQueue│   └────────┘   └────────┘   └────────┘    │ FAULTS 1      │
  │    • _device  │        exec traces, 45° chamfers         │ ------------- │
  │               │                                           │ 1  var queue  │
  │               │                                           │ csharp source │
  └───────────────┴───────────────────────────────────────────┴───────────────┘
```

## What it does today (v0.1)

- **Opens real C# workspaces** — `.sln`, `.slnx`, `.csproj` or a directory. MSBuild resolves project and package references, exactly as `dotnet build` would.
- **Chassis view** — every type in the solution is an IC package (`U01`, `U02`, …), grouped by project and namespace. Dependency traces connect them; inheritance and interface implementation are drawn as distinct trace kinds.
- **Board view** — one type, its members as pads (`in` for anything callable, `out` for state), internal references as traces between pads. Dead private members are dimmed and marked with a fault LED.
- **Netlist view** — a member's Roslyn **control-flow graph**: basic blocks as execution ICs, `true`/`false`/`exit` traces, branch conditions, per-block operations and a static step estimate.
- **Circuit integrity analyzer** — the prototype's rules, driven by the compiler:
  - `GHOST1001` **Dead trace** — a private/internal member with no references anywhere in the solution.
  - `GHOST1002` **Open pin** — a parameter that is never read in the method body.
  - `GHOST1003` **Orphan IC** — a non-public type with no traces in or out.
  - Plus every Roslyn warning and error (`CS####`) with file/line.
- **Wire classes** — every pad and trace is coloured by CLR type: execution orange, `int` blue, `float` cyan, `bool` crimson, `string` lime, object violet, arrays gold, `Task` magenta.
- **Source side-by-side** — Monaco shows the exact declaration behind whatever you select; faults jump to their line.
- **Build** — runs `dotnet build` on the open workspace and shows the real output.

All numeric "cost" figures are **static estimates** from the operation count (1 per operation, +2 per call). Nothing here claims to meter runtime.

## Quick start

Requires the **.NET 9 SDK** and **Node 20+**.

```bash
# 1. build the analysis core, CLI and web host
dotnet build GhostRig.sln

# 2. build the web UI into the host's wwwroot
cd web && npm install && npm run build && cd ..

# 3. run the IDE (opens the bundled NetCard sample by default)
dotnet run --project src/GhostRig.Server
#    → http://localhost:3000
```

Open a different workspace:

```bash
GHOSTRIG_WORKSPACE=/path/to/YourSolution.sln dotnet run --project src/GhostRig.Server
```

### Front-end development

```bash
cd web && npm run dev     # http://localhost:5173, proxies /api to :3000
```

### Headless CLI

The same analysis is available without a browser, which is also how CI checks it:

```bash
dotnet run --project src/GhostRig.Cli -- atlas
dotnet run --project src/GhostRig.Cli -- board PacketDriver
dotnet run --project src/GhostRig.Cli -- netlist PacketDriver SendQueue
dotnet run --project src/GhostRig.Cli -- diagnostics
```

Add `--json` to any query command for the exact payload the UI consumes.

## The sample

`samples/GhostRig.Sample.NetCard` ports the Act I netcard puzzle to C#: an eight-packet queue sent once per packet (polled) versus once per batch (DMA), with the same bus-arbitration accounting as the original cost tables. It deliberately contains dead private methods and an unused parameter so the integrity analyzer has something real to find.

```
$ dotnet run --project src/GhostRig.Cli -- diagnostics
warning GHOST1001  NetCardDevice.cs:58  Dead trace: private method 'EstimateLegacyCycles' is never referenced in this solution.
warning GHOST1001  PacketDriver.cs:69   Dead trace: private method 'ProbeLink' is never referenced in this solution.
warning GHOST1001  Program.cs:40        Dead trace: private method 'PrintBanner' is never referenced in this solution.
info    GHOST1002  NetCardDevice.cs:48  Open pin: parameter 'slot' of 'DescribeTelemetry' is never read.
```

## Repository layout

| Path | Purpose |
| --- | --- |
| `src/GhostRig.Analysis` | Roslyn front-end: workspace loading, type scanning, integrity rules, board + netlist construction, build runner. |
| `src/GhostRig.Server` | ASP.NET Core minimal API and static host for the IDE. |
| `src/GhostRig.Cli` | `ghostrig` command: atlas / board / netlist / diagnostics / build. |
| `web` | React + TypeScript IDE: PCB canvas renderer, atlas tree, inspector, Monaco source pane. |
| `samples/GhostRig.Sample.NetCard` | The Act I netcard puzzle as real C#. |
| `docs` | Architecture, the C#-to-PCB mapping, and the roadmap to a full IDE. |

## Design notes

- Every visual fact comes from the compiler. There is no heuristic parser and no fabricated graph: if a trace is drawn, Roslyn reported that reference.
- Analysis is computed once per workspace and cached server-side; views are projections of the same immutable `SolutionAnalysis`.
- The metaphor is load-bearing, not decorative: it is how dead code, coupling and branch cost become legible without reading every line.

See [docs/architecture.md](docs/architecture.md) for the pipeline and [docs/csharp-to-pcb.md](docs/csharp-to-pcb.md) for the mapping rules.

## Roadmap

v0.1 is a read-only semantic explorer. The path from here to a full C# IDE — editable buffers with live diagnostics, a DAP debugger where breakpoints are probe pads and stack frames are lit traces, solution-wide search, and the CScript bridge — is in [docs/roadmap.md](docs/roadmap.md).

## License

MIT — see [LICENSE](LICENSE).
