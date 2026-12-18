using System.Text.Json;
using System.Text;
using System.Xml.Linq;

internal static class ClientTheme
{
    // Only read these visual resources. Never load client scripts into WebView.
    static readonly string[] Names = [
        "logo.svg", "sprite.svg", "fonts/Gotham-Medium.woff2",
        "fonts/Gotham-Bold.woff2", "fonts/Gotham-Black.woff2"
    ];

    public static Dictionary<string,byte[]> Read(string launcher)
    {
        var assets = new Dictionary<string,byte[]>();
        try
        {
            if (!File.Exists(launcher)) return assets;
            var archive = Path.Combine(Path.GetDirectoryName(launcher)!, "gui", "resources", "app.asar");
            using var file = File.OpenRead(archive);
            using var reader = new BinaryReader(file);
            // ASAR stores two Pickles followed by the packed file contents.
            if (reader.ReadUInt32() != 4) return assets;
            long dataStart = 8L + reader.ReadUInt32();
            reader.ReadUInt32();
            int size = reader.ReadInt32();
            if (size is < 2 or > 4194304 || dataStart < 16L + size || dataStart > file.Length) return assets;
            using var header = JsonDocument.Parse(reader.ReadBytes(size));
            var root = header.RootElement;
            foreach (var part in new[] { ".vite", "renderer", "main_window" })
                root = root.GetProperty("files").GetProperty(part);
            foreach (var name in Names)
            {
                var entry = root;
                foreach (var part in name.Split('/'))
                    if (!entry.GetProperty("files").TryGetProperty(part, out entry)) break;
                if (entry.ValueKind != JsonValueKind.Object ||
                    !entry.TryGetProperty("offset", out var value) ||
                    !long.TryParse(value.GetString(), out long offset) || offset < 0) continue;
                int length = entry.GetProperty("size").GetInt32();
                if (length is < 1 or > 1048576 || offset > file.Length - dataStart - length) continue;
                file.Position = dataStart + offset;
                var bytes = reader.ReadBytes(length);
                if (bytes.Length == length) assets[name] = bytes;
            }
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or JsonException
            or KeyNotFoundException or InvalidOperationException or FormatException or ArgumentException)
        {
            return new();
        }
        if (assets.TryGetValue("logo.svg", out var logo))
        {
            var svg = Encoding.UTF8.GetString(logo);
            assets["logo-light.svg"] = Encoding.UTF8.GetBytes(
                svg.Replace("#ECEDF0", "#20232B", StringComparison.OrdinalIgnoreCase));
            // Keep the original SVG geometry, gradients and masks intact in each layer.
            try
            {
                var root = XElement.Parse(svg);
                var paths = root.Descendants(root.Name.Namespace + "path").ToArray();
                var letters = paths.Where(p => (string?)p.Attribute("fill") == "#ECEDF0").ToArray();
                var star = paths.Where(p => ((string?)p.Attribute("fill"))?.StartsWith("url(#") == true).ToArray();
                if (letters.Length > 0 && star.Length == 1)
                {
                    star[0].SetAttributeValue("opacity", "0");
                    var text = root.ToString(SaveOptions.DisableFormatting);
                    assets["letters.svg"] = Encoding.UTF8.GetBytes(text);
                    assets["letters-light.svg"] = Encoding.UTF8.GetBytes(text.Replace("#ECEDF0", "#20232B"));
                    star[0].SetAttributeValue("opacity", "1");
                    foreach (var letter in letters) letter.Remove();
                    assets["star.svg"] = Encoding.UTF8.GetBytes(root.ToString(SaveOptions.DisableFormatting));
                }
            }
            catch (System.Xml.XmlException) { /* Fall back to the full logo. */ }
        }
        return assets;
    }
}
