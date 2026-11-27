# Roadmap

The project is built in six phases, in this order: **hardware → operating system → libraries → applications → pages → story**. The story is written last, against a machine that already runs, because every beat in it is a thing the player does to a working rig.

Status here is evidence-based: an item is **checked** only when something was run or read to confirm it. Anything written but unverified stays **not checked**.

## How this file works

- Each phase is one unit of work with a fixed scope and a single done test.
- **Before starting a phase, write its roadmap** in [`docs/roadmaps/`](roadmaps/) — sub-steps, what "checked" will mean for each, what is out of scope. Add it to the index. Then work against it.
- The phase roadmap is the detail; this file is the index and the state.
- Status words:
  - **Checked** — verified by running the thing, or by reading the committed artefact.
  - **Written, not checked** — the artefact exists; verification is blocked or not yet possible.
  - **Not started** — nothing done.
  - **Blocked** — cannot proceed without something outside this repository.

## Index

| Phase | What it is | Status | Detail |
| --- | --- | --- | --- |
| 1 | The machine: driver language, rig, BIOS, boot | In progress — 1.1–1.4, 1.6–1.7 checked; 1.5 waits on phase 2 | [`roadmaps/phase1-hardware.md`](roadmaps/phase1-hardware.md) |
| 2 | The OS: kernel, startup, shell, terminal, IDE | Not started | [`roadmaps/phase2-os.md`](roadmaps/phase2-os.md) |
| 3 | The libraries every app and page will use | Not started | — |
| 4 | The applications | Not started | — |
| 5 | The pages and the in-world net | Not started | — |
| 6 | The story | Not started | — |

