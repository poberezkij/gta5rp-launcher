using System.Text;
using System.Text.Json;
using System.Globalization;
using System.Text.RegularExpressions;
using System.Xml.Linq;

partial class Launcher
{
    const string DevBlogUrl="https://wiki.gta5rp.com/dev-blog";
    bool loadingBlog;
    record Patch(string id,string date,string title,string[] lines,int count);

    static IEnumerable<Patch> ReadBlog(string page) {
        // Only the rendered articles are needed. Never execute scripts or forward HTML.
        foreach(Match m in Regex.Matches(page,@"<article\b[^>]*>.*?</article>",RegexOptions.Singleline,TimeSpan.FromSeconds(2))) {
            XElement article;
            try { article=XElement.Parse(m.Value); }
            catch(System.Xml.XmlException) { continue; }
            var anchor=(string?)article.Attribute("id");
            if(anchor==null || !Regex.IsMatch(anchor,@"^p-[0-9a-f]{24}\z"))continue;
            var time=article.Descendants("time").FirstOrDefault();
            var stamp=(string?)time?.Attribute("dateTime")??(string?)time?.Attribute("datetime");
            if(!DateTimeOffset.TryParse(stamp,out var published))continue;
            var lines=new List<string>();
            int count=0;
            XElement? previous=null;
            string title="";
            foreach(var item in article.Descendants("li")) {
                var value=item.Value.Trim();
                if(value.Length==0)continue;
                var group=item.Ancestors("section").FirstOrDefault()??article;
                if(previous!=group) {
                    var badge=group.Descendants("span").FirstOrDefault(s=>(string?)s.Attribute("class")=="dvb-c-badge");
                    var label=badge?.Elements("span").FirstOrDefault(s=>s.Attribute("class")==null)?.Value.Trim()
                        ??group.Descendants().FirstOrDefault(s=>(string?)s.Attribute("class")=="dvb-c-heading")?.Value.Trim()
                        ??"Изменения";
                    lines.Add(label);
                    previous=group;
                }
                if(count++==0)title=value;
                lines.Add("- "+value);
            }
            if(count==0)continue;
            var date=published.ToOffset(TimeSpan.FromHours(3)).ToString("yyyy-MM-dd");
            yield return new(anchor,date,title,lines.ToArray(),count);
        }
    }

    static Patch[] ReadArchive(string html) {
        // Next.js splits the public archive across JSON strings. Decode data only.
        const string prefix="self.__next_f.push([1,";
        var stream=new StringBuilder();
        int at=0;
        while((at=html.IndexOf(prefix,at,StringComparison.Ordinal))>=0) {
            at+=prefix.Length;
            var end=html.IndexOf("</script>",at,StringComparison.Ordinal);
            if(end<0)break;
            var chunk=new Utf8JsonReader(Encoding.UTF8.GetBytes(html[at..end]));
            if(chunk.Read()&&chunk.TokenType==JsonTokenType.String)stream.Append(chunk.GetString());
            at=end;
        }
        // T records contain a hexadecimal UTF-8 byte length, not a character count.
        var text=new Dictionary<string,string>();
        ReadOnlySpan<byte> data=Encoding.UTF8.GetBytes(stream.ToString());
        while(!data.IsEmpty) {
            int colon=data.IndexOf((byte)':');
            if(colon<0 || colon+1>=data.Length)break;
            var id=Encoding.ASCII.GetString(data[..colon]);
            data=data[(colon+1)..];
            if(data[0]=='T'){
                int comma=data.IndexOf((byte)',');
                if(comma<2 || !int.TryParse(data[1..comma],NumberStyles.HexNumber,CultureInfo.InvariantCulture,out int size)
                    || size<0 || size>data.Length-comma-1)break;
                text["$"+id]=Encoding.UTF8.GetString(data.Slice(comma+1,size));
                data=data[(comma+1+size)..];
                continue;
            }
            int newline=data.IndexOf((byte)'\n');
            var row=newline<0?data:data[..newline];
            int start=row.IndexOf("\"entries\":["u8);
            if(start>=0) {
                var reader=new Utf8JsonReader(row[(start+10)..]);
                using var entries=JsonDocument.ParseValue(ref reader);
                var result=new List<Patch>();
                foreach(var entry in entries.RootElement.EnumerateArray()) {
                    if(!entry.TryGetProperty("id",out var key)||key.GetString() is not string uuid||
                       !Regex.IsMatch(uuid,@"^[a-f0-9]{24}\z")||
                       !entry.TryGetProperty("createdAt",out var date)||!date.TryGetDateTimeOffset(out var stamp)||
                       !entry.TryGetProperty("content",out var value)||value.GetString() is not string body)continue;
                    if(body.StartsWith('$')){
                        if(!text.TryGetValue(body,out var resolved))continue;
                        body=resolved;
                    }
                    var patch=ParsePatch("p-"+uuid,stamp,body);
                    if(patch!=null)result.Add(patch);
                }
                return result.DistinctBy(x=>x.id).OrderByDescending(x=>x.date).ToArray();
            }
            if(newline<0)break;
            data=data[(newline+1)..];
        }
        return [];
    }

    static Patch? ParsePatch(string id, DateTimeOffset stamp, string body) {
        var lines=new List<string>();
        var title="";
        string? heading="Изменения";
        int count=0;
        foreach(var row in body.Split('\n',StringSplitOptions.RemoveEmptyEntries|StringSplitOptions.TrimEntries)){
            var line=Regex.Replace(row,@"^[-•●▪–—]\s+","").Trim();
            var plain=line.Replace("**","").Trim();
            if(plain.Length==0)continue;
            if(line.StartsWith("**")&&line.EndsWith("**")&&plain.Length<95&&
                (plain.EndsWith(':')||plain.Equals("Обновления",StringComparison.OrdinalIgnoreCase))){
                if(heading!=null&&heading!="Изменения"){
                    if(count==0){lines.Add("Изменения");title=heading;}
                    lines.Add("- "+heading);
                    count++;
                }
                heading=plain.TrimEnd(':').Trim();
                continue;
            }
            if(heading!=null){lines.Add(heading);heading=null;}
            if(count++==0)title=plain;
            lines.Add("- "+plain);
        }
        if(heading!=null&&heading!="Изменения"){
            if(count==0){lines.Add("Изменения");title=heading;}
            lines.Add("- "+heading);
        }
        if(lines.Count==0)return null;
        return new(id,stamp.ToOffset(TimeSpan.FromHours(3)).ToString("yyyy-MM-dd"),title,lines.ToArray(),
            lines.Count(l=>l.StartsWith("- ")));
    }

    async Task DevBlog() {
        if(loadingBlog)return;
        loadingBlog=true;
        try {
            var html=await http.GetStringAsync(DevBlogUrl);
            Patch[] patches;
            try { patches=await Task.Run(()=>ReadArchive(html)); }
            catch(Exception ex) when(ex is JsonException or InvalidOperationException) { patches=[]; }
            if(patches.Length==0)patches=ReadBlog(html).DistinctBy(x=>x.id).ToArray();
            if(IsDisposed)return;
            foreach(var patch in patches)links[patch.id]=DevBlogUrl+"#"+patch.id;
            Send(new {patches});
        } catch(Exception ex) when(ex is HttpRequestException or TaskCanceledException or RegexMatchTimeoutException) {
            if(!IsDisposed)Send(new {patches=Array.Empty<Patch>()});
        } finally { loadingBlog=false; }
    }
}
