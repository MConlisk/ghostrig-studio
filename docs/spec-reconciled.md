# Specification reconciliation

The GHOSTRIG documents were written at different times and disagree in places. This file is the single source of truth for implementation: each contradiction is resolved here with the decision, the reasoning, and the exact place in the source documents that must be corrected. Decisions taken **27 November 2026**; revised the same day when the narrative and the CScript specification arrived.

**Precedence, in order.**

1. **The narrative** (*Hacker_Story*) is authoritative wherever it contradicts a story reference in another document.
2. **The CScript specification** (*CScript architecture*, Doc 7) is authoritative on language, runtime and library contract.
3. **This file** resolves everything else.
4. Where two names disagree and neither rule above settles it, **the name used in more places wins.**

Nothing in the running application has been changed to match this document. [§5](#5-what-this-means-for-the-existing-code) says what carries forward and what is scaffolding.

## 1. Naming authority

This section exists because the same things are called different names across documents. These are the correct spellings.

| Thing | Correct | Wrong / retired |
| --- | --- | --- |
| The in-game operating system — kernel, userland, IDE, Portal | **GHOSTRIG** | "AetherOS" (story, 2 uses), "GhostRig OS", any other spelling |
| The player's machine, i.e. the physical board | **set by the player at first start**; "My Rig" is the panel label and the fallback before naming | Using "My Rig" as the machine's proper name |
| The player character | **Kael** | — |
| Kael's sister | **Wren** | — |
| Data broker, Act I contact | **Rook** | — |
| Crimson Lotus lieutenant | **Vex** | — |
| Iron Syndicate enforcer | **Silas** | — |
| FCCHO special agent | **Special Agent Vance** | — |
| Aegis regional head | **Director Marcus Vance** — *no relation to the agent; the story states this explicitly* | — |
| The freight corporation | **Aegis Logistics** | — |
| Wren's intake designation | **BIO-ASSET-09 (UN-AUGMENTED / VIABLE)** | — |
| The facility | **Pier 44, Sub-Level B** (Battery Park) | — |
| The shop and its host | **Verbena & Rust**, `verbena-and-rust.ny56` | — |
| Wren's account | `v.chen` | — |

**GHOSTRIG is the OS, not the rig.** The story's Act I line is the definition: *"Your terminal runs GHOSTRIG—a bare-metal environment where every application and hardware driver communicates with your rig's components via raw CScript command queues."* Every UI label that currently says "My Rig" is either the player's rig name or the hardware panel; the OS name appears in boot, kernel panics and profiler headers.

## 2. The documents

| # | Title | Status |
| --- | --- | --- |
| 1 | Game Description & Product Vision | Supplied. |
| 2 | Design Philosophy & Engineering Consistencies | Supplied. |
| 3 | Kernel Architecture & Runtime Specification | Supplied. |
| 4 | Dialog & Event-Driven Narrative Architecture | Supplied. |
| 5 | Content Architecture & World Data Specification | Supplied. |
| 6 | — | **Still outstanding.** See §8. |
| 7 | CScript Language Specification — *"Document 7 of 7 — Language, Runtime Contract & Standard Library"* | Supplied 27 Nov 2026. Authoritative on language and runtime. |
| — | *Hacker_Story* (Acts I–IV, seven endings) | Supplied 27 Nov 2026. Authoritative on narrative. |

Doc 7's own appendix cross-references Docs 1, 2, 3 and 5, and never Doc 4 or 6 — the numbering was already loose before it reached us.

## 3. Decision record

### 3.1 The board and the IDE are both load-bearing

**Corrected.** An earlier revision of this file recorded that the hardware layer would *replace* method rewriting — that players would swap ICs instead of editing drivers. The narrative refutes it: in every act, the player opens the CScript IDE, reads a driver, fixes a command-protocol flaw and hot-swaps. The mechanical loop of the game is:

> hear the symptom → open the profiler → open the IDE → read the driver → fix the batching / mode / cache → compile → hot-swap → **hear the room change**.

So the two verbs do different jobs and neither replaces the other:

| Verb | Changes | Where it is taught |
| --- | --- | --- |
| **Seat a component** | Capability: which commands exist, how wide, how many in flight | My Rig / hardware bay |
| **Edit a driver** | Efficiency: how those commands are structured | CScript IDE |

**The flaw travels with the part.** This is the load-bearing discovery in the story, and it should become a design rule: every purchase is *also* a new bug. The OptiLink NIC arrives with a driver that queues single DMA descriptors; the Cryo-NVMe array arrives with `NVMeQueue` uncoalesced; the QuantumBus controller arrives with unbatched bus reads. Buying power never removes work — it relocates it. A player who upgrades and does not open the IDE gets a louder, faster, hotter machine.

Consequences: the board is a *capability* view and the IDE is an *efficiency* view, and the profiler is the bridge between them. Hardware must be able to advertise its surfaces (`MaxBatch`, `RingSize`, `BufferFrames`, `MaxDrawBatch`, `CoalesceCap`) so the IDE can show what the seated part can actually do. A swap must be power-down-and-seat, not hot-plug.

### 3.2 File formats

**Confirmed.** `.drv` drivers, `.csc` applications and libraries, `.cform` pages. Doc 7 §2 fixes the kind by extension and adds the fourth kind, `@Test` suites (`.csc` with `@Test`).

The story names driver files with `.cs` throughout (`NetCardDriver.cs`, `StorageController.cs`, `BusController.cs`, `NVMeQueue.cs`, …). This is prose written before the format rule was fixed and is corrected by §6 below. The shipped content uses `.drv` at `/sys/drivers/<class>/`.

### 3.3 CScript

**Settled by Doc 7; the earlier "provisional" notes are dead.** The language is C#-family, statically typed, with `var`; top-level declarations are public by default; `@App` / `@Driver` / `@Page` / `@Test` module attributes declare kind; `module Name;` must match the filename; `int` is 64-bit wrapping; `float` is binary64 under strict determinism; timed operations are `async` and `await`-able, and **drivers are synchronous and cannot `await`**.

That last rule is the one that shapes the whole game: a driver cannot sleep, spawn, open a file or read a clock. It can only structure commands. Every flaw in the story is therefore a structural flaw by construction, which is exactly the property Design Philosophy §2 demands.

### 3.4 Two clocks, and what pausing means

**Refined.** Doc 7 §8.3 and §14.3 are explicit: the debugger does **not** pause the simulation clock; the IDE's *pause game clock* control does, and that is what the story uses every time Kael reads a driver.

| Control | Pauses sim clock | Rationale |
| --- | --- | --- |
| CScript IDE "pause game clock" | Yes | The story's reading loop; also the only unhurried place to think |
| Debugger / breakpoints | No | Doc 7 §14.3; the Portal is for unhurried debugging |
| Pause menu, outside a live trace | Yes | — |
| Pause menu, trace or payload upload armed | **Locked** | Proposed, not story-confirmed; see §8 |

The trace clock is a *diegetic* countdown (Act IV: "Vance's trace clock ticking down"), so it runs on the sim clock and cannot be paused while armed. This remains the one inference in this section that the documents do not settle.

### 3.5 v1 is Act I

**Rewritten from the story.** The slice is Act I, and Act I turns out to be better specified than the earlier guess: it contains no component purchase at all. Three driver fixes, one crack, one intrusion.

See [§4](#4-the-v1-slice) for the beat sheet.

### 3.6 The bytecode VM stands

**Reversed, for the record.** An earlier revision recommended interpreting CScript from source and deferring the bytecode compiler, instruction-boundary hot-swap and copy-on-write snapshots. Doc 7 specifies all three as implemented design: one step per bytecode instruction (§8.4), hot-swap at the next instruction boundary between events with `@Persist` carry-over (§8.7), and a copy-on-write snapshot of heap and module globals before every event (§8.6).

The reasoning behind the earlier recommendation — that determinism makes replay cheaper than snapshots — is still true as an engineering observation, but it is not ours to make: the step meter, the per-event budget table (§8.5) and the rollback guarantee are observable, documented behaviour, and a player reading `Compiler.Disassemble` sees instruction costs. **The contract is fixed. Only the implementation order is open** (§8).

### 3.7 The language boundary

**Settled 27 November 2026, and this is the rule the implementation answers to.** The host machine and everything that keeps the player's frame rate is C#. The in-game languages are deliberately narrow, and each owns exactly one layer.

| Layer | Language | Why it is there |
| --- | --- | --- |
| Rig, devices, bus, BIOS, kernel, syscalls, terminal, shell, module loader, profiler, libraries | **C#** | It is the engine. It has to run at the player's frame rate no matter how badly the in-game rig is performing, so it cannot share a thread or a runtime with the renderer's workload. |
| In-game applications (their logic) | **CScript** | The player reads and fixes this. It is metered, deterministic, synchronous, and has no clock, sleep or I/O. |
| In-game front end (UI, video playback) | **Cforms** (`.cform`) | The presentation half of an in-game app, kept out of the logic so a layout change is not a rebuild of the logic. |
| Drivers | **CScript**, mostly declarations | A driver declares the part's entry points and capabilities, and carries the few library-level functions whose inefficiency the player is meant to find and rewrite. |

The consequence that matters for scheduling work: **the machine is not a browser program.** Phase 2 cannot have a C# kernel sitting on a TypeScript simulator; the machine has to be hosted where C# is, and the web app becomes a client that renders state and sends commands. That move is roadmap item 1.9, and it comes before the kernel.

Two things this rule deliberately does *not* settle: whether the in-game compiler keeps its own grammar (`module Name;`, `@Driver`, `CSC####`) or becomes a C# subset fronted by Roslyn; and whether the C# machine runs in the ASP.NET host or compiled to WASM in a worker. Both are in §8.

## 4. The v1 slice

Act I, played in Bare-Metal. One zone, one shop, one intrusion.

| # | Beat | Player verb | Measured symptom | Fix |
| --- | --- | --- | --- | --- |
| 1 | Cold open: the apartment is loud | Listen, open the profiler | Desktop at 24 FPS, GPU at 15%, CPU pinned | `LegacyGpuDriver.drv`: `DrawSingle` per polygon → `Draw(triangleBatch)` |
| 2 | Rook's call, the receipt | Read; freeze-frame the hash | — | — |
| 3 | Port Sniffer against the shop | Run a scan | 31% command efficiency; *"excessive single-packet interrupts"*; scan too slow to avoid heuristic flags | `NetCardDriver.drv`: `SendPacket` per message → `SendPacketBatch` chunks of `Hardware.MaxBatch` |
| 4 | The hash | Crack with a 4 GB dictionary | Disk thrashing, cache efficiency 0%, four-hour estimate | `StorageController.drv`: `TransferMode.CPU` → `DMA`; per-byte `Read` loop → one block read; stop flushing the sector cache every read; attach an LRU |
| 5 | The FTP intrusion | Browse `/root_archive`, pull CSV and ledger | — | — |
| 6 | Calc cross-reference | Compare freight weights to billing totals | — | — |
| 7 | The reveal | Read the manifest line | `BIO-ASSET-09 (UN-AUGMENTED / VIABLE)`, Pier 44, 11:42 PM | — |
| 8 | Hook | Vex's call arrives | — | — |

**The fail state is already written.** Beat 3 carries its own failure: probe slowly and *"the target firewall's behavioral heuristics will flag your slow, sequential probes as an anomaly and drop your connection."* That is a graded consequence that forces the NIC fix without a death screen, and it needs no invention. The thermal cascade ending is Act IV only and does not belong in the slice.

**Costs and budgets** come from Doc 7 §8.4–§8.5: a driver entry point gets 500,000 steps by default, 2,000,000 with `@Budget`. The Act I fixes must be measurable inside that envelope, which is the acceptance test for the slice: *a correct driver completes the scan; the stock driver does not.*

**Cut from the slice:** Acts II–IV, the three modes, the QBN storylet engine, CS-Vault (except as a menu entry that says "not yet"), kompromat, faction reputation, six of seven endings, and every component purchase. The interface can show the hardware bay locked with a reason, so the direction is legible without shipping it.

**Retained because it is load-bearing:** DNS and the single zone. `verbena-and-rust.ny56` → `10.56.14.88` must resolve through the resolver, not a table, or Design Philosophy §3 is broken on the first screen.

## 5. What this means for the existing code

The current application is a *code* explorer: namespace → motherboard, class → card, method → IC, field → component. The game board is a *rig* explorer: rig → chassis, subsystem → socket, component → seated part, capability → pin, command → trace. The grammar is re-targeted; the renderer is not rewritten.

| Asset | Fate |
| --- | --- |
| `web/src/scene.ts` — layout, physical grammar, chamfered routing | Carries forward. Sockets and seating are the same maths as PCI slots and cards. |
| `web/src/Scene3D.tsx` — extrusion, orbit, picking, pulses | Carries forward almost unchanged. |
| `AtlasTree`, `Inspector` | Carry forward as the rig tree and pin inspector. |
| `CodePane` (Monaco) | **Now load-bearing**: it becomes the CScript IDE, the place the whole game happens. |
| `GhostRig.Analysis` (Roslyn, MSBuild, `TypeScanner`, `BoardBuilder`, `NetlistBuilder`) | Scaffolding for the *analysis* rules. Roslyn cannot parse `module Name;` or `@Driver` — Doc 7 §14.1 defines its own `CSC####` diagnostics and compiler. Useful for proving the grammar; not the game's front end. |
| `/api/*` | Shape survives; a board becomes a rig, an atlas becomes a socket map, a netlist becomes a command queue. |

## 6. Corrections to the source documents

| Document | Section | Currently says | Corrected to |
| --- | --- | --- | --- |
| Story, all acts | driver filenames | `NetCardDriver.cs`, `StorageController.cs`, `LegacyGPUDriver.cs`, `OptiLinkDriver.cs`, `AudioMixerDriver.cs`, `CryptoDriver.cs`, `ProxyRouterDriver.cs`, `BusController.cs`, `NVMeQueue.cs` | `.drv` throughout, under `/sys/drivers/<class>/` |
| Story, Act II §2 and Act III §1 | OS name | "AetherOS" | GHOSTRIG |
| Story, throughout | the machine | "My Rig" as its name | Player-named rig; "My Rig" is the panel label only |
| Doc 2 §1 | drivers path | `.cs` (as supplied) | `.drv` — Doc 7's appendix already assumes this |
| Doc 3 §1 | driver table | `.cs` | `.drv` |
| Doc 3 §2.1 | compilation | compile to bytecode, hot-swap a module pointer | Confirmed by Doc 7 §8.7; keep — the earlier plan to defer the VM is withdrawn |
| Doc 3 §2.2 | rollback | copy-on-write snapshots | Confirmed by Doc 7 §8.6; keep |
| Doc 3 §3.1 | driver interface in C# | `public enum DriverCommand` | C#-shaped style; Doc 7 §11 is the authoritative contract |
| Doc 3 §4 | Hardware Bay | slot list inside My Rig | The bay is the board; the slot list is its data model |
| Doc 1 §3 / Doc 5 §5 | code-diff patches, driver synthesis | Silicon & Bus ships structured patches | Still deferred, but *unblocked*: Doc 7 §13.4 ships `Std.Text.Diff` for exactly this |
| Doc 5 §2.2 flaw catalogue | flaws | — | Doc 7 §11 adds device-side detectors the story depends on: sector-cache flushes, key-schedule re-expansion, uncoalesced descriptors |

Everything else stands. In particular: the ban on artificial timers in drivers, the structural-flaw catalogue, `cycles = steps × 1000 / ipc_milli`, and `DriverStats` telemetry are unchanged and are the design.

## 7. What this repository does next

**Revised 27 November 2026: the machine is built before the story.** The order is now hardware → OS → libraries → apps → pages → story, and [`roadmap.md`](roadmap.md) is authoritative for it.

1. **The machine.** A CScript front end and runtime, a simulated rig with a real cycle model, and a BIOS/boot sequence. Phase 1.
2. **The OS.** Kernel, startup, shell, terminal and the CScript IDE — with system calls routed through the drivers. Phase 2.
3. **Libraries, apps, pages, story**, in that order.

§3.5's v1 slice is unchanged: v1 is still Act I. Only the order in which it gets built has changed.

## 8. Open questions

- **Document 6.** Doc 7 is titled "Document 7 of 7" yet is itself the CScript language reference. Is it the document previously called 6, or is a separate, shorter reference still outstanding?
- **Does the M2/M2b implementation exist?** Doc 7 §13 states the language, compiler, VM and standard library are implemented, and points at `src/Ghostrig.CScript/Stdlib/Std.*.csd` and a root `ROADMAP.md`. Neither is in this repository, which has `src/GhostRig.Analysis`, `src/GhostRig.Cli`, `src/GhostRig.Server` and `web`. If that implementation lives elsewhere, the slice should be built against it rather than against Roslyn.
- **Implementation order for the VM.** The bytecode contract is fixed; is a tree-walking interpreter acceptable as an interim runner *provided* it reproduces per-instruction step counts and instruction-boundary hot-swap, or should the bytecode path be built first?
- **In-game compiler front end.** Does CScript keep its own grammar and `CSC####` diagnostics (today's TypeScript lexer and parser), or does it become a C# subset so the Roslyn front end already in this repository can produce the diagnostics? The step meter, instruction-boundary hot-swap and `@Persist` snapshots are the mechanics either way, and Roslyn provides none of them — so the VM is ours regardless. What is open is only who parses.
- **Where the C# machine runs.** In the ASP.NET host with the browser as a client (headless `dotnet run` gates, one authoritative machine), or compiled to WASM in a Web Worker so the game is client-only. Both keep the renderer's thread free; they differ in deployment and in how much of the existing host is reused.
- **Pause lock during a live trace.** Proposed, not story-confirmed. Act IV's trace clock suggests it; nothing else does.
- **Chassis topology.** The story's bay is power-down, slot-in, reboot — so a backplane with modules rather than one flat PCB. Confirm before the socket map is drawn.
- **Two Vances.** Recorded as intentional ("no relation"). Flagging only because readers will assume otherwise.
- **Doc 4 storylets.** Its action signatures still need reconciling with Act I's actual verbs (scan, crack, fix-and-swap, browse, cross-reference), which the story now fixes.

## 9. Provenance

Docs 1–5 supplied as PDFs on 27 November 2026. Doc 7 (*CScript architecture*) and *Hacker_Story* supplied 27 November 2026. All clearances above cite the supplied text; where this file goes beyond the documents — the pause lock, the backplane, the "flaw travels with the part" rule as a standing design rule — it is marked as proposed.
