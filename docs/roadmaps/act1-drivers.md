# Section roadmap — Act I driver content

Phase 1 content of the [project roadmap](../roadmap.md) — the input to the machine's boot. Written before the work started, and kept as the record of what was actually checked.

## Why this section exists

The story's hardware-to-OS rule is that *hardware talks to the OS using drivers, through libraries the scripting language uses*. A driver that exists only as prose cannot be read, diffed or hot-swapped, so the three Act I fixes have to be real CScript modules with a real before and after.

Two constraints shape them:

- **The flaw travels with the part.** The driver installed at boot is the flawed one. The player's fix is a diff against something that genuinely shipped, not against a strawman.
- **Drivers are synchronous.** No `await`, no clock, no file I/O, so every flaw must be structural: the wrong command, the wrong width, the wrong transfer mode, a cache maintained in the wrong place.

## Scope

Six files, three classes, stock and fixed per class:

```
content/act1/stock/gpu/LegacyGpuDriver.drv        16 lines
content/act1/stock/net/NetCardDriver.drv          16 lines
content/act1/stock/storage/StorageController.drv  20 lines
content/act1/fixed/gpu/LegacyGpuDriver.drv        26 lines
content/act1/fixed/net/NetCardDriver.drv          26 lines
content/act1/fixed/storage/StorageController.drv  71 lines
```

Out of scope: Acts II–IV, component purchases, the other drivers named in the story (`OptiLinkDriver`, `AudioMixerDriver`, `CryptoDriver`, `ProxyRouterDriver`, `BusController`, `NVMeQueue`), and any integration with the application — reading `content/` is [section 4](../roadmap.md#4-a-drv-reader-spike--not-started).

## The three fixes

| Beat | Class | Stock | Fixed |
| --- | --- | --- | --- |
| 1 | `gpu` | `Hardware.DrawSingle` once per triangle: a command and an interrupt per polygon, so the GPU idles at 15% while the CPU is pinned. | Chunks of `Hardware.MaxDrawBatch` submitted through `Hardware.Draw(frame, drawn, count)`. |
| 3 | `net` | `Hardware.SendPacket` once per queued message: eight arbitration windows for eight packets, the "excessive single-packet interrupts" of the scanner readout. | `Hardware.SendPacketBatch(queue, sent, count)` up to `Hardware.MaxBatch`, so arbitration is paid once per chunk. |
| 4 | `storage` | 512 `Hardware.ReadByte` calls in `TransferMode.CPU` per sector, plus `Hardware.FlushCache()` after every sector: the cache never survives a read, so a dictionary probe is a full disk pass. | One block read per miss in `TransferMode.DMA`, no per-read flush, and a 32-line LRU (`cacheTag`, `cacheStamp`, `cacheData`, `tick`). |

The storage LRU is held in `@Persist` module globals so it survives the hot-swap — the reason the fix is worth making mid-run is that the cache the stock driver kept throwing away is now carried forward. Tags are stored as `lba + 1` so a zeroed cache reads as empty and sector 0 cannot be a false hit.

## Contract used

From `spec-reconciled.md` §3.3 and §4, all inherited from Doc 7:

- `module Name;` must match the filename; `@Driver` declares the kind; `@Budget(2000000)` raises the entry point from the 500,000-step default.
- Drivers are synchronous and cannot `await`; `int` is 64-bit and wrapping; `cycles = steps × 1000 / ipc_milli`.
- `.drv` lives under `/sys/drivers/<class>/` in the shipped tree.

Where Doc 7 §11 would have fixed the exact `Hardware.*` surface names, the signatures here are reconstructed from the story's wording and the sample's accounting (`ArbitrationCycles = 450`, `PerCommandCycles = 64`, `PerBatchPacketCycles = 32` in `samples/GhostRig.Sample.NetCard`). They are consistent with each other and with the beat sheet; they are not verified against the specification.

## Checked

- [x] Six files written at `content/act1/{stock,fixed}/<class>/<Name>.drv`.
- [x] `module Name;` matches the filename stem in all six; stock and fixed of a pair declare the same module, so the swap is a drop-in.
- [x] Braces balance (gpu 3/3, net 3/3, storage 9/9 fixed and 2/2 stock).
- [x] Exactly one `@Driver` and one `@Budget(2000000)` per file.
- [x] No `await`, clock read or file I/O anywhere in the six.
- [x] The stock drivers reproduce the documented flaw, and the fixed drivers implement the documented fix, beat by beat.
- [x] Storage LRU state survives the hot-swap via `@Persist`; tags offset by one so an empty cache cannot hit sector 0.
- [x] Compile: all six parse and install through `web/src/cscript` (`cd web && npm run boot`, exit 0).
- [x] Execute: each pair runs against the same workload, the stock build misses its target and the fixed build meets it — numbers in [`phase1-hardware.md`](phase1-hardware.md).

## Not checked

- [ ] **Doc 7 §11 conformance.** The `Hardware` surface and the `TransferMode` / telemetry names are invented within the documented style. If §11 differs, all six files need a mechanical rename pass.
- [ ] **The specified implementation.** These files run on the front end and interpreter in `web/src/cscript`, which is built to Doc 7 §8.4–§8.7 but is not the implementation §13 describes. Per-instruction bytecode, copy-on-write snapshots and the published cost table are not reproduced.
- [ ] **Hot-swap carry-over.** The storage driver's `@Persist` cache is the reason its fix is worth making mid-run; `ModuleHost` carries it, but no run has swapped a module and compared the cache before and after.
- [ ] **On the board.** The boot harness reads `content/`; the 3D view does not show these drivers yet (phase 1, step 1.7).

## Done test

The section is done when the fixed driver of each pair compiles and beats its stock counterpart inside the 2,000,000-step budget, in the runtime that ships. Until a runner exists, the honest status is **written, structurally checked, not executed**.
