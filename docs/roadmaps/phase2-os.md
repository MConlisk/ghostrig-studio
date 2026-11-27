# Phase 2 — the OS

**Status:** roadmap for discussion. Nothing in this phase is built yet.

**Goal:** GHOSTRIG. A kernel that owns the clock and the module loader, a startup path that reaches a prompt, a shell and terminal that read the volume through the seated storage part, and the CScript IDE — with the hardware load-bearing. Every system call that touches a device goes through that device's driver, and a driver that is wrong is wrong *in the OS*, not in a mock the OS keeps beside it.

**Language:** the kernel and everything it runs — scheduler, syscalls, terminal, shell, module loader, libraries — is **C#**. CScript is the in-game language, not the OS's language, and Cforms is the in-game front end. The boundary is recorded in `spec-reconciled.md` §3.7.

**Why this phase exists:** phase 1 ends at `HANDOFF /boot/kernel — not installed`. The machine proves its parts answer and its drivers compile, and then stops. Every symptom in the story is an *experience* of the machine running — a desktop at 24 FPS, a scan that is too slow to beat the firewall, a crack that takes four hours. None of those can be heard until something is running on the rig to hear them through. That something is this phase.

---

## Where the machine stands (what phase 2 starts from)

Not a blank page. The pieces below exist and are the floor this phase stands on.

| Piece | Where | What it already does |
| --- | --- | --- |
| Boot | `web/src/hw/bios.ts` | Enumerates sockets, proves each part on the bus, loads `/sys/drivers/<class>/<module>.drv`, compiles it, refuses to boot on an error, and ends with a hand-off line. Returns `installed`, `halted`, `parts`. |
| Module host | `web/src/cscript/module.ts` | `install(source, path)` compiles and **hot-swaps with `@Persist` carry-over**; `invoke(module, entry, args)`; `snapshot`; `uninstall`. |
| Interpreter | `web/src/cscript/interpreter.ts` | Metered execution, `budgetFor(entry)` (500,000 steps, 2,000,000 with `@Budget`), persistent globals, host-object boundary. |
| Hardware seam | `web/src/hw/hardware.ts` | `Hardware.*` commands over `GpuDevice`, `NetDevice`, `StorageDevice`. No clock, no sleep, no file access, no escape hatch. |
| Devices | `web/src/hw/devices.ts` | Cycle models for GPU, NIC and storage, including the sector cache, the transfer mode and the flush cost. `byteAt(offset)` synthesises the volume's bytes. |
| Harnesses | `web/tools/boot.mjs`, `web/tools/swap.mjs` | Headless gates that already print measured numbers and exit non-zero on a wrong result. |
| UI | `web/src/App.tsx` | One page, modes `rig` / `rack` / `card` / `die`; `BootScreen` renders the POST log; `CodePane` is read-only Monaco. |

What does **not** exist: a kernel, a filesystem, a clock the system owns, a terminal, an editable editor, and any notion of a running program beyond one budgeted entry-point call.

**And every row in that table is TypeScript inside the browser today.** That is the caveat which sets the order of work: a C# kernel cannot sit on a TypeScript simulator, and an OS that shares the renderer's thread is exactly what the frame-rate rule forbids. **1.9, the move of the machine to C#, is a prerequisite for 2.1** — not a parallel track and not a later cleanup. The port is roughly 1,100 lines of rig/devices/BIOS plus 2,000 lines of CScript runtime, all of it already free of DOM and three.js dependencies, and the C# solution builds clean on the installed SDK (9.0.321).

---

## The rule this phase has to keep

> A system call that touches a device goes *through that device's driver*.

The failure mode this phase must not fall into is an OS that quietly works without the hardware: a `cat` that reads a JavaScript string, a `run` that calls the interpreter directly, a mount that is a `Map` of paths to constants. Those would make the shell a demo of the shell.

The test is mechanical, and it belongs in the harness: **unseat the storage part and `cat` must fail from the driver boundary** — a `Hardware.*` error naming the missing part — not silently succeed, and not fall back to host data. Likewise `run` on a socket with no driver must fail the way the BIOS already fails it.

---

## 2.1 Kernel — not started

The kernel is the first program the machine runs. It owns the clock, the module loader and the event loop; the BIOS hands control to it and stops being involved.

