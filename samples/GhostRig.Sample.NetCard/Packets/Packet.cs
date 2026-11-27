namespace GhostRig.Sample.NetCard.Packets;

/// <summary>
/// A fixed-size datagram produced by the network stack.
/// Ported from the Act I puzzle board: every packet is one bus submission
/// unless the driver batches them.
/// </summary>
public sealed class Packet
{
    public Packet(int port, byte[] payload)
    {
        Port = port;
        Payload = payload;
    }

    public int Port { get; }

    public byte[] Payload { get; }

    public int Size => Payload.Length;

    public override string ToString() => $"PKT[{Port}:{Size}B]";

    public static Packet[] BuildQueue(int count)
    {
        var queue = new Packet[count];
        for (var i = 0; i < count; i++)
        {
            queue[i] = new Packet(7000 + i, new byte[64]);
        }

        return queue;
    }
}