The Act I driver content (phase 1.1's input) is recorded separately in [`roadmaps/act1-drivers.md`](roadmaps/act1-drivers.md).

**The restart is briefed in [`restart-brief.md`](restart-brief.md)** — the C# + MonoGame + data-oriented build: settled decisions, the content and numbers worth carrying, the project layout, the gates that run without a window, and the traps. Read it before the first commit of the rebuild.

## Why this order

The previous plan started from the story and worked outward — write the docs, draw the socket map, then the drivers. That put the cart first: nothing in the story is legible until a rig powers on, and every narrative beat is a verb the player performs on working hardware. So:

1. **Hardware first**, because the driver contract is the floor everything else stands on. If a driver cannot be compiled, installed and measured, the IDE has nothing to edit and the profiler has nothing to report.
2. **The OS second**, because it is the thing that *uses* the hardware. The kernel's system calls have to route through the drivers, or the hardware is a screensaver.
3. **Libraries before apps**, because apps are mostly composition.
4. **Apps before pages**, because the pages are read *with* an app.
5. **Story last**, because dialogue about a NIC that batches its ring is only convincing once the NIC batches its ring.

## What is written in what

The engine and the in-game languages are deliberately split. Everything that has to run at the player's frame rate — the rig, its devices, the BIOS, the kernel and the OS, the terminal, the libraries, the profiler — is **C#**, so a sluggish in-game machine cannot cost the player frames. The in-game languages are narrow: **CScript** for the logic of in-game applications, **Cforms** (`.cform`) for their front ends, and **CScript drivers** that are mostly declarations plus the few library-level functions whose inefficiency the player is meant to fix.

The web app is a client: it renders the machine's state and sends commands. It is not the machine.

**This is not yet true of the code.** Phase 1 built the rig, the devices, the BIOS and the CScript runtime in TypeScript inside the browser (`web/src/hw`, `web/src/cscript`), because that was the fastest way to prove the machine. The C# in `src/` is the earlier product: a Roslyn analysis of arbitrary C# solutions. Item 1.9 below is the move that makes the code match the rule, and phase 2 does not start until it is done.

## Phase 1 — the machine (in progress)

**Goal:** a rig you can power on. The drivers compile, the BIOS enumerates what is seated, POST loads each part's option ROM, boot hands off, and the three documented symptoms fall out of the command model rather than being asserted.

**Done test:** `npm run boot` in `web/` exits 0 — both builds boot, each stock driver misses its target, each fixed driver meets it, the rig projects onto the board — and `npm run swap` exits 0, proving a hot-swap keeps `@Persist` state.

### What is checked

`web/src/cscript/` is a real front end and runtime for the language the drivers are written in: tokenizer, parser with `CSC####` diagnostics, 64-bit wrapping `int`, `@Budget` step metering, `@Persist` module globals, and a host-object boundary where `Hardware.*` is a set of measured commands. `web/src/hw/` is the rig: subsystems, sockets, seated parts with capability pins, and simulated GPU, NIC and storage devices with a cycle model.

- [x] All six shipped drivers parse and install (`node tools/boot.mjs`, exit 0).
- [x] `module Name;` is enforced against the filename (`CSC0200`); `.drv` without `@Driver` is rejected (`CSC0201`).
- [x] `@Budget(2000000)` is read and enforced; an entry point over budget raises `CSC0400`.
- [x] `tsc --noEmit` and `vite build` pass with the new modules.
- [x] The BIOS POST enumerates sockets and parts, runs a bus link test, and loads `/sys/drivers/<class>/<module>.drv` per part.
- [x] A part with no driver is reported as inert; an empty socket is reported as empty; a driver that fails to compile halts POST.
- [x] A hot-swap carries `@Persist` state (`npm run swap`): 11 cached sectors survive a module replacement with 0 device fetches, and stripping `@Persist` from the same build loses them.
- [x] The rig projects onto the board: one motherboard, seven subsystem zones, seven sockets, six seated parts, one visibly empty bay, a bus stub from every socket.
- [x] The POST log is the boot screen's content, in the BIOS's order.

### The numbers, from the boot harness

| Beat | Workload | Stock | Fixed |
| --- | --- | --- | --- |
| Desktop | 3,000-triangle frame | 23.7 FPS, GPU 16.4%, 3,000 commands | 60.0 FPS (vblank cap), GPU 92.5%, 47 commands |
| Port scan | 65,536 probes, 500 ms deadline | 771 ms, payload share 6.2%, 65,536 commands | 97 ms, payload share 49.8%, 8,192 commands |
| Dictionary | 4 GiB table, 2,000,000 probes (sampled 256) | 4.6 h, cache efficiency 0%, 262,144 byte reads | 5.0 min, cache efficiency 48.4%, 264 sector fetches |

The model is **calibrated to the story's readouts**, not measured from silicon: 130 MHz, 450-cycle arbitration, 64-cycle command word, 1,000-cycle interrupt, 300-cycle triangle. That calibration is a decision recorded here, not a physical fact.

### Steps

- [x] **1.1 Front end** — lexer, parser, AST, `CSC####` diagnostics, `module`/attribute grammar.
- [x] **1.2 Runtime** — values, scopes, control flow, 64-bit ints, per-entry-point budget, module installation.
- [x] **1.3 Devices** — capability pins, command costs, deterministic sector contents, telemetry the profiler can read.
- [x] **1.4 BIOS** — POST, bus link test, option ROM loading, rejection of a part whose driver will not compile.
- [ ] **1.5 Boot sequence** — BIOS prints the hand-off; there is no kernel to hand off to yet, so the sequence stops there.
- [x] **1.6 Hot-swap** — `ModuleHost.install` carries `@Persist` state across a replacement; `npm run swap` proves it and runs a control without `@Persist` that must start cold.
- [x] **1.7 The board in 3D** — `rigScene` projects the rig onto the scene grammar (rig → plate, subsystem → zone, socket → bay, part → card, capability → pin) and the POST log is drawn on the boot screen. The boot harness asserts the projection on every run, and the board has been read on screen: the frame fits the board, each bay carries its designator, part and driver state, and the empty audio bay reads `SND1 EMPTY`. The machine is drawn as a salvage bench rather than a flat board: the plate lies on a steel tray, the parts stand up out of their sockets, and the camera is a three-quarter view framed on the machine's own points.
- [ ] **1.8 The authoring loop** — edit a driver, recompile, hot-swap, re-measure, without reloading. **Not started**; it belongs with the IDE in phase 2, but the runtime already supports it.
- [ ] **1.9 The machine moves to C#** — port the rig, devices, bus, BIOS and CScript runtime out of `web/src` into C# projects, have the ASP.NET host own the machine, and reduce the web app to a client that renders state. Required before phase 2: a C# kernel cannot sit on a TypeScript simulator. **Not started.**

### Out of scope for phase 1

The kernel, the shell, apps, pages and any story. A phase 1 machine boots to a hand-off line and stops.

## Phase 2 — the OS

**Goal:** GHOSTRIG itself. A kernel that owns the clock and the module loader, a startup path, a shell and terminal, and the CScript IDE — with the hardware load-bearing: every system call that touches a device goes through that device's driver.

- [ ] 2.1 Kernel: scheduler and step clock, system calls, module loading, panic screen.
- [ ] 2.2 Startup: `/boot/kernel`, mounts (`/sys`, `/fs`), init, first prompt.
- [ ] 2.3 Shell and terminal: `ls`, `cat`, `run`, `profile`, `drivers`, `mount`. `cat` reads through `StorageController`, so the stock storage driver makes it visibly slow — the OS is where the flaw starts to hurt.
- [ ] 2.4 CScript IDE: Monaco over the real compiler, `CSC####` diagnostics, step meter, pause clock, compile-and-hot-swap.
- [ ] 2.5 Rig naming: first-run prompt, stored, threaded through "My Rig" labels.
- [ ] 2.6 Debugging: breakpoints as probe pads, stack frames as lit traces (later in the phase).

**Done test:** boot to a shell prompt in the browser, `cat` a file, run a driver, edit it in the IDE, hot-swap it, and watch the profiler number change without a reload.

**Roadmap:** [`roadmaps/phase2-os.md`](roadmaps/phase2-os.md) — written, and open for discussion before any of it is built. It records what phase 1 leaves in place, the rule that every syscall touching a device goes through that part's driver, the sub-phases with their acceptance tests, and the seven decisions that change the shape of the code.

## Phase 3 — the libraries

The `Std.*` surface apps and pages compile against. Only what an app in phase 4 actually calls gets built.

- [ ] `Std.Text` (format, parse, diff), `Std.Math`, `Std.Collections` (list, map, ring), `Std.IO` (files through the storage driver), `Std.Net` (sockets through the NIC driver), `Std.Time` (app-level, not available to drivers).

**Done test:** the Act I apps are written entirely against the shipped standard library — no app reaches into `Hardware` directly except the profiler.

## Phase 4 — the applications

- [ ] Profiler (the readout the story quotes), Port Sniffer, dictionary cracker, file/FTP browser, cross-reference sheet.

**Done test:** each app runs from the shell and its numbers match the boot harness for the same workload.

## Phase 5 — the pages and the net

- [ ] `.cform` pages, the DNS resolver, `verbena-and-rust.ny56`, the browser, the Portal.

**Done test:** resolving a hostname goes through the resolver, and a page renders from content, not from a table in the client.

## Phase 6 — the story

- [ ] Acts I–IV, the QBN storylets, dialogue, the seven endings, faction reputation, the shop.

**Done test:** Act I plays end to end on the phase 2–5 machine, with no beat that requires a system the machine does not have.

## Superseded plans

Sections 3–10 of the previous roadmap are folded into the phases above and are no longer tracked separately:

| Old section | Now |
| --- | --- |
| 3. Socket map and IC labelling | 1.7 (the board in 3D) |
| 4. A `.drv` reader spike | 1.1 — done differently: a real front end and runtime, not a projection onto Roslyn's model |
| 5. Rig naming | 2.5 |
| 6. Editing (IDE minimum) | 2.4 |
| 7. Debugging on the board | 2.6 |
| 8. Real cost accounting | 1.3 — the device model is the accounting |
| 9. Workspace breadth | Dropped |
| 10. The CScript bridge | Dropped — CScript is the machine's language, not a bridge to it |

The Act I beat sheet and the v1 slice in [`spec-reconciled.md`](spec-reconciled.md) §4 are unchanged. **v1 is still Act I**; only the order in which it gets built has changed.

## Blocked, not deferred

- **Docs 1–5, Doc 7 and *Hacker_Story* are not in this repository.** Every claim inherited from them lives in `spec-reconciled.md`; re-verification needs the source files.
- **No .NET SDK in this workspace.** The C# server and the Roslyn analysis cannot be built or run here. That is why the machine's runtime is TypeScript in `web/`: it is the only half of the project that can be executed and verified in this environment.
- **The Doc 7 §13 implementation.** It does not exist in this repository. What is here now is an independent front end and interpreter for the same language, built to the contract in §8.4–§8.7 — not a port of that implementation.

## Explicit non-goals

- Replacing Visual Studio or Rider for everyday C# work. `src/GhostRig.Analysis` remains a read-only semantic explorer.
- A second, separate language. CScript is the machine's language; the C# explorer stays as the analysis demo it already is.
- Decorative 3D. The board is a diagram with a consistent physical grammar.
