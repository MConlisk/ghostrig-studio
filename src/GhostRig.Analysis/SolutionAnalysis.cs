using GhostRig.Analysis.Model;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.FindSymbols;

namespace GhostRig.Analysis;

/// <summary>
/// The complete, immutable analysis of an open workspace: scans, faults and the
/// chassis atlas. Built once and shared by every view, exactly like the
/// prototype's board graph + integrity analyzer pass.
/// </summary>
public sealed class SolutionAnalysis
{
    public required SolutionIndex Index { get; init; }

    public required IReadOnlyDictionary<string, TypeScan> Scans { get; init; }

    public required IReadOnlyList<FaultModel> Faults { get; init; }

    public required IReadOnlySet<string> DeadMembers { get; init; }

    public required AtlasModel Atlas { get; init; }

    /// <summary>Key used to mark a member as a dead trace.</summary>
    public static string MemberKey(string typeId, ISymbol member) => $"{typeId}|{member.ToDisplayString()}";

    public static async Task<SolutionAnalysis> BuildAsync(SolutionIndex index, CancellationToken cancellationToken = default)
    {
        var scans = new Dictionary<string, TypeScan>(StringComparer.Ordinal);
        foreach (var entry in index.Types)
        {
            cancellationToken.ThrowIfCancellationRequested();
            scans[entry.Id] = TypeScanner.Scan(entry, cancellationToken);
        }

        var byDisplayName = new Dictionary<string, TypeEntry>(StringComparer.Ordinal);
        foreach (var entry in index.Types)
        {
            byDisplayName[entry.DisplayName] = entry;
        }

        var edges = new List<AtlasEdge>();
        var edgeKeys = new HashSet<string>(StringComparer.Ordinal);
        var incoming = new HashSet<string>(StringComparer.Ordinal);

        foreach (var (id, scan) in scans)
        {
            foreach (var name in scan.ReferencedTypeNames)
            {
                if (!byDisplayName.TryGetValue(name, out var target) || target.Id == id)
                {
                    continue;
                }

                var kind = EdgeKind(scan.Entry.Symbol, target.Symbol);
                var key = $"{id}>{target.Id}:{kind}";
                if (edgeKeys.Add(key))
                {
                    edges.Add(new AtlasEdge(id, target.Id, kind));
                    incoming.Add(target.Id);
                }
            }
        }

        // ---- Circuit integrity analyzer -------------------------------------
        var faults = new List<FaultModel>();
        var deadMembers = new HashSet<string>(StringComparer.Ordinal);
        var deepAnalysis = index.Types.Count <= 250;

        foreach (var (id, scan) in scans)
        {
            cancellationToken.ThrowIfCancellationRequested();

            foreach (var member in scan.Members)
            {
                if (!deepAnalysis)
                {
                    continue;
                }

                if (IsPrivateSurface(member.Member))
                {
                    var referenced = await IsReferencedAsync(member.Member, index, cancellationToken).ConfigureAwait(false);
                    if (!referenced)
                    {
                        deadMembers.Add(MemberKey(id, member.Member));
                        faults.Add(new FaultModel(
                            "warning",
                            "GHOST1001",
                            $"Dead trace: private {member.MemberKind} '{member.Name}' is never referenced in this solution.",
                            $"{scan.Entry.DisplayName}.{member.Name}",
                            scan.Entry.File,
                            member.Line));
                    }
                }

                foreach (var parameter in member.UnusedParameters)
                {
                    faults.Add(new FaultModel(
                        "info",
                        "GHOST1002",
                        $"Open pin: parameter '{parameter}' of '{member.Name}' is never read.",
                        $"{scan.Entry.DisplayName}.{member.Name}",
                        scan.Entry.File,
                        member.Line));
                }
            }

            var hasOutgoing = edges.Any(e => e.From == id);
            var hasIncoming = incoming.Contains(id);
            if (deepAnalysis && !hasOutgoing && !hasIncoming && !scan.HasEntryPoint && !IsPublicSurface(scan.Entry.Symbol))
            {
                faults.Add(new FaultModel(
                    "info",
                    "GHOST1003",
                    $"Orphan card: '{scan.Entry.DisplayName}' has no traces in or out of the solution.",
                    scan.Entry.DisplayName,
                    scan.Entry.File,
                    scan.Entry.Line));
            }
        }

        // ---- Real compiler diagnostics --------------------------------------
        foreach (var project in index.Solution.Projects)
        {
            cancellationToken.ThrowIfCancellationRequested();

            var compilation = await project.GetCompilationAsync(cancellationToken).ConfigureAwait(false);
            if (compilation is null)
            {
                continue;
            }

            foreach (var diagnostic in compilation.GetDiagnostics(cancellationToken))
            {
                if (diagnostic.Severity is not (DiagnosticSeverity.Error or DiagnosticSeverity.Warning))
                {
                    continue;
                }

                // Only report diagnostics that belong to this workspace's own source.
                if (!diagnostic.Location.IsInSource)
                {
                    continue;
                }

                var span = diagnostic.Location.GetLineSpan();
                faults.Add(new FaultModel(
                    diagnostic.Severity == DiagnosticSeverity.Error ? "error" : "warning",
                    diagnostic.Id,
                    diagnostic.GetMessage(),
                    null,
                    span.Path,
                    span.StartLinePosition.Line + 1));
            }
        }

        var orderedFaults = faults
            .OrderBy(f => f.Severity switch { "error" => 0, "warning" => 1, _ => 2 })
            .ThenBy(f => f.File, StringComparer.Ordinal)
            .ThenBy(f => f.Line)
            .Take(400)
            .ToArray();

        var summaries = new List<BoardSummary>(index.Types.Count);
        var totalCalls = 0;
        var totalBranches = 0;
        var totalMembers = 0;

        foreach (var entry in index.Types)
        {
            var scan = scans[entry.Id];
            totalCalls += scan.Calls;
            totalBranches += scan.Branches;
            totalMembers += scan.Members.Count;

            var typeFaults = FaultsFor(orderedFaults, entry, index);
            summaries.Add(new BoardSummary(
                entry.Id,
                entry.Symbol.Name,
                entry.Symbol.ContainingNamespace?.ToDisplayString() ?? string.Empty,
                entry.ProjectName,
                SignalTypes.KindOf(entry.Symbol),
                index.RelativePath(entry.File),
                entry.Line,
                scan.Members.Count,
                typeFaults.Count,
                typeFaults.Count(f => f.Severity == "error"),
                SignalTypes.SummaryOf(entry.Symbol)));
        }

        var atlas = new AtlasModel(
            index.Session.Path,
            index.Session.Name,
            index.Session.LoadedFrom,
            index.Solution.Projects.Select(p => p.Name).ToArray(),
            summaries,
            edges,
            orderedFaults,
            new MetricModel(totalMembers + totalCalls * 2 + totalBranches, totalCalls, totalBranches),
            index.Session.LoadMilliseconds);

        return new SolutionAnalysis
        {
            Index = index,
            Scans = scans,
            Faults = orderedFaults,
            DeadMembers = deadMembers,
            Atlas = atlas
        };
    }

