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

    async Task DevBlog() {
        if(loadingBlog)return;
        loadingBlog=true;
        try {
            var html=await http.GetStringAsync(DevBlogUrl);
            var patches=ReadBlog(html).DistinctBy(x=>x.id).Take(20).ToArray();
            if(IsDisposed)return;
            foreach(var patch in patches)links[patch.id]=DevBlogUrl+"#"+patch.id;
            Send(new {patches});
        } catch(Exception ex) when(ex is HttpRequestException or TaskCanceledException or RegexMatchTimeoutException) {
            if(!IsDisposed)Send(new {patches=Array.Empty<Patch>()});
        } finally { loadingBlog=false; }
    }
}
