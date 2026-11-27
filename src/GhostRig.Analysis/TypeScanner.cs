using GhostRig.Analysis.Model;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace GhostRig.Analysis;

/// <summary>One member of a type, described as a pin on the IC package.</summary>
public sealed record MemberScan(
    ISymbol Member,
    string Name,
    string Direction,
    string MemberKind,
    SignalKind Signal,
    string TypeName,
    int Line,
    bool HasBody,
    int Calls,
    int Branches,
    IReadOnlyList<ISymbol> Targets,
    IReadOnlyList<INamedTypeSymbol> ExternalTypes,
    IReadOnlyList<string> UnusedParameters);

/// <summary>Everything the IDE knows about one type without formatting it for a view.</summary>
public sealed class TypeScan
{
    public required TypeEntry Entry { get; init; }

    public List<MemberScan> Members { get; } = new();

    public HashSet<string> ReferencedTypeNames { get; } = new(StringComparer.Ordinal);

    public int Calls { get; set; }

    public int Branches { get; set; }

    public bool HasEntryPoint { get; set; }
}

/// <summary>
/// Walks a type's declarations once and collects the facts every view needs:
/// pins, intra-type traces, external dependencies and metering estimates.
/// </summary>
public static class TypeScanner
{
    public static TypeScan Scan(TypeEntry entry, CancellationToken cancellationToken = default)
    {
        var scan = new TypeScan { Entry = entry };
        var type = entry.Symbol;

        foreach (var symbol in DeclaredMembers(type))
        {
            cancellationToken.ThrowIfCancellationRequested();

            var line = LineOf(symbol);
            var targets = new List<ISymbol>();
            var external = new List<INamedTypeSymbol>();
            var usedParameterNames = new HashSet<string>(StringComparer.Ordinal);
            var calls = 0;
            var branches = 0;

            void AddType(INamedTypeSymbol? candidate)
            {
                if (candidate is null || candidate.TypeKind == TypeKind.Error)
                {
                    return;
                }

                var definition = candidate.OriginalDefinition;
                if (SymbolEqualityComparer.Default.Equals(definition, type.OriginalDefinition))
                {
                    return;
                }

                var name = definition.ToDisplayString();
                scan.ReferencedTypeNames.Add(name);

                if (!external.Any(t => SymbolEqualityComparer.Default.Equals(t, definition)))
                {
                    external.Add(definition);
                }
            }

            void AddSymbol(ISymbol? symbol2)
            {
                switch (symbol2)
                {
                    case IMethodSymbol { MethodKind: MethodKind.PropertyGet or MethodKind.PropertySet } accessor:
                        AddSymbol(accessor.AssociatedSymbol);
                        break;

                    case IMethodSymbol method:
                        AddType(method.ContainingType);
                        if (SymbolEqualityComparer.Default.Equals(method.ContainingType, type))
                        {
                            AddTarget(method);
                        }

                        foreach (var parameter in method.Parameters)
                        {
                            AddType(parameter.Type as INamedTypeSymbol);
                        }

                        break;

                    case IPropertySymbol property:
                        AddType(property.ContainingType);
                        if (SymbolEqualityComparer.Default.Equals(property.ContainingType, type))
                        {
                            AddTarget(property);
                        }

                        break;

                    case IFieldSymbol field:
                        AddType(field.ContainingType);
                        if (SymbolEqualityComparer.Default.Equals(field.ContainingType, type))
                        {
                            AddTarget(field);
                        }

                        break;

                    case IEventSymbol @event:
                        AddType(@event.ContainingType);
                        if (SymbolEqualityComparer.Default.Equals(@event.ContainingType, type))
                        {
                            AddTarget(@event);
                        }

                        break;

                    case INamedTypeSymbol named:
                        AddType(named);
                        break;
                }
            }

            void AddTarget(ISymbol member)
            {
                var normalized = member is IMethodSymbol { MethodKind: MethodKind.PropertyGet or MethodKind.PropertySet } m
                    ? m.AssociatedSymbol ?? member
                    : member;

                if (SymbolEqualityComparer.Default.Equals(normalized, symbol))
                {
                    return;
                }

                if (!targets.Any(t => SymbolEqualityComparer.Default.Equals(t, normalized)))
                {
                    targets.Add(normalized);
                }
            }

            foreach (var syntaxReference in symbol.DeclaringSyntaxReferences)
            {
                var node = syntaxReference.GetSyntax(cancellationToken);
                var model = entry.Compilation.GetSemanticModel(syntaxReference.SyntaxTree);

                foreach (var descendant in node.DescendantNodesAndSelf())
                {
                    switch (descendant)
                    {
                        case InvocationExpressionSyntax invocation:
                            calls++;
                            AddSymbol(model.GetSymbolInfo(invocation, cancellationToken).Symbol);
                            break;

                        case ObjectCreationExpressionSyntax creation:
                            calls++;
                            AddSymbol(model.GetSymbolInfo(creation, cancellationToken).Symbol);
                            break;

                        case IdentifierNameSyntax identifier:
                            var resolved = model.GetSymbolInfo(identifier, cancellationToken).Symbol;
                            if (resolved is not null)
                            {
                                if (resolved is IParameterSymbol parameterSymbol)
                                {
                                    // C# forbids shadowing a parameter, so the name is unambiguous.
                                    usedParameterNames.Add(parameterSymbol.Name);
                                }
                                else if (resolved is not ILocalSymbol and not IRangeVariableSymbol)
                                {
                                    AddSymbol(resolved);
                                }
                            }

                            break;

                        case IfStatementSyntax:
                        case WhileStatementSyntax:
                        case ForStatementSyntax:
                        case ForEachStatementSyntax:
                        case SwitchStatementSyntax:
                        case ConditionalExpressionSyntax:
                        case SwitchExpressionSyntax:
                            branches++;
                            break;
                    }
                }
            }

            var unused = new List<string>();
            var body = HasBody(symbol);
            if (body
                && symbol is IMethodSymbol methodSymbol
                && methodSymbol.MethodKind is MethodKind.Ordinary or MethodKind.Constructor)
            {
                foreach (var parameter in methodSymbol.Parameters)
                {
                    if (parameter.IsThis || parameter.Name is "_" or "args" or "sender" or "e" or "state")
                    {
                        continue;
                    }

                    if (!usedParameterNames.Contains(parameter.Name))
                    {
                        unused.Add(parameter.Name);
                    }
                }
            }

            scan.Calls += calls;
            scan.Branches += branches;
            scan.Members.Add(new MemberScan(
                symbol,
                symbol is IMethodSymbol { MethodKind: MethodKind.Constructor } && symbol.ContainingType is { } owner
                    ? owner.Name
                    : symbol.Name,
                DirectionOf(symbol),
                KindOf(symbol),
                SignalOf(symbol),
                TypeNameOf(symbol),
                line,
                HasBody(symbol),
                calls,
                branches,
                targets,
                external,
                unused));

            if (symbol is IMethodSymbol { Name: "Main" })
            {
                scan.HasEntryPoint = true;
            }
        }

        if (type.BaseType is { SpecialType: not SpecialType.System_Object } baseType)
        {
            var name = baseType.OriginalDefinition.ToDisplayString();
            scan.ReferencedTypeNames.Add(name);
        }

        foreach (var @interface in type.Interfaces)
        {
            scan.ReferencedTypeNames.Add(@interface.OriginalDefinition.ToDisplayString());
        }

        return scan;
    }

