# C# → PCB mapping

The original CScript concept defined a visual language for a fictional machine: ICs with typed pins, copper traces, execution pulses, an integrity analyzer and a step-metered VM. GHOSTRIG Studio keeps that grammar and binds it to real C# and Roslyn, on four physical levels.

## Hierarchy

| C# construct | Board element | Where it is drawn |
| --- | --- | --- |
| Solution | Rack | Whole canvas |
| Project | Board grouping / silkscreen stamp | Motherboard subtitle |
| Namespace | **Motherboard** (`MB01`, `MB02`, …) | Rack view plate |
| Class, struct, record, interface, enum | **PCI card** in a slot (`PCI1`, `PCI2`, …) | Rack view node |
| Method, constructor, operator | **IC package** on the card (`U1`, `U2`, …) | Card view node |
| Field, property | **Discrete component** (`R1`, `C1`, `M1`, `X1`, …) | Card view node |
| Event | Header / connector (`J1`) | Card view node |
| Constant (`const`) | Test point (`TP1`) | Card view node |
| Method body | **Die** inside the IC | Die view plate |
| Basic block | Functional unit on the die (`B0`, `B1`, …) | Die view node |
| Reference to another member of the card | Copper trace between IC pad and part lead | Card view |
| Reference to another class on the same board | Bus trace between card brackets | Rack view |
| Reference to a class on another board | Backplane link, counted as `bus links` on the card | Rack view (not drawn) |
| Base class | `inherit` trace | Rack view |
| Interface implementation | `implement` trace | Rack view |
| Unused private member | Dimmed part + **dead trace** LED | Card view |
| Public type with no coupling | **Orphan card** | Rack view |

## Component symbols

A state member's part is chosen from its member kind and CLR type. The mapping is deterministic and total — every member gets a part.

| Member | Symbol | Designator | Rationale |
| --- | --- | --- | --- |
| `int`, `long`, `byte`, … | Resistor | `R1` | Holds a scalar value |
| `float`, `double`, `decimal` | Capacitor | `C1` | Holds a continuous value |
| `bool` | LED | `D1` | A two-state indicator |
| `string`, `char` | Flash memory | `M1` | Holds text |
| Arrays, `List<T>`, `IReadOnlyList<T>`, sets | Resistor network | `RN1` | A bank of parallel values |
| `Task`, `Task<T>`, `ValueTask` | Crystal | `Y1` | Clocked work in progress |
| Class / struct / interface reference | Socket | `X1` | Mates with another card's part |
| Event | Header | `J1` | Fan-out connector |
| Enum | Jumper | `JP1` | A selected configuration |
| Delegate | Socket | `X1` | Pluggable behaviour |
| `const` | Test point | `TP1` | Fixed reference value |

Nullable, generic and collection shapes all resolve through the same table, so a `Dictionary<string, Packet>` reads as a socket (reference type) and a `Packet[]` as a network.

## Wire classes

Signals are derived from the CLR type, mirroring spec §4:

| Signal | Colour | CLR types |
| --- | --- | --- |
| Execution | copper orange `#ff911c` | control flow, interface edges |
| Void | grey-green `#93a89d` | `void`, exit traces |
| Integer | electric blue `#40afff` | `byte`, `short`, `int`, `long`, unsigned variants |
| Float | cyan `#26e0c6` | `float`, `double`, `decimal` |
| Boolean | crimson `#f55248` | `bool`, false-branch traces |
| String | phosphor lime `#76ff84` | `string`, `char` |
| Object | violet `#ba76ff` | classes, structs, interfaces, records |
| Array | gold `#ffd630` | arrays, lists, sets |
| Task | magenta `#ff6fd8` | `Task`, `Task<T>`, `ValueTask` |

## Views

The board is a 3D scene: geometry is extruded from the layout, lit, and explored with an orbit camera (drag to orbit, scroll to zoom, right-drag to pan, click to select, double-click to enter). Board titles are painted as silkscreen on the PCB; IC, part and block names are billboard labels so they stay readable from any angle. Selected traces carry a signal pulse.

### Rack (namespace level)

Each namespace is a motherboard lying flat in the scene: green FR-4, silkscreen grid, mounting holes, a row of PCI slots with gold contacts. Each class in that namespace is a card standing vertically in its slot — steel bracket, gold edge fingers, fault LED. Cards carry their designator, kind, part count, bus-link count and fault count.

Rack layout is deterministic: boards are ordered by project then namespace, cards by namespace then name, and the rack wraps into two (up to four boards) or three columns.

### Card (class level)

Pulling a card turns it to face you: methods are DIP ICs raised off the board with gold legs, pin-1 dot and operation summary; state members are discrete parts laid out in rows above the ICs, each with a reference designator, name and CLR type, and a body colour that reads as a chip. Internal references run as copper tubes with 45° chamfers, labelled with the target part.

### Die (method level)

The die view is Roslyn's control-flow graph inside a ceramic package with a gold lead frame and pin-1 marker; blocks are raised tiles on the package, entry and exit tinted, the selected block lit:

- `ControlFlowGraph.Create(IMethodBodyOperation)` — no re-implementation of C#, so loops, `switch` expressions, `try`/`catch`, pattern matching and `finally` regions are all represented correctly.
- Each `BasicBlock` becomes a functional unit carrying its operations as short text (`call PacketDriver.SubmitBatch(queue)`, `return …`).
- Successors come from `ConditionalSuccessor` and `FallThroughSuccessor`; edge labels respect `ControlFlowConditionKind`, so a `WhenFalse` branch is labelled `false` and its fall-through `true`.
- Branch text is shown as `!(queue.Count == 0)` when the condition is inverted, so it reads like the C# it came from.
- Blocks with no operations take their line from the branch value, or the member declaration for entry and exit.

Expression-bodied members degrade to a two-block die: one block holding the expression, one exit. The `note` field always states that steps are estimates.

## Integrity rules

The prototype's `run_circuit_integrity_analyzer` rules, re-expressed with compiler data. Each has a precise definition so the IDE never nags without cause.

### `GHOST1001` — Dead trace (warning)

Reported when **all** of the following hold:

- declared `private` or `internal`,
- is a method, property, field or event,
- is not a constructor, static constructor, or `const` field,
- `SymbolFinder.FindReferencesAsync` finds no reference location anywhere in the solution.

Interface members, overrides of framework members and public API are never reported: they are reachable through dispatch that reference search cannot see. On the card, the part is dimmed and its LED is lit.

### `GHOST1002` — Open pin (info)

A parameter is reported when the member **has a body** and no identifier in that body binds to the parameter. Declarations without a body (interface members, `abstract`, `extern`) are skipped, as are `this`, `_`, `args`, `sender`, `e` and `state`.

### `GHOST1003` — Orphan card (info)

A type with no outgoing and no incoming dependency traces, that is not public, not nested, and does not declare `Main`. Reported only when deep analysis is enabled (≤ 250 source types).

### Compiler diagnostics

Every Roslyn diagnostic of severity warning or error with a source location in the workspace is reported verbatim with its code (`CS0168`, `CS8618`, …). The IDE shows what the compiler said.

## Deliberate differences from CScript

- **No simulated clock, no step budget, no rollback.** Those require executing inside the VM; here metering is a static estimate and faults are compile-time findings.
- **No syntax of its own.** The board is a projection of ordinary C#; nothing is unrepresentable and nothing must be translated back.
- **Traces are references, not data flow.** Roslyn's data-flow analysis can attribute value origins, but a reference graph is what makes coupling and dead code legible. Data-flow overlays are on the roadmap.
