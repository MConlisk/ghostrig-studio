# Architecture

GHOSTRIG Studio is a Roslyn front-end plus a canvas renderer. There is no compiler of its own: the IDE's job is to turn the semantic model into a board, then draw it.

## Pipeline

```
 path (.sln | .slnx | .csproj | directory)
   │
   ▼
WorkspaceLoader ── MSBuildLocator + MSBuildWorkspace ──▶ WorkspaceSession
   │                                                     (Solution, warnings, load time)
   ▼
SolutionIndex ── enumerate every source-declared INamedTypeSymbol ──▶ TypeEntry[]
   │                (Id = "<project>::<fully-qualified display name>")
   ▼
TypeScanner ── one walk per type ──▶ TypeScan
   │             members, pins, intra-type targets, external type references,
   │             call/branch counts, unused parameters
   ▼
SolutionAnalysis ── scans + dependency edges + integrity rules + compiler diagnostics
   │                 ──▶ AtlasModel (rack) and the fault table
   ├──────────────▶ BoardBuilder  ──▶ BoardModel   (card population: ICs, parts, traces, faults)
   └──────────────▶ NetlistBuilder ─▶ NetlistModel (die: CFG as basic blocks)
   │
   ▼
ASP.NET Core minimal API  ── /api/atlas, /api/board, /api/netlist, /api/source, /api/build
   │
   ▼
React IDE ── scene builders (layout) ── Canvas 2D renderer ── Monaco source pane
```

`WorkspaceCache` keeps the latest `SolutionAnalysis` in memory, so switching views never re-opens MSBuild. `POST /api/reload` re-runs the pipeline for the same path; a request for a different path disposes the previous session's build host.

## Components

### `GhostRig.Analysis`

| Type | Responsibility |
| --- | --- |
| `WorkspaceLoader` | Registers the installed .NET SDK with `MSBuildLocator`, opens the workspace with `MSBuildWorkspace`, captures load warnings and elapsed time. |
| `SolutionIndex` | Maps type ids to `TypeEntry` (symbol, project, compilation, document, file, line span). Also reads source text for the API. |
| `TypeScanner` | The only place that walks syntax. Produces `MemberScan` rows: direction, wire signal, CLR type, line, call/branch counts, intra-type targets, external types, unused parameters. |
| `SolutionAnalysis` | Immutable per-workspace result: scans, `AtlasModel`, fault list, dead-member set. |
| `BoardBuilder` | Projects a `TypeScan` into a card population: ICs, discrete parts, internal traces, scoped faults, metrics. |
| `NetlistBuilder` | Builds the die: `ControlFlowGraph.Create(IMethodBodyOperation)` flattened into UI-friendly nodes with labelled successors. |
| `BuildRunner` | Streams `dotnet build` for the open workspace, with a three-minute cap. |

### `GhostRig.Server`

Minimal API, JSON configured camelCase with string enums (`SignalKind` → `"integer"`). Serves the built SPA from `wwwroot` with an `index.html` fallback. All failures are surfaced as structured errors, never swallowed.

### `web`

| Module | Responsibility |
| --- | --- |
| `scene.ts` | Deterministic layout and the whole physical grammar, in board coordinates. `rackScene` wraps motherboards into a rack and seats cards in PCI slots; `cardScene` populates a card with ICs and discrete parts; `dieScene` places CFG blocks in layers by breadth-first depth from entry. Also chooses component symbols and generates 45°-chamfer routes. |
| `Scene3D.tsx` | three.js explorer. Extrudes the scene: motherboard slabs lying on the XZ plane with slots and gold contacts, cards standing perpendicular to them, DIP ICs with gold legs, discrete parts, ceramic dies with lead frames, PCB silkscreen planes, fault LEDs. Orbit camera, raycast picking, emissive selection, pulses travelling the selected net. |
| `AtlasTree.tsx` | Rack tree: motherboards (namespaces) → cards (classes) → ICs and components, with reference designators and load LEDs. |
| `Inspector.tsx` | Scope details, pad list, block operations, fault list with jump-to-line. |
| `CodePane.tsx` | Read-only Monaco with a custom `ghostrig` theme and active-line decoration. |

## Data model

```
AtlasModel    { workspacePath, workspaceName, loadedFrom, projects[], types[], edges[], faults[], metrics, loadMilliseconds }
BoardSummary  { id, name, namespace, project, kind, file, line, memberCount, faultCount, errorCount, summary }
BoardModel    { id, …, pins[], traces[], faults[], metrics }
PinModel      { id, name, direction, signal, typeName, memberKind, line, referenced }
TraceModel    { id, fromPin, toPin, signal, kind, label }
NetlistModel  { memberId, typeId, typeName, name, signature, returnType, line, file, nodes[], metrics, faults, note }
NetlistNode   { id, index, kind, region, line, steps, calls, operations[], outgoing[], branch, isEntry, isExit }
FaultModel    { severity, code, message, member?, file?, line }
```

Type ids are stable strings of the form `NetCard::GhostRig.Sample.NetCard.Driver.PacketDriver`. Pin ids append the member's display string, so overloads stay distinct.

## Cost model

The prototype metered a simulated VM. Here the inputs are static, so everything labelled "cost" is an explicit estimate:

- a block's steps = number of operations + 2 × invocations,
- a type's steps = pads + 2 × calls + branches,
- the netlist carries a `note` saying so, and the UI repeats it in the status bar.

Estimates never feed a decision, only display. Real metering requires instrumented execution — see the roadmap.

## Limits and behaviour under load

- Integrity reference search (`SymbolFinder`) runs only for private/internal members, and only when the solution has ≤ 250 source types. Above that, compiler diagnostics and netlists still work; dead-trace detection is skipped rather than guessed.
- The fault table is capped at 400 entries (errors first, then warnings, then info).
- Loading a large solution is dominated by MSBuild evaluation; `loadMilliseconds` is reported in the UI so the cost is never hidden.
- One workspace at a time. Multi-root workspaces would need the cache keyed by path with an LRU and a disposal policy for build hosts.

## Extension points

- **New integrity rule**: add it in `SolutionAnalysis.BuildAsync` next to the existing `GHOST####` faults; put the message and line on the member that owns the problem.
- **New visual**: add a field to `TypeScan`, surface it in `BoardModel`/`NetlistModel`, and consume it in `scene.ts` — the renderer stays dumb about C#.
- **New view**: build another `Scene` from `SolutionAnalysis`; the canvas, hit-testing and inspector already work off `Scene`.
