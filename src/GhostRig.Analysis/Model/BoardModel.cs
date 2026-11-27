using System.Text.Json;
using System.Text.Json.Serialization;

namespace GhostRig.Analysis.Model;

/// <summary>
/// Wire classes from the GHOSTRIG CScript spec (§4 / §5), re-mapped onto CLR types.
/// The renderer keys its PCB trace colours off these values.
/// </summary>
public enum SignalKind
{
    Execution,
    Void,
    Integer,
    Float,
    Boolean,
    String,
    Object,
    Array,
    Task
}

public enum FaultSeverity
{
    Error,
    Warning,
    Info
}

/// <summary>A single exposed connection point on an IC package (a type member).</summary>
public sealed record PinModel(
    string Id,
    string Name,
    string Direction,
    SignalKind Signal,
    string TypeName,
    string MemberKind,
    int Line,
    bool Referenced);

/// <summary>A copper trace between two pins.</summary>
public sealed record TraceModel(
    string Id,
    string FromPin,
    string ToPin,
    SignalKind Signal,
    string Kind,
    string Label);

/// <summary>A fault LED: real Roslyn diagnostic or an integrity-analyzer finding.</summary>
public sealed record FaultModel(
    string Severity,
    string Code,
    string Message,
    string? Member,
    string? File,
    int Line);

public sealed record MetricModel(int Steps, int Calls, int Branches);

/// <summary>One type in the solution, rendered as an IC package on the chassis.</summary>
public sealed record BoardSummary(
    string Id,
    string Name,
    string Namespace,
    string Project,
    string Kind,
    string File,
    int Line,
    int MemberCount,
    int FaultCount,
    int ErrorCount,
    string Summary);

/// <summary>Type-to-type dependency trace for the chassis (solution) view.</summary>
public sealed record AtlasEdge(string From, string To, string Kind);

public sealed record AtlasModel(
    string WorkspacePath,
    string WorkspaceName,
    string LoadedFrom,
    IReadOnlyList<string> Projects,
    IReadOnlyList<BoardSummary> Types,
    IReadOnlyList<AtlasEdge> Edges,
    IReadOnlyList<FaultModel> Faults,
    MetricModel Metrics,
    double LoadMilliseconds);

/// <summary>Full IC package detail for one type: pins, traces, faults.</summary>
public sealed record BoardModel(
    string Id,
    string Name,
    string Namespace,
    string Project,
    string Kind,
    string File,
    int Line,
    string Summary,
    IReadOnlyList<PinModel> Pins,
    IReadOnlyList<TraceModel> Traces,
    IReadOnlyList<FaultModel> Faults,
    MetricModel Metrics);

/// <summary>One trace leaving a basic block; label is "true"/"false"/"next"/"throw".</summary>
public sealed record NetlistEdge(string Target, string Label);

/// <summary>A basic block, drawn as a small IC in the netlist view.</summary>
public sealed record NetlistNode(
    string Id,
    int Index,
    string Kind,
    string Region,
    int Line,
    int Steps,
    int Calls,
    IReadOnlyList<string> Operations,
    IReadOnlyList<NetlistEdge> Outgoing,
    string? Branch,
    bool IsEntry,
    bool IsExit);

/// <summary>Static control-flow graph of one member: the netlist.</summary>
public sealed record NetlistModel(
    string MemberId,
    string TypeId,
    string TypeName,
    string Name,
    string Signature,
    string ReturnType,
    int Line,
    string File,
    IReadOnlyList<NetlistNode> Nodes,
    MetricModel Metrics,
    IReadOnlyList<FaultModel> Faults,
    string Note);

public sealed record SourceModel(
    string File,
    int Line,
    IReadOnlyList<string> Lines,
    int HighlightStart,
    int HighlightEnd);

public sealed record BuildResult(bool Success, int ExitCode, string Project, IReadOnlyList<string> Output, double Milliseconds);

/// <summary>Deterministic JSON contract shared by the server, CLI and web client.</summary>
public static class GhostRigJson
{
    public static readonly JsonSerializerOptions Options = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
        WriteIndented = false,
        Converters = { new JsonStringEnumConverter(JsonNamingPolicy.CamelCase) }
    };
}
