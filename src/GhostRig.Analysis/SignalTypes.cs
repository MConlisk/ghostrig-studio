using GhostRig.Analysis.Model;
using Microsoft.CodeAnalysis;

namespace GhostRig.Analysis;

/// <summary>
/// Maps CLR types onto the CScript wire classes from the spec (§4), so the
/// renderer can colour every trace and pin deterministically.
/// </summary>
public static class SignalTypes
{
    public static SignalKind From(ITypeSymbol? type)
    {
        if (type is null)
        {
            return SignalKind.Void;
        }

        switch (type.SpecialType)
        {
            case SpecialType.System_Void:
                return SignalKind.Void;
            case SpecialType.System_Boolean:
                return SignalKind.Boolean;
            case SpecialType.System_Char:
            case SpecialType.System_String:
                return SignalKind.String;
            case SpecialType.System_Single:
            case SpecialType.System_Double:
            case SpecialType.System_Decimal:
                return SignalKind.Float;
            case SpecialType.System_Byte:
            case SpecialType.System_SByte:
            case SpecialType.System_Int16:
            case SpecialType.System_UInt16:
            case SpecialType.System_Int32:
            case SpecialType.System_UInt32:
            case SpecialType.System_Int64:
            case SpecialType.System_UInt64:
                return SignalKind.Integer;
            case SpecialType.System_Object:
                return SignalKind.Object;
        }

        if (type is IArrayTypeSymbol)
        {
            return SignalKind.Array;
        }

        if (type is INamedTypeSymbol named)
        {
            var definition = named.OriginalDefinition;
            var ns = definition.ContainingNamespace?.ToDisplayString() ?? string.Empty;

            if (ns == "System.Threading.Tasks" && definition.Name is "Task" or "ValueTask")
            {
                return SignalKind.Task;
            }

            if (definition.SpecialType == SpecialType.System_Collections_IEnumerable
                || definition.SpecialType == SpecialType.System_Collections_Generic_IEnumerable_T
                || definition.Name is "List" or "IReadOnlyList" or "IList" or "HashSet"
                || definition.Name.StartsWith("IReadOnlyCollection", StringComparison.Ordinal))
            {
                return SignalKind.Array;
            }
        }

        return SignalKind.Object;
    }

    public static string Describe(ITypeSymbol? type) => type switch
    {
        null => "void",
        IArrayTypeSymbol array => $"{array.ElementType.Name}[]",
        INamedTypeSymbol named when named.IsGenericType =>
            $"{named.Name}<{string.Join(", ", named.TypeArguments.Select(t => t.Name))}>",
        _ => type.Name
    };

    public static string KindOf(INamedTypeSymbol symbol) => symbol.TypeKind switch
    {
        TypeKind.Enum => "enum",
        TypeKind.Interface => "interface",
        TypeKind.Struct => symbol.IsRecord ? "record struct" : "struct",
        TypeKind.Class => symbol.IsRecord ? "record" : "class",
        TypeKind.Delegate => "delegate",
        _ => symbol.TypeKind.ToString().ToLowerInvariant()
    };

    /// <summary>First sentence of the XML doc comment, or a synthesised line.</summary>
    public static string SummaryOf(ISymbol symbol)
    {
        var xml = symbol.GetDocumentationCommentXml();
        if (!string.IsNullOrWhiteSpace(xml))
        {
            var start = xml.IndexOf("<summary>", StringComparison.Ordinal);
            if (start >= 0)
            {
                start += "<summary>".Length;
                var end = xml.IndexOf("</summary>", start, StringComparison.Ordinal);
                if (end > start)
                {
                    var text = xml[start..end];
                    text = string.Join(' ', text.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries));
                    return text.Length > 180 ? text[..180] + "…" : text;
                }
            }
        }

        return symbol is INamedTypeSymbol named
            ? $"{KindOf(named)} {named.Name}"
            : $"{symbol.Kind.ToString().ToLowerInvariant()} {symbol.Name}";
    }
}
