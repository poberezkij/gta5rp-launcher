//! One HTTP client per flush, only allocated when a consented, valid event is ready.
use sentry::{protocol::Event, Client, ClientOptions, Transport};
use std::{
    sync::{
        atomic::{AtomicU64, Ordering},
        Arc,
    },
    time::Duration,
};

const DSN:&str="https://cd2d0fb6027c50556306d1e4b1e5a3c5@o4512620814401536.ingest.de.sentry.io/4512620830851152";

struct Delivery {
    dsn: sentry::types::Dsn,
    http: reqwest::blocking::Client,
    result: AtomicU64,
}
impl Transport for Delivery {
    fn send_envelope(&self, envelope: sentry::Envelope) {
        let dsn = &self.dsn;
        let mut bytes = Vec::new();
        if envelope.to_writer(&mut bytes).is_err() {
            return;
        }
        if let Ok(res) = self
            .http
            .post(dsn.envelope_api_url())
            .header("X-Sentry-Auth", dsn.to_auth(None).to_string())
            .header("Content-Type", "application/x-sentry-envelope")
            .body(bytes)
            .send()
        {
            let status = res.status();
            let delay = if status.is_success() {
                0
            } else if status.as_u16() == 429 {
                res.headers()
                    .get("retry-after")
                    .and_then(|v| v.to_str().ok()?.parse().ok())
                    .unwrap_or(300_u64)
                    .max(2)
            } else if matches!(status.as_u16(), 400 | 413 | 422) {
                1
            } else {
                120
            };
            self.result.store(delay, Ordering::Release);
        }
    }
}

// The transport is synchronous. Reset the outcome before every event so
// a send failure cannot inherit a previous successful delivery.
pub(super) fn batch() -> impl FnMut(Event<'static>) -> u64 {
    let mut sender = None;
    move |event| {
        if sender.is_none() {
            sender = connect();
        }
        let Some((client, transport)) = &sender else {
            return 120;
        };
        transport.result.store(120, Ordering::Release);
        client.capture_event(event, None);
        transport.result.load(Ordering::Acquire)
    }
}

fn connect() -> Option<(Client, Arc<Delivery>)> {
    let http = reqwest::blocking::Client::builder()
        .https_only(true)
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(8))
        .build()
        .ok()?;
    let transport = Arc::new(Delivery {
        dsn: DSN.parse().ok()?,
        http,
        result: AtomicU64::new(120),
    });
    let mut options = ClientOptions::default();
    options.dsn = Some(transport.dsn.clone());
    options.transport = Some(Arc::new(transport.clone()));
    options.default_integrations = false;
    options.send_default_pii = false;
    Some((Client::from_config(options), transport))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn report_destination() {
        let dsn = DSN.parse::<sentry::types::Dsn>().unwrap();
        assert_eq!(dsn.envelope_api_url().scheme(), "https");
        assert!(dsn
            .envelope_api_url()
            .host_str()
            .unwrap()
            .ends_with(".sentry.io"));
        assert!(dsn.secret_key().is_none());
    }
}
