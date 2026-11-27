# Roadmap

The project roadmap, plus one roadmap per section. Status here is evidence-based: an item is **checked** only when something was run or read to confirm it. Anything written but unverified, or waiting on a document that is not in this repository, stays **not checked**.

## How this file works

- Every section below is one unit of work with a fixed scope and a single done test.
- **Before starting a section, write its roadmap** in [`docs/roadmaps/`](roadmaps/) — the sub-steps, what "checked" will mean for each one, and what is out of scope. Add it to the index below. Then do the work against it.
- When the section is done, its items are marked here too. The section roadmap is the detail; this file is the index.
- Status words used throughout:
  - **Checked** — verified by running the thing, or by reading the committed artefact.
  - **Written, not checked** — the artefact exists; verification is blocked or not yet possible.
  - **Not started** — nothing done.
  - **Blocked** — cannot proceed without something outside this repository.

## Index

| # | Section | Status | Detail |
| --- | --- | --- | --- |
| 1 | Specification reconciliation | Checked | [`spec-reconciled.md`](spec-reconciled.md) |
| 2 | Act I driver content (`.drv`) | Written, not checked | [`roadmaps/act1-drivers.md`](roadmaps/act1-drivers.md) |
| 3 | Socket map and IC labelling | Roadmap drafted, not started | [`roadmaps/socket-map.md`](roadmaps/socket-map.md) |
| 4 | A `.drv` reader spike | Not started | — |
| 5 | Rig naming | Not started | — |
| 6 | Editing (the IDE minimum) | Not started | — |
| 7 | Debugging on the board | Not started | — |
| 8 | Real cost accounting | Not started | — |
| 9 | Workspace breadth | Not started | — |
| 10 | The CScript bridge | Not started | — |

Sections 1–5 are the path to the playable Act I slice. Sections 6–10 are the v0.3 code-explorer plan and stay valid, but the slice comes first: **v1 is Act I**, and the game loop is hear the symptom → profiler → IDE → fix the driver → hot-swap.

## 1. Specification reconciliation — checked

`spec-reconciled.md` resolves every contradiction between the supplied documents: naming, `.drv`/`.csc`/`.cform` formats, CScript's `module`/attribute grammar, driver synchronicity, the two clocks, the bytecode VM contract, and the Act I beat sheet.

- [x] Naming authority table (GHOSTRIG, Kael, Wren, Rook, Vex, Silas, the two Vances, Aegis, Pier 44).
- [x] Format rule: `.drv` drivers, `.csc` apps, `.cform` pages, `@Test` suites.
- [x] Driver contract recorded: `module Name;` matches the filename, `@Driver`, `@Budget` (500,000 default / 2,000,000 with the attribute), synchronous, no `await`, no clock, no file I/O.
- [x] Act I beat sheet with the measured symptom and the fix for each of the three beats.
- [x] Both intra-document anchors resolve; nine sections, consistent heading levels.
- [ ] Quotes re-verified against the source PDFs and *CScript architecture* — **not checked**: neither file is in this repository.
- [ ] §8 open questions answered (Document 6, whether the M2/M2b implementation exists elsewhere, interpreter-before-bytecode, pause lock, chassis topology).

## 2. Act I driver content — written, not checked

Six CScript drivers, stock and fixed per class, under `content/act1/`. The flaw travels with the part: the driver installed at boot is the flawed one, so the player always has a real diff to read and a reason to open the IDE.

| Beat | Stock flaw | Fix |
| --- | --- | --- |
| 1 — desktop at 24 FPS, GPU at 15% | `LegacyGpuDriver`: one `DrawSingle` call per triangle | batch by `Hardware.MaxDrawBatch` through `Hardware.Draw` |
| 3 — 31% command efficiency, slow probes | `NetCardDriver`: one `SendPacket` per message | `SendPacketBatch` in chunks of `Hardware.MaxBatch` |
| 4 — disk thrashing, cache efficiency 0% | `StorageController`: 512 `TransferMode.CPU` byte reads per sector, cache flushed after every read | one `TransferMode.DMA` block read per miss, no per-read flush, 32-line LRU |

- [x] Six files exist with `module Name;` matching the filename stem in both variants.
- [x] Braces balance; exactly one `@Driver` and one `@Budget(2000000)` in each file.
- [x] Stock and fixed file of a pair declare the same module, so the swap is a drop-in.
- [x] No `await`, clock read or file I/O in any driver — the flaws are structural.
- [ ] Compiles — **not checked**: this repository has no CScript compiler.
- [ ] Meets the acceptance test (correct driver completes the scan, stock driver does not) — **not checked**: no VM, so the budget and cycle figures are unmeasured.
- [ ] Hardware surface and `Std` names conform to Doc 7 §11 — **not checked**: the document is not in this repository; the signatures are invented from the story and the sample's accounting.
- [ ] Read by the application — **not checked**: nothing in `src/` or `web/` reads `content/` yet; that is section 4.

