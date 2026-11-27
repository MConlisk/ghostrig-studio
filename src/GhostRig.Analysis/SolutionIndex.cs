using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.Text;

namespace GhostRig.Analysis;

/// <summary>
/// A type declared in the workspace, resolved to its document and compilation.
/// This is the unit the UI calls a board.
/// </summary>
public sealed class TypeEntry
{
    public required string Id { get; init; }

    public required INamedTypeSymbol Symbol { get; init; }

    public required Project Project { get; init; }

    public required Compilation Compilation { get; init; }

    public required Document Document { get; init; }

    public required string File { get; init; }

    public int Line { get; init; }

    public int EndLine { get; init; }

    public string DisplayName => Symbol.ToDisplayString();

    public string ProjectName => Project.Name;
}

/// <summary>
/// Index over an open solution: every source-declared type by id, plus the
/// per-project compilations. Built once per session and reused by every view.
/// </summary>
public sealed class SolutionIndex
{
    private readonly Dictionary<string, TypeEntry> _byId = new(StringComparer.Ordinal);
    private readonly Dictionary<string, TypeEntry> _byDisplayName = new(StringComparer.Ordinal);

    private SolutionIndex(WorkspaceSession session, IReadOnlyList<TypeEntry> types)
    {
        Session = session;
        Types = types;
    }

    public WorkspaceSession Session { get; }

    public IReadOnlyList<TypeEntry> Types { get; }

    public Solution Solution => Session.Solution;

    public IReadOnlyList<Project> Projects => Session.Solution.Projects.ToArray();

    public static async Task<SolutionIndex> BuildAsync(WorkspaceSession session, CancellationToken cancellationToken = default)
    {
        var entries = new List<TypeEntry>();

        foreach (var project in session.Solution.Projects)
        {
            cancellationToken.ThrowIfCancellationRequested();

            var compilation = await project.GetCompilationAsync(cancellationToken).ConfigureAwait(false);
            if (compilation is null)
            {
                continue;
            }

            foreach (var symbol in EnumerateTypes(compilation.Assembly.GlobalNamespace))
            {
                cancellationToken.ThrowIfCancellationRequested();

                var reference = symbol.DeclaringSyntaxReferences.FirstOrDefault();
                if (reference is null)
                {
                    continue;
                }

                var document = project.GetDocument(reference.SyntaxTree);
                if (document is null)
                {
                    continue;
                }

                var syntax = await reference.GetSyntaxAsync(cancellationToken).ConfigureAwait(false);
                var span = syntax.GetLocation().GetLineSpan();
                var file = reference.SyntaxTree.FilePath;

                entries.Add(new TypeEntry
                {
                    Id = MakeId(project.Name, symbol),
                    Symbol = symbol,
                    Project = project,
                    Compilation = compilation,
                    Document = document,
                    File = string.IsNullOrEmpty(file) ? document.FilePath ?? document.Name : file,
                    Line = span.StartLinePosition.Line + 1,
                    EndLine = span.EndLinePosition.Line + 1
                });
            }
        }

        var index = new SolutionIndex(session, entries);
        foreach (var entry in entries)
        {
            index._byId[entry.Id] = entry;
            index._byDisplayName[entry.DisplayName] = entry;
        }

        return index;
    }

    public TypeEntry? Find(string id)
    {
        if (_byId.TryGetValue(id, out var exact))
        {
            return exact;
        }

        // The UI may send a bare display name, or a URL-decoded variant.
        return _byDisplayName.TryGetValue(id, out var byName) ? byName
            : _byDisplayName.FirstOrDefault(kv => kv.Key.EndsWith("." + id, StringComparison.Ordinal)).Value;
    }

    public TypeEntry? FindByDisplayName(string displayName) =>
        _byDisplayName.TryGetValue(displayName, out var entry) ? entry : null;

    public static string MakeId(string projectName, INamedTypeSymbol symbol) => $"{projectName}::{symbol.ToDisplayString()}";

    public string RelativePath(string absolutePath)
    {
        var root = Session.RootDirectory;
        if (string.IsNullOrEmpty(root))
        {
            return absolutePath;
        }

        try
        {
            var relative = Path.GetRelativePath(root, absolutePath);
            return relative.StartsWith("..", StringComparison.Ordinal) ? absolutePath : relative;
        }
        catch (ArgumentException)
        {
            return absolutePath;
        }
    }

    public string AbsolutePath(string relativeOrAbsolute) =>
        Path.IsPathRooted(relativeOrAbsolute)
            ? relativeOrAbsolute
            : Path.GetFullPath(Path.Combine(Session.RootDirectory, relativeOrAbsolute));

    public async Task<SourceText?> ReadSourceAsync(string path, CancellationToken cancellationToken = default)
    {
        var absolute = AbsolutePath(path);
        var document = Session.Solution.Projects
            .SelectMany(p => p.Documents)
            .FirstOrDefault(d => string.Equals(d.FilePath, absolute, StringComparison.Ordinal));

        if (document is not null)
        {
            return await document.GetTextAsync(cancellationToken).ConfigureAwait(false);
        }

        return File.Exists(absolute)
            ? SourceText.From(await File.ReadAllTextAsync(absolute, cancellationToken).ConfigureAwait(false))
            : null;
    }

    private static IEnumerable<INamedTypeSymbol> EnumerateTypes(INamespaceOrTypeSymbol scope)
    {
        foreach (var member in scope.GetMembers())
        {
            if (member is INamespaceSymbol ns)
            {
                foreach (var nested in EnumerateTypes(ns))
                {
                    yield return nested;
                }

                continue;
            }

            if (member is not INamedTypeSymbol type)
            {
                continue;
            }

            if (type.Locations.Any(l => l.IsInSource))
            {
                yield return type;
            }

            foreach (var nested in EnumerateTypes(type))
            {
                yield return nested;
            }
        }
    }
}
