using System.Text.Json;
using GhostRig.Analysis;
using GhostRig.Analysis.Model;

var command = args.Length > 0 ? args[0] : "help";
var options = args.Skip(1).ToList();
var json = options.RemoveAll(a => a is "--json" or "-j") > 0;
var positional = options.Where(a => !a.StartsWith("-", StringComparison.Ordinal)).ToList();

if (command is "help" or "-h" or "--help")
{
    PrintHelp();
    return 0;
}

try
{
    switch (command)
    {
        case "atlas":
        {
            var analysis = await LoadAsync(positional.ElementAtOrDefault(0));
            if (json)
            {
                Console.WriteLine(JsonSerializer.Serialize(analysis.Atlas, GhostRigJson.Options));
                return 0;
            }

            PrintAtlas(analysis);
            return 0;
        }

        case "board":
        {
            if (positional.Count == 0)
            {
                Console.Error.WriteLine("usage: ghostrig board <TypeName> [workspace] [--json]");
                return 2;
            }

            var analysis = await LoadAsync(positional.ElementAtOrDefault(1));
            var entry = analysis.Index.Find(positional[0]);
            if (entry is null)
            {
                Console.Error.WriteLine($"Type '{positional[0]}' not found. Try 'ghostrig atlas'.");
                return 1;
            }

            var board = BoardBuilder.Build(analysis, entry);
            if (json)
            {
                Console.WriteLine(JsonSerializer.Serialize(board, GhostRigJson.Options));
                return 0;
            }

            PrintBoard(board);
            return 0;
        }

        case "netlist":
        {
            if (positional.Count == 0)
            {
                Console.Error.WriteLine("usage: ghostrig netlist <TypeName> [MemberName] [workspace] [--json]");
                return 2;
            }

            var analysis = await LoadAsync(positional.ElementAtOrDefault(2));
            var entry = analysis.Index.Find(positional[0]);
            if (entry is null)
            {
                Console.Error.WriteLine($"Type '{positional[0]}' not found.");
                return 1;
            }

            var netlist = NetlistBuilder.Build(analysis, entry, positional.ElementAtOrDefault(1) ?? string.Empty);
            if (netlist is null)
            {
                Console.Error.WriteLine("No member body found to build a netlist from.");
                return 1;
            }

            if (json)
            {
                Console.WriteLine(JsonSerializer.Serialize(netlist, GhostRigJson.Options));
                return 0;
            }

            PrintNetlist(netlist);
            return 0;
        }

        case "diagnostics":
        {
            var analysis = await LoadAsync(positional.ElementAtOrDefault(0));
            foreach (var fault in analysis.Faults)
            {
                Console.WriteLine($"{fault.Severity,-7} {fault.Code,-10} {fault.File}:{fault.Line}  {fault.Message}");
            }

            Console.WriteLine($"\n{analysis.Faults.Count} fault(s) across {analysis.Index.Types.Count} type(s).");
            return analysis.Faults.Any(f => f.Severity == "error") ? 1 : 0;
        }

        case "build":
        {
            var analysis = await LoadAsync(positional.ElementAtOrDefault(0));
            var session = analysis.Index.Session;
            var result = await BuildRunner.RunAsync(session.Path, session.RootDirectory);
            foreach (var line in result.Output)
            {
                Console.WriteLine(line);
            }

            Console.WriteLine(result.Success ? "BUILD OK" : $"BUILD FAILED ({result.ExitCode})");
            return result.Success ? 0 : 1;
        }

        default:
            Console.Error.WriteLine($"Unknown command '{command}'.");
            PrintHelp();
            return 2;
    }
}
catch (Exception ex)
{
    Console.Error.WriteLine($"ghostrig: {ex.Message}");
    return 1;
}

static async Task<SolutionAnalysis> LoadAsync(string? path)
{
    var target = path ?? DefaultWorkspace();
    Console.Error.WriteLine($"// loading {target}");
    var session = await WorkspaceLoader.LoadAsync(target);
    var index = await SolutionIndex.BuildAsync(session);
    return await SolutionAnalysis.BuildAsync(index);
}

