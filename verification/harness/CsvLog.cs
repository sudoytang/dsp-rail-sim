using System.Globalization;
using System.IO;
using System.Text;

namespace EjectorHarness
{
    // Thread-safe buffered CSV writer. Game factory systems tick on worker threads,
    // and multiple ejectors can log concurrently.
    public sealed class CsvLog : System.IDisposable
    {
        private readonly object gate = new object();
        private readonly StreamWriter writer;
        private int pending;
        private bool disposed;

        public CsvLog(string path, string header)
        {
            Directory.CreateDirectory(Path.GetDirectoryName(path));
            writer = new StreamWriter(path, false, new UTF8Encoding(false), 1 << 16);
            writer.NewLine = "\n";
            writer.WriteLine(header);
        }

        public void Row(params object[] fields)
        {
            lock (gate)
            {
                if (disposed) return;
                for (int i = 0; i < fields.Length; i++)
                {
                    if (i > 0) writer.Write(',');
                    object f = fields[i];
                    writer.Write(f is double d
                        ? d.ToString("R", CultureInfo.InvariantCulture)
                        : f is float fl
                            ? fl.ToString("R", CultureInfo.InvariantCulture)
                            : System.Convert.ToString(f, CultureInfo.InvariantCulture));
                }
                writer.Write('\n');
                if (++pending >= 4096) { writer.Flush(); pending = 0; }
            }
        }

        public void Dispose()
        {
            lock (gate)
            {
                if (disposed) return;
                disposed = true;
                writer.Flush();
                writer.Dispose();
            }
        }
    }
}
