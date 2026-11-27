# Section roadmap — socket map and IC labelling

Section 3 of the [project roadmap](../roadmap.md). **Draft for discussion.** Nothing below has been built; this file is the plan, and the checklist is empty on purpose.

## Goal

A player should be able to open the rack and find the network card without reading labels: parts sit in labelled subsystem zones, and every card and IC carries a designator that says what it is. That is the visual half of the Act I loop — the profiler says *the NIC is the problem*, and the board has to answer *this one*.

The section changes **`web/src/scene.ts` and `web/src/Scene3D.tsx` only**: layout and presentation. No analysis, API, or interaction change.

## What exists today

- `rackScene` groups types by `project::namespace` and draws one motherboard per group, with cards in a fixed four-per-row grid. Cards are numbered `PCI1…PCI<n>` in sorted order; motherboards are `MB01…`.
- `cardScene` lays methods out as ICs (`U1…`) and state members as discrete parts (`R1`, `C1`, `J1`, … from `SYMBOL_PREFIX`), both numbered by their position in line order.
- Designators are already drawn — `makeLabel` renders them in gold above the title on rack cards, ICs, parts and plates (`Scene3D.tsx` 248–249, 303–306, 489–509) — but they are positional and say nothing about function. `PCI7` could be the NIC, the audio mixer or the crypto helper.
- There is no notion of a subsystem anywhere in the model: `BoardSummary` carries `namespace`, `project`, `kind`, `memberCount`, `faultCount` and nothing functional.

## Plan

### 1. A subsystem taxonomy, in the web layer

`subsystemFor(type: BoardSummary): Subsystem`, a pure function in `scene.ts` with a documented, ordered keyword table over `namespace + "." + name` (lowercased), first match wins:

| Subsystem | Label | Keywords (examples) |
| --- | --- | --- |
| `compute` | CPU | `cpu`, `kernel`, `scheduler`, `thread`, `process`, `vm` |
| `graphics` | GFX | `gpu`, `video`, `draw`, `render`, `frame`, `texture` |
| `network` | NET | `net`, `socket`, `packet`, `nic`, `link`, `route` |
| `storage` | STO | `disk`, `storage`, `block`, `sector`, `nvme`, `file`, `cache` |
| `audio` | SND | `audio`, `mixer`, `sample`, `dac` |
| `io` | IO | `input`, `hid`, `serial`, `bus`, `port` |
| `logic` | LOGIC | fallback for everything else |

Deterministic, no configuration, no new dependency. It runs on the already-loaded `Atlas`, so the C# side stays untouched.

Zero case: every type in `GhostRig.Sample.NetCard` (`Program`, `TransferMode`, `INetDriver`, `PacketDriver`, `NetCardDevice`, `Packet`) matches `net`, so that whole board lands in one `NET` zone. Correct, and worth keeping as a test — the widest card's layout is exercised, the multi-zone packing is not.

### 2. Zones on the motherboard

Extend `Plate` with `zones?: Zone[]`:

```ts
interface Zone { subsystem: Subsystem; label: string; x: number; y: number; w: number; h: number; }
```

`rackScene` places cards by zone instead of by flat grid order: zones stack down the board in taxonomy order, each a full-width band sized to its rows, with the zone label on the left edge. Cards keep their current dimensions; only the packing changes.

`Scene3D.tsx` draws each zone as a recessed silkscreen band on the motherboard face with the label in the existing `silk` colour, behind the cards. No new geometry primitives — a plane plus the existing label texture.

### 3. Designators that name the function

- Cards become `<LABEL><n>` within their zone: `NET1`, `GFX1`, `STO1`, `LOG1`. The `PCI` prefix is retired from card designators but kept as slot position in `Plate.slots` (`index` already exists for that).
- Numbering restarts per zone, and ordering inside a zone is by fully-qualified name, so a reload reproduces the same designators exactly. Adding a type renumbers its own zone only — a known limitation, documented, not solved with a persistence layer.
- ICs keep `U1…` and gains the subsystem as a short tag on the package face (`U3 · NET`), so a chip reads correctly when pulled out of its card context.
- The tree (`AtlasTree.tsx`) does not read scene designators today; leaving it alone is deliberate. Same for the inspector.

### 4. Legibility, not decoration

- Zone label and designator sizes set against the default camera distance: readable without zooming, and no overlap at one card per zone.
- Card designator contrast raised to match the plate silkscreen; the existing gold-on-green stays the palette.
- No new colours for traces, no animation, no heat map — those are sections 7–8.

## Out of scope

- Any change to `src/` (analysis, server, CLI) or `web/src/types.ts`. The taxonomy is presentation, computed in `scene.ts`.
- Seating interaction (drag a part into a socket), power state, or the hardware bay. That is the capability view and needs a rig model the app does not have yet.
- Re-labelling the tree, inspector, or Monaco pane.
- The Act I rig content itself.

## Steps, in order

- [ ] 1. `subsystemFor` + `SUBSYSTEM_LABEL` in `scene.ts`, with the keyword table in a comment block.
- [ ] 2. `Zone` type, `Plate.zones`, and zone packing in `rackScene`; cards grouped compute → graphics → network → storage → audio → io → logic.
- [ ] 3. Zone-band rendering and zone label in `Scene3D.tsx`.
- [ ] 4. Designator derivation (`NET1`) + `U3 · NET` IC tag; keep `Plate.slots` positional.
- [ ] 5. Caption and selection unchanged in meaning; hit-testing untouched.

## How this gets checked

- [ ] `cd web && npm run build` (runs `tsc --noEmit` then `vite build`) passes.
- [ ] Dev server renders the sample workspace; the NetCard is visible in the `NET` zone with a `NET1` designator at default zoom.
- [ ] No plate, label or card overlaps in the rack for the sample (four motherboards, seven types, all `NET`) **and** for a mixed board (the GHOSTRIG solution itself: `GhostRig.Analysis`, `GhostRig.Analysis.Model`, `GhostRig.Server`).
- [ ] Click, double-click and tree selection still resolve to the same cards.
- [ ] Reload produces byte-identical designators.

Not checkable here: whether a *player* finds the NIC faster. That needs a person looking at the screen, and it is the actual point of the section.

## Open questions — the discussion

1. **Chassis topology is still unresolved** (`spec-reconciled.md` §8). The story's bay is power-down, slot-in, reboot — a backplane with modules — and §7 says confirm that *before* the socket map is drawn. Does this section draw one flat motherboard per namespace for now and take the backplane later, or is the flat board already wrong?
2. **Zone geometry: band or board?** Bands on one board keep the existing rack maths and read as silkscreen regions. Separate small boards per subsystem read more like a backplane but multiply the plates. My recommendation is bands — cheaper, and reversible if the backplane answer changes.
3. **Do card designators drop `PCI`?** `NET1` says what the part is; `PCI3` says where it sits. If both matter, the card can carry `PCI3` in the slot silk and `NET1` on the label — but two designators on one part is how real boards actually read, and it may be noise at this size.
4. **What does the taxonomy do with a mixed class?** One type with net and storage methods gets one zone, chosen by the first keyword that matches. Is card-level zoning enough, or should ICs be zoned inside a card too (which breaks the card's physical layout)?
5. **Is `logic` an honest zone, or a cop-out?** The sample is entirely `NET`, so it proves nothing about mixed boards. The GHOSTRIG solution is the real test: `GhostRig.Analysis`, `GhostRig.Analysis.Model` and `GhostRig.Server` contain no hardware words, so almost every card falls to `logic` unless application words (`analysis`, `server`, `cli`) get rules. Should the table grow to cover them, or is `logic` the right answer for code with no hardware counterpart?