static string DefaultWorkspace()
{
    var env = Environment.GetEnvironmentVariable("GHOSTRIG_WORKSPACE");
    if (!string.IsNullOrWhiteSpace(env))
    {
        return env;
    }

    var directory = new DirectoryInfo(AppContext.BaseDirectory);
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

static void PrintAtlas(SolutionAnalysis analysis)
{
    var atlas = analysis.Atlas;
    Console.WriteLine($"WORKSPACE {atlas.WorkspaceName}  ({atlas.LoadedFrom}, {atlas.LoadMilliseconds:F0} ms)");
    Console.WriteLine($"PROJECTS  {string.Join(", ", atlas.Projects)}");
    Console.WriteLine();
    Console.WriteLine($"{"PROJECT",-12} {"KIND",-8} {"MEMBERS",7} {"FAULTS",6}  TYPE");
    foreach (var type in atlas.Types.OrderBy(t => t.Project).ThenBy(t => t.Namespace).ThenBy(t => t.Name))
    {
        Console.WriteLine($"{type.Project,-12} {type.Kind,-8} {type.MemberCount,7} {type.FaultCount,6}  {type.Namespace}.{type.Name}");
    }

    Console.WriteLine();
    Console.WriteLine($"{atlas.Types.Count} types, {atlas.Edges.Count} traces, {atlas.Faults.Count} faults");
    var dead = atlas.Faults.Count(f => f.Code == "GHOST1001");
    var open = atlas.Faults.Count(f => f.Code == "GHOST1002");
    var errors = atlas.Faults.Count(f => f.Severity == "error");
    Console.WriteLine($"integrity: {dead} dead trace(s), {open} open pin(s); compiler: {errors} error(s)");
}

static void PrintBoard(BoardModel board)
{
    Console.WriteLine($"{board.Kind} {board.Namespace}.{board.Name}  [{board.Project}]");
    Console.WriteLine($"{board.File}:{board.Line}  {board.Summary}");
    Console.WriteLine();
    Console.WriteLine($"{"",-1}{"DIR",-4} {"SIGNAL",-10} {"KIND",-12} {"TYPE",-24} MEMBER");
    foreach (var pin in board.Pins.OrderBy(p => p.Line))
    {
        var flag = pin.Referenced ? " " : "!";
        Console.WriteLine($"{flag}{pin.Direction,-4} {pin.Signal,-10} {pin.MemberKind,-12} {pin.TypeName,-24} {pin.Name}");
    }

    Console.WriteLine();
    foreach (var trace in board.Traces)
    {
        Console.WriteLine($"trace  {trace.Signal,-10} {trace.FromPin.Split('#').Last()} -> {trace.ToPin.Split('#').Last()}");
    }

    foreach (var fault in board.Faults)
    {
        Console.WriteLine($"FAULT  {fault.Severity,-7} {fault.Code} {fault.Message}");
    }
}

static void PrintNetlist(NetlistModel netlist)
{
    Console.WriteLine($"{netlist.Signature}   [{netlist.TypeName}.{netlist.Name}]");
    Console.WriteLine($"{netlist.File}:{netlist.Line}");
    Console.WriteLine($"{netlist.Metrics.Steps} est. steps, {netlist.Metrics.Calls} calls, {netlist.Metrics.Branches} branches");
    Console.WriteLine();
    foreach (var node in netlist.Nodes)
    {
        var outgoing = node.Outgoing.Count == 0
            ? "-"
            : string.Join(", ", node.Outgoing.Select(e => $"{e.Target}({e.Label})"));

        Console.WriteLine($"{node.Id,-5} L{node.Line,-4} steps={node.Steps,-3} -> {outgoing}");
        foreach (var operation in node.Operations)
        {
            Console.WriteLine($"      | {operation}");
        }

        if (node.Branch is not null)
        {
            Console.WriteLine($"      ? {node.Branch}");
        }
    }

    foreach (var fault in netlist.Faults)
    {
        Console.WriteLine($"FAULT  {fault.Severity,-7} {fault.Code} {fault.Message}");
    }
}

static void PrintHelp()
{
    Console.WriteLine("""
        ghostrig — headless front-end for GHOSTRIG Studio (C# PCB IDE)

        usage:
          ghostrig atlas      [workspace] [--json]   type atlas + integrity report
          ghostrig board      <Type> [workspace]     pins, traces and faults of one type
          ghostrig netlist    <Type> [Member] [workspace]
                                                     control-flow netlist of one member
          ghostrig diagnostics [workspace]           all faults, compiler included
          ghostrig build      [workspace]            run dotnet build on the workspace

        workspace: .sln, .csproj or directory. Defaults to GHOSTRIG_WORKSPACE or
                   samples/GhostRig.Sample.NetCard.
        """);
}
