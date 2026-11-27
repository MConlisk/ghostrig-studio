using GhostRig.Analysis.Model;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp.Syntax;
using Microsoft.CodeAnalysis.FlowAnalysis;
using Microsoft.CodeAnalysis.Operations;
using ControlFlowConditionKind = Microsoft.CodeAnalysis.FlowAnalysis.ControlFlowConditionKind;

namespace GhostRig.Analysis;

/// <summary>
/// Builds the netlist view: Roslyn's control-flow graph of one member, mapped
/// onto basic-block ICs and execution traces with branch labels.
/// </summary>
public static class NetlistBuilder
{
    private const string MeteringNote =
        "Static control-flow graph from Roslyn. Step counts are estimates (1 per operation, +2 per call), not runtime metering.";

    public static NetlistModel? Build(SolutionAnalysis analysis, TypeEntry entry, string memberQuery, CancellationToken cancellationToken = default)
    {
        var scan = analysis.Scans[entry.Id];
        var member = ResolveMember(scan, memberQuery);
        if (member?.Member is not { } symbol)
        {
            return null;
        }

        var faults = SolutionAnalysis.FaultsFor(analysis.Faults, entry, analysis.Index)
            .Where(f => f.Line == member.Line || f.Member?.EndsWith("." + member.Name, StringComparison.Ordinal) == true)
            .ToArray();

        var display = symbol.ToDisplayString();
        var signature = symbol switch
        {
            IMethodSymbol method =>
                $"{SignalTypes.Describe(method.ReturnType)} {method.Name}({string.Join(", ", method.Parameters.Select(p => $"{SignalTypes.Describe(p.Type)} {p.Name}"))})",
            IPropertySymbol property => $"{SignalTypes.Describe(property.Type)} {property.Name}",
            IFieldSymbol field => $"{SignalTypes.Describe(field.Type)} {field.Name}",
            _ => display
        };

        var syntaxReference = symbol.DeclaringSyntaxReferences.FirstOrDefault();
        if (syntaxReference is null)
        {
            return null;
        }

        var declaration = syntaxReference.GetSyntax(cancellationToken);
        var model = entry.Compilation.GetSemanticModel(syntaxReference.SyntaxTree);
        var operation = model.GetOperation(declaration, cancellationToken);

        ControlFlowGraph? graph = operation switch
        {
            IMethodBodyOperation methodBody => ControlFlowGraph.Create(methodBody, cancellationToken),
            IBlockOperation block => ControlFlowGraph.Create(block, cancellationToken),
            _ => null
        };

        if (graph is null)
        {
            var arrow = declaration.DescendantNodes().OfType<ArrowExpressionClauseSyntax>().FirstOrDefault();
            var expression = arrow is null ? null : model.GetOperation(arrow.Expression, cancellationToken);
            return ExpressionNetlist(analysis, entry, member, symbol, signature, expression, faults);
        }

        var nodes = new List<NetlistNode>(graph.Blocks.Length);
        var totalCalls = 0;
        var totalSteps = 0;

        foreach (var block in graph.Blocks)
        {
            cancellationToken.ThrowIfCancellationRequested();

            var operations = block.Operations.Select(Describe).ToList();
            var calls = block.Operations.Sum(CountCalls);
            var steps = block.Operations.Length + calls * 2;

            totalCalls += calls;
            totalSteps += steps;

            var outgoing = new List<NetlistEdge>();
            var conditionalTarget = block.ConditionalSuccessor?.Destination;
            var inverted = block.ConditionKind == ControlFlowConditionKind.WhenFalse;
            if (conditionalTarget is not null)
            {
                outgoing.Add(new NetlistEdge(BlockId(conditionalTarget.Ordinal), inverted ? "false" : "true"));
            }

            if (block.FallThroughSuccessor?.Destination is { } next)
            {
                var label = next.Kind == BasicBlockKind.Exit
                    ? "exit"
                    : conditionalTarget is not null ? (inverted ? "true" : "false") : "next";
                outgoing.Add(new NetlistEdge(BlockId(next.Ordinal), label));
            }

            var line = block.Operations
                .Select(o => o.Syntax.GetLocation().GetLineSpan().StartLinePosition.Line + 1)
                .Concat(block.BranchValue is null
                    ? Array.Empty<int>()
                    : new[] { block.BranchValue.Syntax.GetLocation().GetLineSpan().StartLinePosition.Line + 1 })
                .DefaultIfEmpty(member.Line)
                .First();

            nodes.Add(new NetlistNode(
                BlockId(block.Ordinal),
                block.Ordinal,
                block.Kind.ToString().ToUpperInvariant(),
                block.EnclosingRegion.Kind.ToString().ToUpperInvariant(),
                line,
                steps,
                calls,
                operations,
                outgoing,
                DescribeBranch(block),
                block.Kind == BasicBlockKind.Entry,
                block.Kind == BasicBlockKind.Exit));
        }

        return new NetlistModel(
            $"{entry.Id}::{display}",
            entry.Id,
            entry.Symbol.Name,
            member.Name,
            signature,
            member.TypeName,
            member.Line,
            analysis.Index.RelativePath(entry.File),
            nodes,
            new MetricModel(totalSteps, totalCalls, nodes.Count(n => n.Outgoing.Count > 1)),
            faults,
            MeteringNote);
    }

