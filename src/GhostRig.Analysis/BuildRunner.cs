using System.Diagnostics;
using GhostRig.Analysis.Model;

namespace GhostRig.Analysis;

/// <summary>Runs the real .NET build for the open workspace and captures its output.</summary>
public static class BuildRunner
{
    public static async Task<BuildResult> RunAsync(string target, string workingDirectory, CancellationToken cancellationToken = default)
    {
        var stopwatch = Stopwatch.StartNew();
        var output = new List<string>();

        var startInfo = new ProcessStartInfo("dotnet")
        {
            WorkingDirectory = workingDirectory,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            UseShellExecute = false,
            CreateNoWindow = true
        };

        startInfo.ArgumentList.Add("build");
        startInfo.ArgumentList.Add(target);
        startInfo.ArgumentList.Add("-nologo");
        startInfo.ArgumentList.Add("-v:minimal");
        startInfo.ArgumentList.Add("-clp:NoSummary");

        try
        {
            using var process = new Process { StartInfo = startInfo, EnableRaisingEvents = true };
            process.OutputDataReceived += (_, e) =>
            {
                if (!string.IsNullOrWhiteSpace(e.Data))
                {
                    lock (output)
                    {
                        output.Add(e.Data);
                    }
                }
            };
            process.ErrorDataReceived += (_, e) =>
            {
                if (!string.IsNullOrWhiteSpace(e.Data))
                {
                    lock (output)
                    {
                        output.Add(e.Data);
                    }
                }
            };

            process.Start();
            process.BeginOutputReadLine();
            process.BeginErrorReadLine();

            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
            timeout.CancelAfter(TimeSpan.FromMinutes(3));

            try
            {
                await process.WaitForExitAsync(timeout.Token).ConfigureAwait(false);
            }
            catch (OperationCanceledException)
            {
                try
                {
                    process.Kill(entireProcessTree: true);
                }
                catch (InvalidOperationException)
                {
                    // already exited
                }

                output.Add("Build cancelled after 3 minutes.");
                return new BuildResult(false, -1, target, output, stopwatch.Elapsed.TotalMilliseconds);
            }

            stopwatch.Stop();
            return new BuildResult(process.ExitCode == 0, process.ExitCode, target, output, stopwatch.Elapsed.TotalMilliseconds);
        }
        catch (Exception ex)
        {
            stopwatch.Stop();
            output.Add($"Build failed to start: {ex.Message}");
            return new BuildResult(false, -1, target, output, stopwatch.Elapsed.TotalMilliseconds);
        }
    }
}
