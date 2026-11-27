using System.Collections.Concurrent;
using Microsoft.Build.Locator;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.MSBuild;

namespace GhostRig.Analysis;

/// <summary>
/// An open workspace: the loaded solution plus the MSBuild host that produced it.
/// Disposing releases the build host node, so sessions are cached and reused.
/// </summary>
public sealed class WorkspaceSession : IDisposable
{
    public required string Path { get; init; }

    public required string Name { get; init; }

    /// <summary>"solution" or "project" — how the workspace was opened.</summary>
    public required string LoadedFrom { get; init; }

    public required string RootDirectory { get; init; }

    public required MSBuildWorkspace Workspace { get; init; }

    public required Solution Solution { get; init; }

    public required IReadOnlyList<string> LoadWarnings { get; init; }

    public double LoadMilliseconds { get; init; }

    public DateTimeOffset LoadedAt { get; } = DateTimeOffset.UtcNow;

    public void Dispose() => Workspace.Dispose();
}

public static class WorkspaceLoader
{
    private static readonly object Gate = new();
    private static bool _registered;

    /// <summary>
    /// MSBuildLocator must run before any MSBuild type is touched. It binds the
    /// IDE to the installed .NET SDK, which is what resolves project references
    /// and PackageReferences for the analyzed workspace.
    /// </summary>
    public static void EnsureMsBuildRegistered()
    {
        lock (Gate)
        {
            if (_registered)
            {
                return;
            }

            if (!MSBuildLocator.IsRegistered)
            {
                var instances = MSBuildLocator.QueryVisualStudioInstances()
                    .OrderByDescending(i => i.Version)
                    .ToArray();

                if (instances.Length > 0)
                {
                    MSBuildLocator.RegisterInstance(instances[0]);
                }
                else
                {
                    MSBuildLocator.RegisterDefaults();
                }
            }

            _registered = true;
        }
    }

    /// <summary>Accepts a solution, a project, or a directory containing one.</summary>
    public static string ResolveTarget(string path)
    {
        if (string.IsNullOrWhiteSpace(path))
        {
            throw new ArgumentException("Workspace path is empty.", nameof(path));
        }

        var full = Path.GetFullPath(path);

        if (Directory.Exists(full))
        {
            var solution = Directory.EnumerateFiles(full, "*.sln")
                .Concat(Directory.EnumerateFiles(full, "*.slnx"))
                .OrderBy(f => f.Length)
                .FirstOrDefault();

            if (solution is not null)
            {
                return solution;
            }

            var project = Directory.EnumerateFiles(full, "*.csproj", SearchOption.AllDirectories)
                .OrderBy(f => f.Length)
                .FirstOrDefault();

            return project ?? throw new FileNotFoundException($"No solution or C# project found under '{full}'.");
        }

        if (!File.Exists(full))
        {
            throw new FileNotFoundException($"Workspace path does not exist: '{full}'.");
        }

        return full;
    }

    public static async Task<WorkspaceSession> LoadAsync(string path, CancellationToken cancellationToken = default)
    {
        EnsureMsBuildRegistered();

        var target = ResolveTarget(path);
        var isSolution = target.EndsWith(".sln", StringComparison.OrdinalIgnoreCase)
            || target.EndsWith(".slnx", StringComparison.OrdinalIgnoreCase);

        var warnings = new ConcurrentQueue<string>();
        var properties = new Dictionary<string, string>
        {
            ["Configuration"] = "Debug",
            ["DesignTimeBuild"] = "true",
            ["BuildProjectReferences"] = "false"
        };

        var workspace = MSBuildWorkspace.Create(properties);
        workspace.WorkspaceFailed += (_, e) =>
        {
            if (warnings.Count < 50)
            {
                warnings.Enqueue($"{e.Diagnostic.Kind}: {e.Diagnostic.Message}");
            }
        };

        var started = System.Diagnostics.Stopwatch.StartNew();

        try
        {
            Solution solution;
            if (isSolution)
            {
                solution = await workspace.OpenSolutionAsync(target, cancellationToken: cancellationToken);
            }
            else
            {
                var project = await workspace.OpenProjectAsync(target, cancellationToken: cancellationToken);
                solution = project.Solution;
            }

            started.Stop();

            var root = Path.GetDirectoryName(target) ?? Directory.GetCurrentDirectory();

            return new WorkspaceSession
            {
                Path = target,
                Name = Path.GetFileNameWithoutExtension(target),
                LoadedFrom = isSolution ? "solution" : "project",
                RootDirectory = root,
                Workspace = workspace,
                Solution = solution,
                LoadWarnings = warnings.ToArray(),
                LoadMilliseconds = started.Elapsed.TotalMilliseconds
            };
        }
        catch
        {
            workspace.Dispose();
            throw;
        }
    }
}