Full detail: [`roadmaps/act1-drivers.md`](roadmaps/act1-drivers.md).

## 3. Socket map and IC labelling — roadmap drafted, not started

Seat parts by subsystem with visible designators so the player can find the NIC at a glance. `scene.ts` and `Scene3D.tsx` only; no behaviour changes.

Plan: [`roadmaps/socket-map.md`](roadmaps/socket-map.md). It is a draft for discussion — the open questions there (chassis topology, bands versus boards, whether `PCI` survives as a slot label) come before any code.

- [ ] Subsystem grouping on the board (compute, graphics, network, storage, audio, io, logic).
- [ ] Designators drawn on the silkscreen, stable across reloads.
- [ ] Reuse the existing PCI-slot maths — sockets and seating are the same layout.

## 4. A `.drv` reader spike — not started

Parse one Act I driver into the existing `BoardModel` shape: proof that the language projects onto pins and traces without Roslyn. The `SendQueue` batch fix from Doc 7 §16.1 is the natural candidate, since it is the same fix as beat 3.

- [ ] Minimal `.drv` front-end: module header, attributes, declarations, call sites.
- [ ] Commands become traces, hardware surfaces become pins.
- [ ] Render one real driver card; no editing yet.

## 5. Rig naming — not started

First-run prompt for the rig name, stored, threaded through every "My Rig" label. "GHOSTRIG" is the OS; the rig is the player's.

- [ ] Prompt on first start, with a fallback if skipped.
- [ ] Persist and reload the name.
- [ ] Replace every hard-coded "My Rig" string.

## 6. Editing (the IDE minimum) — not started

- [ ] Writable buffers: `POST /api/document` applies a `TextChange` via `Solution.WithDocumentText`; analysis re-runs on a 300 ms debounce; the board updates as you type.
- [ ] Live diagnostics mapped to the edited solution, as Monaco squiggles and fault LEDs.
- [ ] Multi-file edits: rename, extract member, delete dead trace (re-verifying `GHOST1001` before applying).
- [ ] Go to definition / find references from any pad, reusing `SymbolFinder`.
- [ ] Workspace picker with a trust prompt before MSBuild evaluation.

## 7. Debugging on the board — not started

- [ ] DAP integration over `vsdbg`/`netcoredbg`, with stopped events pushed to the canvas.
- [ ] Breakpoints as probe pads; the IC lights when hit.
- [ ] Stack frames as lit traces; the rest of the board dims.
- [ ] Live values at pins while stopped.
- [ ] Step controls mapped to advancing the pulse, with the line highlighted in Monaco.
- [ ] Netlist stepping from the sequence point.

## 8. Real cost accounting — not started

Static estimates are honest but coarse; the prototype's "every step costs" property needs measurement.

- [ ] Instrumented IL via `Mono.Cecil` or a generator, or `EventPipe` sampling.
- [ ] Published cost tables (allocations, per-call counts).
- [ ] Card heat map and allocation pressure as trace width.
- [ ] Regression budgets (`[StepBudget(2_000_000)]`) enforced in CI.

## 9. Workspace breadth — not started

- [ ] Multi-root workspaces with an LRU of build hosts.
- [ ] `.slnx` and solution filters; incremental analysis above 250 types instead of skipping dead-trace detection.
- [ ] First-class "cannot resolve package" fault for NuGet restore failures.
- [ ] Generated documents and analyzer diagnostics mapped to owning members.

## 10. The CScript bridge — not started

- [ ] CScript → board: parse `.csc`/`.drv` into the same `BoardModel`/`NetlistModel` so both languages share one canvas.
- [ ] C# → CScript: lowering for the deterministic subset, surfacing the step meter as the semantic difference.
- [ ] Cross-language integrity: the `GHOST1001`–`GHOST1003` rules applied identically on both sides.

## Blocked, not deferred

- **The CScript runtime is not in this repository.** Doc 7 §13 describes a compiler, VM and standard library with `src/Ghostrig.CScript/Stdlib/Std.*.csd` and a root `ROADMAP.md`; neither exists here. Until that implementation is available (or confirmed absent and to be written), nothing in sections 2–5 can be compiled or measured.
- **Docs 1–5, Doc 7 and *Hacker_Story* are not in this repository.** Every claim inherited from them is recorded in `spec-reconciled.md`; re-verification needs the source files.

## Explicit non-goals

- Replacing Visual Studio or Rider for everyday editing. The differentiator is the structural, board-level reading of a codebase.
- Simulating C# execution in a custom VM. The runtime is the real .NET runtime; only metering is added.
- Decorative 3D. The board is a diagram with a consistent physical grammar, not an animation.