- [ ] **A bootable module.** `content/os/kernel.csc` (or `.drv` — see decision 1), loaded from `/boot/kernel` by the hand-off instead of the current string. `boot()` installs it and calls its entry point; `handoff` reports `ok` or the kernel's refusal.
- [ ] **The clock.** A `Clock` host object that only the kernel can read: monotonic sim time, a tick, and a step-per-tick rate. Drivers keep the existing ban — they cannot read a clock, because a driver that can sleep can dodge every structural flaw the game is built on.
- [ ] **The event loop.** A deterministic queue of events; one event is one budgeted invocation of one installed module's entry point, plus the syscalls it makes. Ordering is fixed, so a run replays identically.
- [ ] **System calls.** The narrow surface the OS offers programs: at least `Sys.Open`, `Sys.Read`, `Sys.Write`, `Sys.Close`, `Sys.Run`, `Sys.Exit`, `Sys.Spawn`/`Sys.Yield` (name them against Doc 7 §11 before writing them). Each one that touches a device resolves the *seated part*, then calls that part's installed driver entry point — never `Hardware.*` directly.
- [ ] **The module loader.** Load a `.drv` from `/sys/drivers/…` at boot and on demand; install it through `ModuleHost`; surface `CSC####` diagnostics with file and line; refuse to replace a working module with a broken one.
- [ ] **Budget enforcement.** The interpreter already meters steps. The kernel decides what happens at overrun: the event is killed, the module is named, and the machine reports it rather than hanging.
- [ ] **Panic screen.** A halted kernel prints: the event, the module and line, the step count against the budget, and the last syscall. The rig view marks the responsible part with a fault LED — the same grammar POST already uses.

**Acceptance:** a headless `npm run os` boots the kernel, runs its init event, and prints a prompt line; a deliberately overrunning module is caught by the kernel and reported with its name and line.

## 2.2 Startup — not started

- [ ] **Hand-off.** `boot()` stops printing `not installed` and names the kernel it started. The POST panel's last line becomes the kernel's first.
- [ ] **Mounts.** `/sys` (the driver tree and the socket map, read-only), `/fs` (the volume on the storage part), `/dev` (the seated parts as nodes). The mount table is kernel state, and every read below it goes through the storage driver.
- [ ] **Init.** The kernel's first event brings up the mounts, installs the drivers named by the BIOS report, and starts the shell. If a mount fails, the machine boots to a repair prompt rather than panicking — a missing volume is a fact the player can see and fix.
- [ ] **First prompt.** The terminal takes over the screen the boot log was using, with the log still above it in scrollback.

**Acceptance:** boot reaches `ghostrig:/#` in the browser; `mount` lists the three mounts and the part each one resolves through.

## 2.3 Shell and terminal — not started

The OS is where the flaw starts to hurt, and this is the phase's demonstration: **`cat` is slow because the stock storage driver is slow.**

- [ ] **Terminal.** A real terminal surface in the page: scrollback, input line, cursor, history, and the POST log preserved above it. It is a view over the kernel's console device, not a `console.log` in the UI.
- [ ] **Commands.** `ls`, `cat`, `run <module> [entry]`, `profile <module> <entry>`, `drivers`, `mount`, `help`, `reboot`. Each is a program the shell runs through the kernel, not a switch in the React component.
- [ ] **`cat` through the driver.** Reading a file issues the driver's block reads; the stock `StorageController` flushes the sector cache per read and moves bytes one at a time, so a 4 KB file is visibly slow and the fetch count is visible. The fixed driver makes the same command fast. This is the first place the player *feels* a driver, before the IDE.
- [ ] **`profile`.** Runs an entry point and prints steps, cycles, and the device counters — the numbers the story quotes (24 FPS, 31% efficiency) come from here, not from a constant.
- [ ] **`drivers`.** Seated part, model, ROM path, entry points, budget and last install result, straight from the BIOS report plus the module host.
- [ ] **Honest errors.** A missing file is the driver's read failure with its code; a module that will not compile prints its `CSC####` and line; a command that needs a part that is not seated says which socket is empty.
- [ ] **Input parsing.** A small, honest command grammar with quoting, `--flag`, and pipelines only if a command in this phase needs one. No hidden operators the plot will want later and the shell cannot do.

**Acceptance:** in the browser, `cat /etc/motd` takes a visible beat on the stock driver and is instant after the fix, with the sector fetch count printed by `profile` changing from hundreds to a handful.

## 2.4 CScript IDE — not started

`CodePane` is read-only Monaco today. The IDE is the place the whole game happens, so this is the phase's centre of gravity.

