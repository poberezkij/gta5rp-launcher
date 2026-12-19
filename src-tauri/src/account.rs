//! Browser OAuth handoff. Provider credentials and launcher session keys never enter the webview.
use crate::{platform::wide, State, Window};
use reqwest::{blocking::Client, redirect::Policy};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    io::{BufRead, BufReader, Write},
    net::{TcpListener, TcpStream},
    sync::{
        atomic::{AtomicU64, Ordering},
        Mutex,
    },
    time::{Duration, Instant},
};
use uuid::Uuid;
use windows_sys::Win32::Security::Credentials::*;

const URL: &str = "https://5rphub.ru/v1/accounts/";
const TARGET: &str = "5RP Hub/Launcher/session-v1";
static SERIAL: Mutex<()> = Mutex::new(());
static CANCEL: AtomicU64 = AtomicU64::new(0);
type Reply = Result<Value, &'static str>;

fn valid(value: &str) -> bool {
    value.len() == 64
        && value
            .bytes()
            .all(|c| c.is_ascii_hexdigit() && !c.is_ascii_uppercase())
}

fn credential(target: &str) -> Result<Option<String>, &'static str> {
    let mut entry = std::ptr::null_mut();
    unsafe {
        if CredReadW(wide(target).as_ptr(), CRED_TYPE_GENERIC, 0, &mut entry) == 0 {
            return if std::io::Error::last_os_error().raw_os_error() == Some(1168) {
                Ok(None)
            } else {
                Err("storage")
            };
        }
        let value = if (*entry).CredentialBlobSize == 64 && !(*entry).CredentialBlob.is_null() {
            std::str::from_utf8(std::slice::from_raw_parts((*entry).CredentialBlob, 64))
                .ok()
                .filter(|value| valid(value))
                .map(str::to_owned)
        } else {
            None
        };
        CredFree(entry.cast());
        value.map(Some).ok_or("storage")
    }
}

fn save(target: &str, value: &str) -> Result<(), &'static str> {
    if !valid(value) {
        return Err("storage");
    }
    let mut name = wide(target);
    let mut bytes = value.as_bytes().to_vec();
    let entry = CREDENTIALW {
        Type: CRED_TYPE_GENERIC,
        TargetName: name.as_mut_ptr(),
        CredentialBlob: bytes.as_mut_ptr(),
        CredentialBlobSize: bytes.len() as u32,
        Persist: CRED_PERSIST_LOCAL_MACHINE,
        ..Default::default()
    };
    if unsafe { CredWriteW(&entry, 0) } == 0 {
        return Err("storage");
    }
    Ok(())
}

fn forget(target: &str) -> Result<(), &'static str> {
    if unsafe { CredDeleteW(wide(target).as_ptr(), CRED_TYPE_GENERIC, 0) } == 0
        && std::io::Error::last_os_error().raw_os_error() != Some(1168)
    {
        return Err("storage");
    }
    Ok(())
}

fn post(client: &Client, op: &str, token: Option<&str>, body: &Value) -> Reply {
    let mut request = client.post(format!("{URL}{op}")).json(body);
    if let Some(key) = token {
        request = request.bearer_auth(key)
    }
    let response = request.send().map_err(|_| "offline")?;
    match response.status().as_u16() {
        200 => response.json().map_err(|_| "offline"),
        401 => Err("expired"),
        409 => Err("conflict"),
        429 => Err("limit"),
        400 | 413 => Err("invalid"),
        _ => Err("offline"),
    }
}

fn callback(stream: &TcpStream, port: u16) -> Option<String> {
    use std::io::Read;
    stream
        .set_read_timeout(Some(Duration::from_millis(600)))
        .ok()?;
    let mut reader = BufReader::new(stream.take(8192));
    let mut line = String::new();
    reader.read_line(&mut line).ok()?;
    let path = line
        .strip_prefix("GET /discord?")?
        .strip_suffix(" HTTP/1.1\r\n")?
        .to_owned();
    let expected = format!("127.0.0.1:{port}");
    let mut host = false;
    for header in reader.lines() {
        let text = header.ok()?;
        if text.is_empty() {
            return host.then_some(path);
        }
        let (key, value) = text.split_once(':')?;
        if key.eq_ignore_ascii_case("host") {
            host = value.trim() == expected;
        }
    }
    None
}

fn browser(stream: &mut TcpStream, message: &str) {
    let _ = stream.set_write_timeout(Some(Duration::from_secs(1)));
    let body=format!("<!doctype html><html lang=ru><meta charset=utf-8><title>5RP Hub</title><style>body{{margin:0;display:grid;place-items:center;min-height:100vh;background:#101114;color:#f6f6f8;font:17px system-ui;text-align:center}}b{{color:#ff8a36}}main{{max-width:440px;padding:24px}}</style><main><b>5RP Hub</b><h2>{message}</h2>Можно закрыть вкладку и вернуться в лаунчер.</main></html>");
    let _=write!(stream,"HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nCache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nContent-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",body.len());
}

