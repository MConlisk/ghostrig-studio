using GhostRig.Analysis.Model;
using Microsoft.CodeAnalysis;

namespace GhostRig.Analysis;

/// <summary>
/// Turns one scanned type into a full IC package: pins, internal traces,
/// fault LEDs and metering estimates.
/// </summary>
public static class BoardBuilder
{
    public static BoardModel Build(SolutionAnalysis analysis, TypeEntry entry)
    {
        var scan = analysis.Scans[entry.Id];
        var pins = new List<PinModel>(scan.Members.Count);
        var pinByMember = new Dictionary<ISymbol, PinModel>(SymbolEqualityComparer.Default);

        foreach (var member in scan.Members)
        {
            var referenced = !analysis.DeadMembers.Contains(SolutionAnalysis.MemberKey(entry.Id, member.Member));
            var pin = new PinModel(
                PinId(entry.Id, member.Member),
                member.Name,
                member.Direction,
                member.Signal,
                member.TypeName,
                member.MemberKind,
                member.Line,
                referenced);

            pins.Add(pin);
            pinByMember[member.Member] = pin;
        }

        var traces = new List<TraceModel>();
        foreach (var member in scan.Members)
        {
            if (!pinByMember.TryGetValue(member.Member, out var sourcePin))
            {
                continue;
            }

            foreach (var target in member.Targets)
            {
                if (!pinByMember.TryGetValue(target, out var targetPin) || sourcePin.Id == targetPin.Id)
                {
                    continue;
                }

                traces.Add(new TraceModel(
                    $"trace:{sourcePin.Id}>{targetPin.Id}",
                    sourcePin.Id,
                    targetPin.Id,
                    targetPin.Signal,
                    "internal",
                    targetPin.Name));
            }
        }

        var faults = SolutionAnalysis.FaultsFor(analysis.Faults, entry, analysis.Index);

        return new BoardModel(
            entry.Id,
            entry.Symbol.Name,
            entry.Symbol.ContainingNamespace?.ToDisplayString() ?? string.Empty,
            entry.ProjectName,
            SignalTypes.KindOf(entry.Symbol),
            analysis.Index.RelativePath(entry.File),
            entry.Line,
            SignalTypes.SummaryOf(entry.Symbol),
            pins,
            traces,
            faults,
            new MetricModel(
                scan.Members.Count + scan.Calls * 2 + scan.Branches,
                scan.Calls,
                scan.Branches));
    }

    /// <summary>Stable pin id: type id plus the member's display string.</summary>
    public static string PinId(string typeId, ISymbol member) => $"{typeId}#{member.ToDisplayString()}";
}
