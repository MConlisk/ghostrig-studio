# C# → PCB mapping

The original CScript concept defined a visual language for a fictional machine: ICs with typed pins, copper traces, execution pulses, a circuit integrity analyzer and a step-metered VM. GHOSTRIG Studio keeps the vocabulary and binds it to C# and Roslyn.

## Structural mapping

| C# construct | Board element |
| --- | --- |
| Solution | Chassis (the whole board set) |
| Project | Project silkscreen grouping on the chassis |
| Namespace | Column grouping in the atlas |
| Type (class, struct, record, interface, enum) | IC package (`U01`, `U02`, …) |
| Type summary / XML doc | Package silkscreen caption |
| Method, constructor, operator | Input pad (a call enters the IC) |
| Property, field, event | Output pad (state leaves the IC) |
| Method return type | Pad signal class and printed type |
| Reference to another member of the same type | Internal copper trace |
| Reference to another type | Chassis trace |
| Base class | `inherit` trace |
| Interface implementation | `implement` trace |
| Private member with no references | Dimmed pad, **dead trace** LED |
| Unused parameter | **open pin** fault on the owning method |
| Public-facing type with no coupling | **orphan IC** (info) |
| Roslyn diagnostic | Fault LED with the real `CS####` / `IDE####` code |
| Method body | Netlist (control-flow graph) |
| Basic block | Execution IC (`B0`, `B1`, …) |
| Branch condition | `true` / `false` labelled traces |
| `return` / `throw` | `exit` traces |
| Operation inside a block | Text on the block's silkscreen |

## Wire classes

Signals are derived from the CLR type, mirroring spec §4:

| Signal | Colour | CLR types |
| --- | --- | --- |
| Execution | copper orange `#ff911c` | control flow, interface edges |
| Void | grey-green `#93a89d` | `void`, `Task`-less returns |
| Integer | electric blue `#40afff` | `byte`, `short`, `int`, `long`, unsigned variants |
| Float | cyan `#26e0c6` | `float`, `double`, `decimal` |
| Boolean | crimson `#f55248` | `bool`, conditional branch traces |
| String | phosphor lime `#76ff84` | `string`, `char` |
| Object | violet `#ba76ff` | classes, structs, interfaces, records |
| Array | gold `#ffd630` | arrays, `List<T>`, `IReadOnlyList<T>`, sets |
| Task | magenta `#ff6fd8` | `Task`, `Task<T>`, `ValueTask` |

## Integrity rules

These are the prototype's `run_circuit_integrity_analyzer` rules, re-expressed with compiler data. Each has a precise definition so the IDE never nags without cause.

### `GHOST1001` — Dead trace (warning)

A member is reported when **all** of the following hold:

- declared `private` or `internal`,
- is a method, property, field or event,
- is not a constructor, static constructor, or `const` field,
- `SymbolFinder.FindReferencesAsync` finds no reference location anywhere in the solution.

Interface members, overrides of framework members and public API are never reported: they are reachable through dispatch the reference search cannot see.

### `GHOST1002` — Open pin (info)

A parameter is reported when the member **has a body** and no identifier in that body binds to the parameter symbol. Declarations without a body (interface members, `abstract`, `extern`) are skipped, as are `this`, `_`, `args`, `sender`, `e` and `state` (event-handler signatures and entry points).

Parameters that are only captured by a lambda still count as read: C# forbids shadowing a parameter name, so a name match inside the body is unambiguous.

### `GHOST1003` — Orphan IC (info)

A type with no outgoing and no incoming dependency traces, that is not public, not nested, and does not declare `Main`. Reported only when deep analysis is enabled (≤ 250 source types).

### Compiler diagnostics

Every Roslyn diagnostic of severity warning or error that has a source location in the workspace is reported verbatim with its code (`CS0168`, `CS8618`, …). These are not re-worded: the IDE shows what the compiler said.

## The netlist

A member's netlist is the Roslyn control-flow graph:

- `ControlFlowGraph.Create(IMethodBodyOperation)` — no re-implementation of C# control flow, so loops, `switch` expressions, `try`/`catch`, pattern matching and `finally` regions are all represented correctly.
- Each `BasicBlock` becomes a node carrying its operations rendered as short text (`call PacketDriver.SubmitBatch(queue)`, `return …`, `var packet`).
- Successors come from `ConditionalSuccessor` and `FallThroughSuccessor`. Edge labels respect `ControlFlowConditionKind`: when the compiler reports `WhenFalse`, the conditional edge is labelled `false` and the fall-through `true`, so the labels match the source expression rather than the internal branch layout.
- Branch text is shown as `!(queue.Count == 0)` when the condition kind is inverted, so the on-screen predicate always reads like the C# the block came from.
- Blocks with no operations show the line of their branch value, or the member declaration line for entry/exit.

Expression-bodied members (and anything without a CFG) degrade to a two-block netlist: one block holding the expression, one exit. The `note` field always states that steps are estimates.

## Deliberate differences from CScript

- **No simulated clock, no step budget, no rollback.** Those require executing inside the VM. Here, metering is a static estimate and faults are compile-time findings.
- **No syntax of its own.** The board is a projection of ordinary C#; nothing is unrepresentable, and nothing must be translated back.
- **Traces are references, not data flow.** Roslyn's data-flow analysis can attribute value origins, but a reference graph is what makes coupling and dead code legible. Data-flow overlays are on the roadmap.
