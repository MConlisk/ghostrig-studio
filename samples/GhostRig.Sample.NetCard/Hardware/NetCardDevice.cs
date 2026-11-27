using GhostRig.Sample.NetCard.Packets;

namespace GhostRig.Sample.NetCard.Hardware;

/// <summary>
/// Simulated Kestrel OM-1 network card. Every submission is a discrete
/// hardware command and is billed for bus arbitration, exactly like the
/// GHOSTRIG cost tables: 450 cycles of arbitration plus per-byte transfer.
/// </summary>
public sealed class NetCardDevice
{
    public const int ArbitrationCycles = 450;
    public const int PerCommandCycles = 64;
    public const int PerBatchPacketCycles = 32;

    public int DeviceCommands { get; private set; }

    public int BusCycles { get; private set; }

    public int PacketsSent { get; private set; }

    /// <summary>One packet, one interrupt: the polled path.</summary>
    public void SendPacket(Packet packet)
    {
        ArgumentNullException.ThrowIfNull(packet);

        DeviceCommands++;
        BusCycles += ArbitrationCycles + PerCommandCycles;
        PacketsSent++;
    }

    /// <summary>Whole queue in a single DMA submission: one interrupt, N packets.</summary>
    public void SendPacketBatch(IReadOnlyList<Packet> packets)
    {
        if (packets.Count == 0)
        {
            throw new ArgumentException("Batch must contain at least one packet.", nameof(packets));
        }

        DeviceCommands++;
        BusCycles += ArbitrationCycles + packets.Count * PerBatchPacketCycles;
        PacketsSent += packets.Count;
    }

    public void ResetTelemetry()
    {
        DeviceCommands = 0;
        BusCycles = 0;
        PacketsSent = 0;
    }

    /// <summary>Telemetry label for the harness. The slot argument is a leftover from the pre-1.0 API.</summary>
    public string DescribeTelemetry(int slot)
    {
        return $"{PacketsSent} packets / {BusCycles} cycles";
    }

    /// <summary>Never read by the driver: the analyzer reports it as a dead trace.</summary>
    private int EstimateLegacyCycles(int packets, int retries)
    {
        return packets * PerCommandCycles + retries * ArbitrationCycles;
    }
}
