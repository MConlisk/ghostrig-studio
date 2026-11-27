# Roadmap: from semantic explorer to C# IDE

v0.1 answers "what is this codebase made of, and where is it broken?" without letting you change anything. The steps below turn it into a working IDE while keeping the board metaphor load-bearing.

## Phase 1 — Editing (the IDE minimum)

- **Writable buffers.** `POST /api/document` applies a `TextChange` through `Solution.WithDocumentText`; the analysis re-runs on a debounce (300 ms) and the delta is pushed to the client. The board must update as you type, not on save.
- **Live diagnostics.** Compiler diagnostics already exist per compilation; the missing piece is mapping them to the *edited* solution instead of the loaded one, and showing them as squiggles in Monaco as well as fault LEDs.
- **Multi-file edits.** Rename, extract member, and "delete dead trace" (safe because `GHOST1001` proves there are no references — the refactor should re-verify before applying).
- **Go to definition / find references** from any pad, reusing `SymbolFinder` already imported by the analyzer.
- **Workspace picker** in the UI so `GHOSTRIG_WORKSPACE` is not the only way to open a solution, with a trust prompt before MSBuild evaluation.

## Phase 2 — Debugging on the board

The metaphor pays off here: a debug session is the prototype's execution pulses, with real data.

- **DAP integration.** Launch the workspace under `vsdbg`/`netcoredbg` and speak Debug Adapter Protocol from the server; push stopped events to the canvas over SSE or WebSocket.
- **Breakpoints as probe pads.** A breakpoint on a member becomes a probe attached to that pad; when hit, the IC lights and the trace that led to it pulses.
- **Stack frames as lit traces.** The call stack is a path from the entry pad to the current one; the rest of the board dims.
- **Value inspection at pads.** When stopped, pins show their live values (argument values on input pads, return values on output pads) instead of type names.
- **Step controls.** Step over/into/out map naturally to advancing the pulse; the current line is highlighted in Monaco alongside.
- **Netlist stepping.** Highlight the actual basic block the runtime is in, resolved from the sequence point, not just the source line.

## Phase 3 — Real cost accounting

Static estimates are honest but coarse. To restore the prototype's "every step costs" property:

- **Instrumented IL.** Rewrite method bodies with a counter at each sequence point via `Mono.Cecil` or Roslyn `IIncrementalGenerator` + IL emit, or sample with `EventPipe`/`dotnet-trace` counters.
- **Published cost tables.** Allocation counts from `GC.GetAllocations`-style sampling; per-call counts from instrumentation.
- **Board heat map.** Colour packages by measured cost, and draw allocation pressure as trace width.
- **Regression budgets.** `@Budget`-style attributes in C# (`[StepBudget(2_000_000)]`) enforced by a test run, so a refactor that doubles a hot path fails CI.

## Phase 4 — Workspace breadth

- Multi-root workspaces with an LRU of build hosts, so a solution and its samples can be open at once.
- `.slnx` and solution filters; above 250 types, incremental analysis instead of skipping dead-trace detection.
- NuGet restore surfacing: failures currently appear as MSBuild warnings; they deserve a first-class "cannot resolve package" fault.
- Source generators and analyzers: include generated documents (opt-in) and map analyzer diagnostics to owning members instead of file/line only.

## Phase 5 — The CScript bridge

The original concept remains a supported target, not a replacement:

- **CScript → board**: parse `.csc`/`.drv` modules with a Roslyn-style front-end and emit the same `BoardModel`/`NetlistModel`, so both languages share one canvas.
- **C# → CScript**: a lowering pass for the deterministic subset (no host I/O, no threads, fixed clock) with the step meter as the semantic difference to surface.
- **Cross-language integrity**: reuse the `GHOST1001`–`GHOST1003` rules so a driver's dead handler is found identically on both sides.

## Explicit non-goals

- Replacing Visual Studio or Rider for everyday editing. The differentiator is the structural, board-level reading of a codebase.
- Simulating C# execution in a custom VM. The runtime is the real .NET runtime; only metering is added.
- Decorative 3D. The board is a diagram with a consistent physical grammar, not an animation.
