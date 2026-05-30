use std::collections::BTreeMap;
use std::sync::Mutex;

use reqwest::Client;
use serde_json::Value;
use tauri::{AppHandle, Emitter, Listener, Manager, WebviewUrl, WebviewWindowBuilder};

use crate::config::ConfigState;
use crate::utils::get_str;

const API_ROOT: &str = "https://ws.audioscrobbler.com/2.0/";

#[derive(Default)]
pub struct ScrobblerState {
    last_scrobbled_video: Mutex<Option<String>>,
    now_playing_video: Mutex<Option<String>>,
    client: Mutex<Option<Client>>,
}

impl ScrobblerState {
    fn http_client(&self) -> Client {
        let mut guard = self.client.lock().unwrap();
        if guard.is_none() {
            *guard = Some(Client::new());
        }
        guard.as_ref().unwrap().clone()
    }
}

/// Last.fm api_sig: sort params by key, concat key+value (skip `format`/`callback`),
/// append secret, md5 hex. Mirrors createApiSig in services/lastfm.ts.
fn create_api_sig(params: &BTreeMap<String, String>, secret: &str) -> String {
    let mut sig = String::new();
    for (k, v) in params {
        if k == "format" || k == "callback" {
            continue;
        }
        sig.push_str(k);
        sig.push_str(v);
    }
    sig.push_str(secret);
    format!("{:x}", md5::compute(sig.as_bytes()))
}

fn lastfm_cfg(app: &AppHandle) -> Option<Value> {
    let state = app.state::<ConfigState>();
    let cfg = state.inner.lock().unwrap();
    cfg.get("plugins")
        .and_then(|p| p.get("scrobbler"))
        .and_then(|s| s.get("scrobblers"))
        .and_then(|s| s.get("lastfm"))
        .cloned()
}


/// auth.gettoken → token string.
async fn get_token(api_key: &str, secret: &str) -> Result<String, String> {
    let mut params = BTreeMap::new();
    params.insert("method".into(), "auth.gettoken".into());
    params.insert("api_key".into(), api_key.to_string());
    params.insert("format".into(), "json".into());
    let sig = create_api_sig(&params, secret);

    let client = reqwest::Client::new();
    let resp = client
        .get(API_ROOT)
        .query(&[
            ("method", "auth.gettoken"),
            ("api_key", api_key),
            ("format", "json"),
            ("api_sig", &sig),
        ])
        .send()
        .await
        .map_err(|e| e.to_string())?;
    let json: Value = resp.json().await.map_err(|e| e.to_string())?;
    json.get("token")
        .and_then(|t| t.as_str())
        .map(String::from)
        .ok_or_else(|| "no token in response".into())
}

/// auth.getsession (after user approves the token) → session key.
async fn get_session(api_key: &str, secret: &str, token: &str) -> Result<String, String> {
    let mut params = BTreeMap::new();
    params.insert("method".into(), "auth.getsession".into());
    params.insert("api_key".into(), api_key.to_string());
    params.insert("token".into(), token.to_string());
    let sig = create_api_sig(&params, secret);

    let client = reqwest::Client::new();
    let resp = client
        .get(API_ROOT)
        .query(&[
            ("method", "auth.getsession"),
            ("api_key", api_key),
            ("token", token),
            ("format", "json"),
            ("api_sig", &sig),
        ])
        .send()
        .await
        .map_err(|e| e.to_string())?;
    let json: Value = resp.json().await.map_err(|e| e.to_string())?;
    if let Some(err) = json.get("error") {
        return Err(format!("last.fm error {err}"));
    }
    json.get("session")
        .and_then(|s| s.get("key"))
        .and_then(|k| k.as_str())
        .map(String::from)
        .ok_or_else(|| "no session key".into())
}

/// Connect command (invoked from the settings UI): runs the full OAuth flow —
/// fetch token, open the Last.fm approve page in a child window, poll
/// auth.getsession until approved, then persist the session key to config.
#[tauri::command]
pub async fn scrobbler_lastfm_connect(app: AppHandle) -> Result<String, String> {
    let cfg = lastfm_cfg(&app).ok_or("lastfm config missing")?;
    let api_key = get_str(&cfg, "apiKey");
    let secret = get_str(&cfg, "secret");
    if api_key.is_empty() || secret.is_empty() {
        return Err("Set your Last.fm apiKey and secret first".into());
    }

    let token = get_token(&api_key, &secret).await?;

    // Open the approval page in a child window.
    let auth_url = format!(
        "https://www.last.fm/api/auth/?api_key={api_key}&token={token}"
    );
    let _ = WebviewWindowBuilder::new(
        &app,
        "lastfm-auth",
        WebviewUrl::External(auth_url.parse().map_err(|_| "bad auth url")?),
    )
    .title("Connect Last.fm")
    .inner_size(500.0, 640.0)
    .build()
    .map_err(|e| e.to_string())?;

    // Poll auth.getsession (succeeds once the user approves). ~2 min budget.
    for _ in 0..60 {
        tokio::time::sleep(std::time::Duration::from_secs(2)).await;
        if let Ok(session_key) = get_session(&api_key, &secret, &token).await {
            // Persist session key.
            let state = app.state::<ConfigState>();
            config_set_session(&state, &session_key);
            if let Some(win) = app.get_webview_window("lastfm-auth") {
                let _ = win.close();
            }
            let _ = app.emit("scrobbler:connected", true);
            return Ok(session_key);
        }
    }

    if let Some(win) = app.get_webview_window("lastfm-auth") {
        let _ = win.close();
    }
    Err("Timed out waiting for Last.fm approval".into())
}

