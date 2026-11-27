using GhostRig.Sample.NetCard.Driver;
using GhostRig.Sample.NetCard.Hardware;
using GhostRig.Sample.NetCard.Packets;

namespace GhostRig.Sample.NetCard;

/// <summary>
/// Act I harness: runs the same eight-packet queue through the polled and
/// DMA paths and reports the bus cost of each.
/// </summary>
public static class Program
{
    public static int Main(string[] args)
    {
        var queue = Packet.BuildQueue(8);

        var polled = Measure(queue, TransferMode.Polled);
        var dma = Measure(queue, TransferMode.DirectMemoryAccess);

        Console.WriteLine($"Queue            : {queue.Length} packets");
        Console.WriteLine($"Polled path      : {polled.Commands,3} commands, {polled.Cycles,6} bus cycles");
        Console.WriteLine($"DMA path         : {dma.Commands,3} commands, {dma.Cycles,6} bus cycles");
        Console.WriteLine($"Savings          : {polled.Cycles - dma.Cycles,6} cycles");
        Console.WriteLine($"Telemetry        : {dma.Telemetry}");

        return 0;
    }

    private static (int Sent, int Commands, int Cycles, string Telemetry) Measure(Packet[] queue, TransferMode mode)
    {
        var device = new NetCardDevice();
        var driver = new PacketDriver(device);

        var sent = driver.SendQueue(queue, mode);
        return (sent, device.DeviceCommands, device.BusCycles, device.DescribeTelemetry(0));
    }

    /// <summary>Left over from the stock harness, never invoked.</summary>
    private static void PrintBanner(string version, int width)
    {
        Console.WriteLine($"Kestrel {version}".PadRight(width, '='));
    }
}
