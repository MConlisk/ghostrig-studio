using GhostRig.Analysis;

namespace GhostRig.Server;

/// <summary>
/// Keeps one analyzed workspace in memory. Loading is serialized; a second
/// request for the same path reuses the analysis instead of re-opening MSBuild.
/// </summary>
public sealed class WorkspaceCache
{
    private readonly SemaphoreSlim _gate = new(1, 1);
    private SolutionAnalysis? _analysis;
    private string? _resolvedPath;

    public WorkspaceCache(string defaultWorkspace) => DefaultWorkspace = defaultWorkspace;

    public string DefaultWorkspace { get; }

    public string? CurrentPath => _resolvedPath;

    public string? CurrentWorkspacePath => _analysis?.Index.Session.Path;

    public async Task<SolutionAnalysis> GetAsync(string? path, CancellationToken cancellationToken)
    {
        var target = string.IsNullOrWhiteSpace(path) ? DefaultWorkspace : path;
        var resolved = WorkspaceLoader.ResolveTarget(target);

        await _gate.WaitAsync(cancellationToken).ConfigureAwait(false);
        try
        {
            if (_analysis is not null && string.Equals(_resolvedPath, resolved, StringComparison.Ordinal))
            {
                return _analysis;
            }

            return await LoadCoreAsync(resolved, cancellationToken).ConfigureAwait(false);
        }
        finally
        {
            _gate.Release();
        }
    }

    public async Task<SolutionAnalysis> RefreshAsync(CancellationToken cancellationToken)
    {
        await _gate.WaitAsync(cancellationToken).ConfigureAwait(false);
        try
        {
            return await LoadCoreAsync(_resolvedPath ?? DefaultWorkspace, cancellationToken).ConfigureAwait(false);
        }
        finally
        {
            _gate.Release();
        }
    }

    private async Task<SolutionAnalysis> LoadCoreAsync(string resolved, CancellationToken cancellationToken)
    {
        var previous = _analysis;
        _analysis = null;

        var session = await WorkspaceLoader.LoadAsync(resolved, cancellationToken).ConfigureAwait(false);
        try
        {
            var index = await SolutionIndex.BuildAsync(session, cancellationToken).ConfigureAwait(false);
            var analysis = await SolutionAnalysis.BuildAsync(index, cancellationToken).ConfigureAwait(false);

            _analysis = analysis;
            _resolvedPath = resolved;
            previous?.Index.Session.Dispose();
            return analysis;
        }
        catch
        {
            session.Dispose();
            throw;
        }
    }

    /// <summary>
    /// Finds the sample solution when no workspace was supplied: GHOSTRIG_WORKSPACE
    /// wins, then the nearest samples/NetCard project above the content root.
    /// </summary>
    public static string FindDefaultWorkspace(string contentRoot)
    {
        var env = Environment.GetEnvironmentVariable("GHOSTRIG_WORKSPACE");
        if (!string.IsNullOrWhiteSpace(env))
        {
            return env;
        }

        var directory = new DirectoryInfo(contentRoot);
        for (var i = 0; i < 8 && directory is not null; i++, directory = directory.Parent)
        {
            var candidate = Path.Combine(directory.FullName, "samples", "GhostRig.Sample.NetCard");
            if (Directory.Exists(candidate))
            {
                return candidate;
            }
        }

        return Directory.GetCurrentDirectory();
    }
}