fn config_set_session(state: &ConfigState, session_key: &str) {
    let partial = serde_json::json!({
        "scrobblers": { "lastfm": { "sessionKey": session_key } }
    });
    crate::config::merge_plugin_config(state, "scrobbler", &partial);
}

/// Send a signed POST to the Last.fm API (track.updateNowPlaying / track.scrobble).
async fn post_track(
    client: &Client,
    api_key: &str,
    secret: &str,
    session_key: &str,
    method: &str,
    song: &Value,
    timestamp: Option<i64>,
) {
    let title = get_str(song, "title");
    let artist = get_str(song, "artist");
    if title.is_empty() || artist.is_empty() {
        return;
    }
    let album = get_str(song, "album");
    let duration = song
        .get("songDuration")
        .and_then(|v| v.as_f64())
        .unwrap_or(0.0) as i64;

    let mut params: BTreeMap<String, String> = BTreeMap::new();
    params.insert("method".into(), method.into());
    params.insert("api_key".into(), api_key.to_string());
    params.insert("sk".into(), session_key.to_string());
    params.insert("track".into(), title);
    params.insert("artist".into(), artist);
    if !album.is_empty() {
        params.insert("album".into(), album);
    }
    if duration > 0 {
        params.insert("duration".into(), duration.to_string());
    }
    if let Some(ts) = timestamp {
        params.insert("timestamp".into(), ts.to_string());
    }
    let sig = create_api_sig(&params, secret);

    let mut form: Vec<(String, String)> = params.into_iter().collect();
    form.push(("api_sig".into(), sig));
    form.push(("format".into(), "json".into()));

    if let Err(e) = client.post(API_ROOT).form(&form).send().await {
        eprintln!("[pear] scrobbler post failed: {e}");
    }
}

/// Wire the scrobbler: subscribe to song-info, send now-playing immediately and
/// scrobble at the halfway/4-min mark. The listener is ALWAYS registered; the
/// `enabled` flag + lastfm credentials are checked LIVE per-event, so a panel
/// toggle/Connect + reload takes effect without restarting the Rust process.
/// Mirrors scrobbler/main.ts + services/lastfm.ts.
pub fn setup_scrobbler(app: &AppHandle) {
    app.manage(ScrobblerState::default());
    let handle = app.clone();

    app.listen("from-page::peard:update-song-info", move |event| {
        let Ok(payload) = serde_json::from_str::<Value>(event.payload()) else {
            return;
        };
        let Some(song) = payload.get("args").and_then(|a| a.get(0)).cloned() else {
            return;
        };

        let cfg = match lastfm_cfg(&handle) {
            Some(c) => c,
            None => return,
        };
        // Live enablement: the scrobbler plugin must be on (panel toggles the
        // top-level plugins.scrobbler.enabled) AND lastfm must be configured.
        let scrobbler_enabled = {
            let state = handle.state::<ConfigState>();
            let c = state.inner.lock().unwrap();
            c.get("plugins")
                .and_then(|p| p.get("scrobbler"))
                .and_then(|s| s.get("enabled"))
                .and_then(|v| v.as_bool())
                .unwrap_or(false)
        };
        if !scrobbler_enabled {
            return;
        }
        let api_key = get_str(&cfg, "apiKey");
        let secret = get_str(&cfg, "secret");
        let session_key = get_str(&cfg, "sessionKey");
        if api_key.is_empty() || secret.is_empty() || session_key.is_empty() {
            return;
        }
        if song.get("isPaused").and_then(|v| v.as_bool()).unwrap_or(false) {
            return;
        }

        let video_id = get_str(&song, "videoId");
        let duration = song
            .get("songDuration")
            .and_then(|v| v.as_f64())
            .unwrap_or(0.0);
        let elapsed = song
            .get("elapsedSeconds")
            .and_then(|v| v.as_f64())
            .unwrap_or(0.0);

        let state = handle.state::<ScrobblerState>();

        // Now-playing: once per new song.
        let send_now_playing = {
            let mut np = state.now_playing_video.lock().unwrap();
            if np.as_deref() != Some(video_id.as_str()) {
                *np = Some(video_id.clone());
                true
            } else {
                false
            }
        };
        if send_now_playing {
            let (ak, sec, sk, s, c) =
                (api_key.clone(), secret.clone(), session_key.clone(), song.clone(), state.http_client());
            tauri::async_runtime::spawn(async move {
                post_track(&c, &ak, &sec, &sk, "track.updateNowPlaying", &s, None).await;
            });
        }

        // Scrobble: at halfway or 4-min mark, once per song.
        let scrobble_time = (duration / 2.0).ceil().min(4.0 * 60.0);
        if duration > 0.0 && elapsed >= scrobble_time {
            let already = {
                let mut last = state.last_scrobbled_video.lock().unwrap();
                if last.as_deref() == Some(video_id.as_str()) {
                    true
                } else {
                    *last = Some(video_id.clone());
                    false
                }
            };
            if !already {
                let ts = (std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .map(|d| d.as_secs() as i64)
                    .unwrap_or(0))
                    - elapsed as i64;
                let (ak, sec, sk, s, c) =
                    (api_key.clone(), secret.clone(), session_key.clone(), song.clone(), state.http_client());
                tauri::async_runtime::spawn(async move {
                    post_track(&c, &ak, &sec, &sk, "track.scrobble", &s, Some(ts)).await;
                });
            }
        }
    });
}
