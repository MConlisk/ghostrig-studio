# Section roadmap — Act I driver content

Section 2 of the [project roadmap](../roadmap.md). Written before the work started, and kept as the record of what was actually checked.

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

## Not checked

- [ ] **Compilation.** No CScript compiler exists in this repository (`src/GhostRig.CScript` is absent). The files have never been parsed by a real front-end.
- [ ] **Execution and budget.** No VM, so `@Budget(2000000)` is asserted, not measured, and the acceptance test — *a correct driver completes the scan; the stock driver does not* — has not been run.
- [ ] **Doc 7 §11 conformance.** The `Hardware` surface and the `TransferMode` / telemetry names are invented within the documented style. If §11 differs, all six files need a mechanical rename pass.
- [ ] **Consumption by the application.** Nothing in `src/` or `web/` reads `content/`; the drivers are inert content until the section 4 spike.

## Done test

The section is done when the fixed driver of each pair compiles and beats its stock counterpart inside the 2,000,000-step budget, in the runtime that ships. Until a runner exists, the honest status is **written, structurally checked, not executed**.