    private static NetlistModel ExpressionNetlist(
        SolutionAnalysis analysis,
        TypeEntry entry,
        MemberScan member,
        ISymbol symbol,
        string signature,
        IOperation? expression,
        IReadOnlyList<FaultModel> faults)
    {
        var calls = expression is null ? 0 : CountCalls(expression);
        var text = expression is null ? "expression body" : Describe(expression);

        var node = new NetlistNode(
            "B0", 0, "BLOCK", "BLOCK", member.Line, 1 + calls * 2, calls,
            new[] { text },
            new[] { new NetlistEdge("B1", "next") },
            null, true, false);

        var exit = new NetlistNode("B1", 1, "EXIT", "EXIT", member.Line, 0, 0, Array.Empty<string>(), Array.Empty<NetlistEdge>(), null, false, true);

        return new NetlistModel(
            $"{entry.Id}::{symbol.ToDisplayString()}",
            entry.Id,
            entry.Symbol.Name,
            member.Name,
            signature,
            member.TypeName,
            member.Line,
            analysis.Index.RelativePath(entry.File),
            new[] { node, exit },
            new MetricModel(1 + calls * 2, calls, 0),
            faults,
            MeteringNote);
    }

    private static MemberScan? ResolveMember(TypeScan scan, string query)
    {
        if (string.IsNullOrWhiteSpace(query))
        {
            return scan.Members.FirstOrDefault(m => m.Member is IMethodSymbol { MethodKind: MethodKind.Ordinary })
                   ?? scan.Members.FirstOrDefault();
        }

        return scan.Members.FirstOrDefault(m => string.Equals(m.Member.ToDisplayString(), query, StringComparison.Ordinal))
               ?? scan.Members.FirstOrDefault(m => string.Equals(m.Name, query, StringComparison.Ordinal))
               ?? scan.Members.FirstOrDefault(m => query.Contains(m.Name, StringComparison.Ordinal) && m.Name.Length > 2);
    }

    private static string BlockId(int ordinal) => $"B{ordinal}";

    private static string? DescribeBranch(BasicBlock block)
    {
        if (block.BranchValue is null)
        {
            return null;
        }

        var text = Trim(block.BranchValue.Syntax.ToString(), 48);
        return block.ConditionKind == ControlFlowConditionKind.WhenFalse ? $"!({text})" : text;
    }

    private static int CountCalls(IOperation operation)
    {
        var count = operation is IInvocationOperation or IObjectCreationOperation ? 1 : 0;
        foreach (var child in operation.ChildOperations)
        {
            count += CountCalls(child);
        }

        return count;
    }

    private static string Describe(IOperation operation) => operation switch
    {
        IFlowCaptureOperation capture => Describe(capture.Value),
        IFlowCaptureReferenceOperation reference => $"capture#{reference.Id}",
        IInvocationOperation invocation =>
            $"call {invocation.TargetMethod.ContainingType?.Name}.{invocation.TargetMethod.Name}({string.Join(", ", invocation.Arguments.Select(a => Trim(a.Syntax.ToString(), 20)))})",
        IObjectCreationOperation creation => $"new {creation.Type?.Name}",
        ISimpleAssignmentOperation assignment => $"assign {Trim(assignment.Target.Syntax.ToString(), 28)}",
        IVariableDeclaratorOperation declarator => $"var {declarator.Symbol.Name}",
        IReturnOperation { ReturnedValue: { } value } => $"return {Trim(value.Syntax.ToString(), 32)}",
        IReturnOperation => "return",
        IExpressionStatementOperation statement => Trim(statement.Operation.Syntax.ToString(), 56),
        IConditionalOperation { Condition: { } condition } => $"if {Trim(condition.Syntax.ToString(), 40)}",
        IThrowOperation => "throw",
        _ => $"{operation.Kind}: {Trim(operation.Syntax.ToString(), 48)}"
    };

    private static string Trim(string text, int max)
    {
        text = string.Join(' ', text.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries));
        return text.Length <= max ? text : text[..(max - 1)] + "…";
    }
}
