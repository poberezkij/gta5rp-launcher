use super::*;

// Small synthetic responses only. No account data, API keys or live requests.
const HOME: &str = r#"<script id="__NEXT_DATA__" type="application/json">
{"props":{"pageProps":{"values":{"servers":[{"id":26,"name":"Mirror","status":true,"players":132,"max_players":100,"host":"example.gta5rp.com","port":22005}],
"news":{"data":[{"alias":"update","id":123,"title":"Новость","published_at":"2026-01-03","img_link":"preview","game_img_link":"full"}]}}}}}
</script>"#;
const BLOG_HTML: &str = r#"<script>self.__next_f.push([1,"4:{\"entries\":[{\"id\":\"0123456789abcdef01234567\",\"createdAt\":\"2026-01-01T22:00:00Z\",\"content\":\"- Обновление\"}]}"])</script>"#;

#[test]
fn portal_shapes_and_dates() -> Result<()> {
    let state = State::default();
    let data = parse_page(&state, false, HOME)?;
    assert_eq!(data["list"][0]["id"], "server26");
    assert_eq!(data["list"][0]["players"], 132);
    assert_eq!(data["news"][0]["large"], "full");
    assert_eq!(parse_page(&state, true, HOME)?["project"], data["news"]);
    let posts = archive(BLOG_HTML)?;
    assert_eq!(posts[0]["date"], "2026-01-02");
    assert_eq!(posts[0]["title"], "Обновление");
    Ok(())
}

#[test]
fn broken_portal_is_not_a_network_outage() {
    let state = State::default();
    for doc in [
        "<html/>".into(),
        HOME.replace("pageProps", "newProps"),
        HOME.replace("max_players", "capacity"),
        HOME.replace("example.gta5rp.com", "invalid.example"),
        HOME.replace("22005", "65536"),
        HOME.replace("132", "null"),
        HOME.replace("true", "0"),
    ] {
        assert_eq!(
            issue(&parse_page(&state, false, &doc).unwrap_err()),
            "format"
        );
    }
    assert!(state.servers.lock().unwrap().is_empty());
    assert!(parse_page(&state, true, &HOME.replace("published_at", "date")).is_err());
    assert!(archive(&BLOG_HTML.replace("entries", "changed")).is_err());
    let io = std::io::Error::from(std::io::ErrorKind::TimedOut);
    assert_eq!(issue(&io.into()), "network");
    let response: reqwest::blocking::Response = tauri::http::Response::builder()
        .status(503)
        .body(String::new())
        .unwrap()
        .into();
    assert_eq!(
        issue(&response.error_for_status().unwrap_err().into()),
        "site"
    );
}

#[test]
fn article_uses_response_body_and_keeps_video() -> Result<()> {
    let url = "https://gta5rp.com/news/update";
    let (lines, video) = article_content(url, |requested| {
        assert_eq!(requested, url);
        let doc = json!({"props":{"pageProps":{"values":{"article":{
            "text":r#"<p> A    &amp;  B </p><p>   </p><p>C</p><iframe src="//www.youtube.com/embed/0gOSGfqpLfU"></iframe>"#
        }}}}});
        Ok(format!(r#"<script id="__NEXT_DATA__">{doc}</script>"#))
    })?;
    assert_eq!(lines, ["A & B", "C"]);
    assert_eq!(video.as_deref(), Some("0gOSGfqpLfU"));
    assert!(article_content(url, |_| Ok(HOME.to_owned())).is_err());
    Ok(())
}

#[test]
#[ignore = "Downloads a current project article"]
fn live_article_from_project_feed() -> Result<()> {
    let state = State::default();
    let data = fetch(&state, true)?;
    let id = data["project"][0]["id"].as_str().context("Missing id")?;
    let story = excerpt(&state, id)?;
    assert_eq!(story["articleId"], id);
    assert!(story.get("savedStory").is_none());
    assert!(story["lines"][0].is_string() || story["video"].is_string());
    Ok(())
}