fn login(client: &Client, attempt: u64) -> Reply {
    let socket = TcpListener::bind(("127.0.0.1", 0)).map_err(|_| "browser")?;
    let port = socket.local_addr().map_err(|_| "browser")?.port();
    socket.set_nonblocking(true).map_err(|_| "browser")?;
    let verifier = format!("{}{}", Uuid::new_v4().simple(), Uuid::new_v4().simple());
    let challenge = format!("{:x}", Sha256::digest(verifier.as_bytes()));
    let url = format!("{URL}start?port={port}&challenge={challenge}");
    crate::commands::open_link(&url).map_err(|_| "browser")?;
    let start = Instant::now();
    while start.elapsed() < Duration::from_secs(180) {
        if CANCEL.load(Ordering::Acquire) != attempt {
            return Err("cancelled");
        }
        let mut stream = match socket.accept() {
            Ok((s, _)) => s,
            Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                std::thread::sleep(Duration::from_millis(75));
                continue;
            }
            Err(_) => return Err("browser"),
        };
        let Some(path) = callback(&stream, port) else {
            continue;
        };
        if path == "cancel=1" {
            browser(&mut stream, "Вход отменён");
            return Err("cancelled");
        }
        if path == "failure=1" {
            browser(&mut stream, "Discord не подтвердил вход");
            return Err("discord");
        }
        let Some(ticket) = path.strip_prefix("ticket=").filter(|k| valid(k)) else {
            continue;
        };
        let result = post(
            client,
            "exchange",
            None,
            &json!({"verifier":verifier,"ticket":ticket}),
        );
        let Some(token) = result
            .as_ref()
            .ok()
            .and_then(|v| v.get("token"))
            .and_then(Value::as_str)
            .filter(|k| valid(k))
        else {
            browser(&mut stream, "Вход не завершён");
            return Err("discord");
        };
        let cancelled = CANCEL.load(Ordering::Acquire) != attempt;
        if cancelled || save(TARGET, token).is_err() {
            browser(&mut stream, "Вход не завершён");
            let _ = post(client, "logout", Some(token), &json!({}));
            return Err(if cancelled { "cancelled" } else { "storage" });
        }
        browser(&mut stream, "Вы вошли через Discord");
        return post(client, "me", Some(token), &json!({}));
    }
    Err("timeout")
}

fn run(op: &str, data: &Value, attempt: u64) -> Reply {
    let _guard = SERIAL.try_lock().map_err(|_| "busy")?;
    let token = credential(TARGET)?;
    if op == "forget" {
        forget(TARGET)?;
        return Ok(Value::Null);
    }
    if token.is_none() && op == "me" {
        return Ok(Value::Null);
    }
    let client = Client::builder()
        .https_only(true)
        .redirect(Policy::none())
        .timeout(Duration::from_secs(10))
        .build()
        .map_err(|_| "offline")?;
    if op == "login" && token.is_none() {
        return login(&client, attempt);
    }
    let key = token.ok_or("expired")?;
    let op = if op == "login" { "me" } else { op };
    let result = post(&client, op, Some(&key), data);
    if matches!(result, Err("expired")) || (result.is_ok() && matches!(op, "logout" | "delete")) {
        forget(TARGET)?;
        return if result.is_err() && op != "me" {
            Err("expired")
        } else {
            Ok(Value::Null)
        };
    }
    result
}

#[tauri::command]
pub(crate) async fn account(
    window: Window,
    state: tauri::State<'_, State>,
    op: String,
    data: Value,
) -> Result<Value, String> {
    if window.label() != "main"
        || !state.accepted.load(Ordering::Acquire)
        || !matches!(
            op.as_str(),
            "me" | "login"
                | "cancel"
                | "forget"
                | "backup"
                | "restore"
                | "clear"
                | "logout"
                | "revoke"
                | "delete"
        )
        || !data.is_object()
        || data.to_string().len() > 8192
    {
        return Err("invalid".into());
    }
    if crate::preview() {
        return Ok(Value::Null);
    }
    if op == "cancel" {
        CANCEL.fetch_add(1, Ordering::AcqRel);
        return Ok(Value::Null);
    }
    let attempt = CANCEL.load(Ordering::Acquire);
    tauri::async_runtime::spawn_blocking(move || run(&op, &data, attempt))
        .await
        .map_err(|_| "offline")?
        .map_err(String::from)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn temporary_credential_roundtrip() {
        let name = format!("5RP Hub/Test/{}", Uuid::new_v4());
        let value = "af".repeat(32);
        assert!(save(&name, "invalid").is_err());
        save(&name, &value).unwrap();
        let actual = credential(&name);
        forget(&name).unwrap();
        assert_eq!(actual.unwrap(), Some(value));
        assert_eq!(credential(&name).unwrap(), None);
    }
    #[test]
    fn callback_host_must_match_local_port() {
        for expected in [false, true] {
            let socket = TcpListener::bind(("127.0.0.1", 0)).unwrap();
            let addr = socket.local_addr().unwrap();
            let mut s = TcpStream::connect(addr).unwrap();
            let host = if expected {
                addr.to_string()
            } else {
                "wrong.example".to_string()
            };
            write!(s, "GET /discord?cancel=1 HTTP/1.1\r\nHost: {host}\r\n\r\n").unwrap();
            assert_eq!(
                callback(&socket.accept().unwrap().0, addr.port()).is_some(),
                expected
            )
        }
    }
}