- [ ] **Editable.** Monaco opens a file from `/sys/drivers/…` for editing, with the CScript grammar highlighting the same tokens the lexer accepts.
- [ ] **Compile on the real compiler.** `compileModule` runs in the browser over the editor buffer. `CSC####` diagnostics appear inline with file and line, matching what the BIOS prints for the same error.
- [ ] **Step meter.** Run the entry point and show steps against `@Budget`, plus the device counters, updating per run.
- [ ] **Pause the game clock.** The IDE's own control; the debugger does not pause the sim clock (Doc 7 §8.3, §14.3). Drivers still cannot read it.
- [ ] **Compile and hot-swap.** Installing a new build keeps `@Persist` state: the storage driver's warmed cache survives the swap, so the player's fix shows up in the next `cat` without a reload and without losing the cache that made it fast.
- [ ] **Save.** Writing an edited driver back to `/sys/drivers/…` through the storage driver, so a fix survives a reboot of the sim.

**Acceptance:** edit `StorageController.drv` in the browser, compile, swap, `cat` again, and watch the number change in the terminal with no page reload.

## 2.5 Rig naming — not started

- [ ] First-run prompt for the rig's name, stored on the volume (not in `localStorage`), read by the board silk, the window title and the boot banner. `MY RIG` becomes the panel label only, per the reconciliation.

**Acceptance:** name the rig `HALF-LIGHT`, reboot the sim, and the name is still on the board.

## 2.6 Debugging — later in the phase

- [ ] Breakpoints as probe pads on the board; the program stops at the line the pad sits on.
- [ ] Stack frames as lit traces, so a call chain reads as a path across the board.
- [ ] No clock pause from the debugger (see 2.4).

---

## How this gets checked

New gate, same shape as the existing two:

```
cd web && npm run os
```

- exit 0: the kernel boots, mounts, `cat` reads a file through the stock driver and reports its sector fetches, a hot-swap installs a fixed driver, the second `cat` is measurably faster, and a deliberately overrunning module is caught with its name and line.
- exit 1: any of those is wrong, the kernel panics without a report, or the numbers do not move.

Existing gates must keep passing: `npm run build`, `npm run boot`, `npm run swap`.

Human checks, which are the ones that matter:

- [ ] Boot to a prompt in the browser, `cat` a file, `run` a driver, edit it in the IDE, hot-swap, and watch the profiler number change without a reload. (This is the phase's stated done test.)
- [ ] Unseat the storage part and confirm `cat` fails at the driver boundary rather than quietly working.

---

## Decisions and settled calls

Each of these changes the shape of the code. Where you have already ruled, it is recorded as settled; the rest carry my recommendation and need your call before 2.1.

1. **Settled: the kernel is C#, not CScript.** The scripting language exists for in-game application logic; putting the kernel in it would make the machine's own performance depend on the interpreted path, which is the opposite of the frame-rate rule. What is still open is *where* the C# machine runs — in the ASP.NET host with the browser as a client, or compiled to WASM in a Web Worker — and that is settled with 1.9, not here.
2. **What is a filesystem, given `StorageDevice` is a cycle model?**
   `byteAt()` today synthesises bytes; there is no block store. *Recommend a real in-memory block device of the 4 GiB volume's first N sectors, with a tiny read-only filesystem image built at boot* (superblock, inode table, data blocks), so a read is genuinely sectors through the driver and the fetch counts are real. Costs a day; makes every later number honest.
3. **What is the tick?**
   *Recommend one event per tick, and a tick is a scheduler step, not a wall-clock millisecond.* Sim time advances by the modelled cycles of the commands issued, which is the same unit the profiler already uses. Real wall-clock time is a display concern only.
4. **Where does the terminal live?**
   *Recommend the boot screen becomes the machine's console*: the POST log scrolls up into the terminal, same panel, same font, no mode switch. The rig view stays visible beside it.
5. **Is the IDE inside the OS or beside it?**
   *Recommend inside the story, beside the screen.* Kael opens an IDE; the player opens a panel. Same editor component, no fake window manager in phase 2.
6. **Where does the rig name live?**
   *Recommend `/etc/rig.conf` on the volume*, written through the storage driver — it is the first write the OS ever does, which makes it a useful smoke test.
7. **How much of 2.6 ships in phase 2?**
   *Recommend none of it.* Breakpoints are a phase-4 debugging feature wearing a phase-2 badge; the IDE plus the step meter is already the phase's whole surface.

---

## Out of scope

The standard library (phase 3), applications, pages, the net, and any story beat. Phase 2 ends at a prompt, a terminal that can read the volume through the driver, and an editor that can fix that driver and hot-swap it.

The guided-missile risk in this phase is **scope**: a shell is a licence to build a shell language, a terminal is a licence to build a window system, and a kernel is a licence to build a scheduler nobody asked for. The guard is the done test — boot, cat, run, edit, swap, measure — and nothing in this phase that the done test does not touch.
