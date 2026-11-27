using GhostRig.Sample.NetCard.Hardware;
using GhostRig.Sample.NetCard.Packets;

namespace GhostRig.Sample.NetCard.Driver;

public enum TransferMode
{
    Polled,
    DirectMemoryAccess
}

/// <summary>The driver contract from GHOSTRIG Doc 5 §11.</summary>
public interface INetDriver
{
    string Name { get; }

    string Version { get; }

    int SendQueue(IReadOnlyList<Packet> queue, TransferMode mode);
}

/// <summary>
/// Act I stock driver. The polled path submits one hardware command per
/// packet; the DMA path folds the queue into a single submission. Same
/// semantics, very different bus cost.
/// </summary>
public sealed class PacketDriver : INetDriver
{
    private readonly NetCardDevice _device;

    public PacketDriver(NetCardDevice device)
    {
        _device = device;
    }

    public string Name => "Kestrel OM-1";

    public string Version => "1.0.4-stock";

    public int SendQueue(IReadOnlyList<Packet> queue, TransferMode mode)
    {
        if (queue.Count == 0)
        {
            return 0;
        }

        return mode == TransferMode.DirectMemoryAccess
            ? SubmitBatch(queue)
            : SubmitPolled(queue);
    }

    private int SubmitPolled(IReadOnlyList<Packet> queue)
    {
        foreach (var packet in queue)
        {
            _device.SendPacket(packet);
        }

        return _device.PacketsSent;
    }

    private int SubmitBatch(IReadOnlyList<Packet> queue)
    {
        _device.SendPacketBatch(queue);
        return _device.PacketsSent;
    }

    /// <summary>Diagnostic helper kept from the stock build; nothing calls it.</summary>
    private bool ProbeLink(string iface)
    {
        return iface.Length > 0 && _device.DeviceCommands >= 0;
    }
}