    /// <summary>Faults that belong to a type's source span, used by the board view.</summary>
    public static IReadOnlyList<FaultModel> FaultsFor(IReadOnlyList<FaultModel> faults, TypeEntry entry, SolutionIndex index)
    {
        var relative = index.RelativePath(entry.File);
        return faults
            .Where(f => f.File is not null
                        && (string.Equals(f.File, relative, StringComparison.Ordinal)
                            || string.Equals(index.RelativePath(f.File), relative, StringComparison.Ordinal))
                        && f.Line >= entry.Line
                        && f.Line <= entry.EndLine)
            .ToArray();
    }

    private static string EdgeKind(INamedTypeSymbol source, INamedTypeSymbol target)
    {
        if (source.BaseType is { } baseType
            && SymbolEqualityComparer.Default.Equals(baseType.OriginalDefinition, target.OriginalDefinition))
        {
            return "inherit";
        }

        if (source.Interfaces.Any(i => SymbolEqualityComparer.Default.Equals(i.OriginalDefinition, target.OriginalDefinition)))
        {
            return "implement";
        }

        return "reference";
    }

    private static bool IsPrivateSurface(ISymbol member) =>
        member.DeclaredAccessibility is Accessibility.Private or Accessibility.Internal
        && member is IMethodSymbol or IPropertySymbol or IFieldSymbol or IEventSymbol
        && member is not IMethodSymbol { MethodKind: MethodKind.Constructor or MethodKind.StaticConstructor }
        && member is not IFieldSymbol { IsConst: true };

    private static bool IsPublicSurface(INamedTypeSymbol type) =>
        type.DeclaredAccessibility is Accessibility.Public or Accessibility.Protected
        || type.ContainingType is not null;

    private static async Task<bool> IsReferencedAsync(ISymbol symbol, SolutionIndex index, CancellationToken cancellationToken)
    {
        try
        {
            var references = await SymbolFinder
                .FindReferencesAsync(symbol, index.Solution, cancellationToken)
                .ConfigureAwait(false);

            return references.Any(r => r.Locations.Any());
        }
        catch (Exception)
        {
            // Reference search can fail on partially-loaded solutions; never
            // fail the whole analysis because of one symbol.
            return true;
        }
    }
}