    /// <summary>Members that become pins. Accessors and compiler-synthesised members are skipped.</summary>
    public static IEnumerable<ISymbol> DeclaredMembers(INamedTypeSymbol type)
    {
        foreach (var member in type.GetMembers())
        {
            if (member.IsImplicitlyDeclared || member is INamedTypeSymbol)
            {
                continue;
            }

            switch (member)
            {
                case IMethodSymbol method when method.MethodKind is MethodKind.PropertyGet or MethodKind.PropertySet
                    or MethodKind.EventAdd or MethodKind.EventRemove or MethodKind.EventRaise:
                    continue;
                case IMethodSymbol method when method.MethodKind is not (MethodKind.Ordinary or MethodKind.Constructor
                    or MethodKind.StaticConstructor or MethodKind.UserDefinedOperator or MethodKind.Conversion):
                    continue;
                case IMethodSymbol { AssociatedSymbol: not null }:
                    continue;
                case IMethodSymbol { IsOverride: true }:
                    // Overrides still carry their own body, so they stay as pins.
                    break;
            }

            yield return member;
        }
    }

    private static string DirectionOf(ISymbol symbol) => symbol switch
    {
        IMethodSymbol => "in",        // a call enters the IC
        _ => "out"                    // state leaves the IC
    };

    private static string KindOf(ISymbol symbol) => symbol switch
    {
        IMethodSymbol { MethodKind: MethodKind.Constructor } => "constructor",
        IMethodSymbol => "method",
        IPropertySymbol => "property",
        IFieldSymbol { IsConst: true } => "constant",
        IFieldSymbol => "field",
        IEventSymbol => "event",
        _ => "member"
    };

    private static SignalKind SignalOf(ISymbol symbol) => symbol switch
    {
        IMethodSymbol method => SignalTypes.From(method.ReturnType),
        IPropertySymbol property => SignalTypes.From(property.Type),
        IFieldSymbol field => SignalTypes.From(field.Type),
        IEventSymbol @event => SignalTypes.From(@event.Type),
        _ => SignalKind.Object
    };

    private static string TypeNameOf(ISymbol symbol) => symbol switch
    {
        IMethodSymbol method => SignalTypes.Describe(method.ReturnType),
        IPropertySymbol property => SignalTypes.Describe(property.Type),
        IFieldSymbol field => SignalTypes.Describe(field.Type),
        IEventSymbol @event => SignalTypes.Describe(@event.Type),
        _ => "object"
    };

    private static bool HasBody(ISymbol symbol) => symbol.DeclaringSyntaxReferences.Any(r =>
        r.GetSyntax() is BaseMethodDeclarationSyntax { Body: not null }
        or BaseMethodDeclarationSyntax { ExpressionBody: not null }
        or PropertyDeclarationSyntax { ExpressionBody: not null }
        or PropertyDeclarationSyntax { AccessorList: not null }
        or VariableDeclaratorSyntax { Initializer: not null }
        or ArrowExpressionClauseSyntax
        or ConstructorDeclarationSyntax);

    private static int LineOf(ISymbol symbol)
    {
        var location = symbol.Locations.FirstOrDefault(l => l.IsInSource);
        return location is null ? 0 : location.GetLineSpan().StartLinePosition.Line + 1;
    }
}
