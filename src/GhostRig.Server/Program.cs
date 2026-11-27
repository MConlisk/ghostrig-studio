using System.Text.Json;
using System.Text.Json.Serialization;
using GhostRig.Analysis;
using GhostRig.Analysis.Model;
using GhostRig.Server;

var builder = WebApplication.CreateBuilder(new WebApplicationOptions { Args = args });

// One process serves both the API and the built IDE, on the documented port.
builder.WebHost.UseUrls(Environment.GetEnvironmentVariable("ASPNETCORE_URLS") ?? "http://0.0.0.0:3000");

builder.Services.ConfigureHttpJsonOptions(options =>
{
    options.SerializerOptions.PropertyNamingPolicy = JsonNamingPolicy.CamelCase;
    options.SerializerOptions.DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull;
    options.SerializerOptions.Converters.Add(new JsonStringEnumConverter(JsonNamingPolicy.CamelCase));
});

var app = builder.Build();
var cache = new WorkspaceCache(WorkspaceCache.FindDefaultWorkspace(app.Environment.ContentRootPath));

app.UseDefaultFiles();
app.UseStaticFiles();

app.MapGet("/api/health", () => Results.Ok(new
{
    status = "ok",
    workspace = cache.CurrentWorkspacePath,
    defaultWorkspace = cache.DefaultWorkspace
}));

app.MapGet("/api/atlas", async (string? path, CancellationToken cancellationToken) =>
    await GuardedAsync(async () =>
    {
        var analysis = await cache.GetAsync(path, cancellationToken);
        return Results.Ok(analysis.Atlas);
    }));

app.MapGet("/api/board/{**id}", async (string id, CancellationToken cancellationToken) =>
    await GuardedAsync(async () =>
    {
        var analysis = await cache.GetAsync(null, cancellationToken);
        var entry = analysis.Index.Find(id);
        if (entry is null)
        {
            return Results.NotFound(new { error = $"No type with id '{id}'." });
        }

        return Results.Ok(BoardBuilder.Build(analysis, entry));
    }));

app.MapGet("/api/netlist/{**id}", async (string id, string? member, CancellationToken cancellationToken) =>
    await GuardedAsync(async () =>
    {
        var analysis = await cache.GetAsync(null, cancellationToken);
        var entry = analysis.Index.Find(id);
        if (entry is null)
        {
            return Results.NotFound(new { error = $"No type with id '{id}'." });
        }

        var netlist = NetlistBuilder.Build(analysis, entry, member ?? string.Empty, cancellationToken);
        return netlist is null
            ? Results.NotFound(new { error = "No member body found for that member." })
            : Results.Ok(netlist);
    }));

app.MapGet("/api/source", async (string file, int line, CancellationToken cancellationToken, int context = 2000) =>
    await GuardedAsync(async () =>
    {
        var analysis = await cache.GetAsync(null, cancellationToken);
        var text = await analysis.Index.ReadSourceAsync(file, cancellationToken);
        if (text is null)
        {
            return Results.NotFound(new { error = $"Cannot read '{file}'." });
        }

        var lines = text.Lines.Select(l => l.ToString()).ToArray();
        var total = lines.Length;
        var window = Math.Max(40, Math.Min(context, total));

        // Centre a generous window on the requested line for big files.
        var start = Math.Max(0, Math.Min(line - 1, Math.Max(0, total - window)));
        var slice = lines.Skip(start).Take(window).ToArray();

        return Results.Ok(new SourceModel(
            analysis.Index.RelativePath(file),
            line,
            slice,
            start + 1,
            start + slice.Length));
    }));

app.MapPost("/api/build", async (CancellationToken cancellationToken) =>
    await GuardedAsync(async () =>
    {
        var analysis = await cache.GetAsync(null, cancellationToken);
        var session = analysis.Index.Session;
        var result = await BuildRunner.RunAsync(session.Path, session.RootDirectory, cancellationToken);
        return Results.Ok(result);
    }));

app.MapPost("/api/reload", async (CancellationToken cancellationToken) =>
    await GuardedAsync(async () =>
    {
        var analysis = await cache.RefreshAsync(cancellationToken);
        return Results.Ok(analysis.Atlas);
    }));

app.MapFallbackToFile("index.html");

app.Run();

static async Task<IResult> GuardedAsync(Func<Task<IResult>> action)
{
    try
    {
        return await action();
    }
    catch (FileNotFoundException ex)
    {
        return Results.BadRequest(new { error = ex.Message });
    }
    catch (Exception ex)
    {
        return Results.Problem(ex.Message, statusCode: 500);
    }
}
