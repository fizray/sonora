use std::sync::Mutex;
use std::time::Instant;

use discord_rich_presence::{
    activity::{Activity, Assets, Timestamps},
    DiscordIpc, DiscordIpcClient,
};
use serde_json::Value;
use tauri::{AppHandle, Listener, Manager};

const CLIENT_ID: &str = "1177081335727267940";
const PROGRESS_THROTTLE_MS: u128 = 15_000;

/// Holds the Discord IPC client + throttle state. Connection is lazy/best-effort:
/// if Discord isn't running, set_activity simply fails and we retry on the next song.
pub struct DiscordState {
    client: Mutex<Option<DiscordIpcClient>>,
    last_update: Mutex<Option<Instant>>,
    last_video_id: Mutex<Option<String>>,
}

impl Default for DiscordState {
    fn default() -> Self {
        DiscordState {
            client: Mutex::new(None),
            last_update: Mutex::new(None),
            last_video_id: Mutex::new(None),
        }
    }
}

fn ensure_connected(state: &DiscordState) -> bool {
    let mut guard = state.client.lock().unwrap();
    if guard.is_none() {
        match DiscordIpcClient::new(CLIENT_ID) {
            Ok(mut c) => {
                if c.connect().is_ok() {
                    *guard = Some(c);
                } else {
                    return false;
                }
            }
            Err(_) => return false,
        }
    }
    guard.is_some()
}

fn set_activity_from_song(state: &DiscordState, song: &Value) {
    if !ensure_connected(state) {
        return;
    }

    let title = song.get("title").and_then(|v| v.as_str()).unwrap_or("");
    let artist = song.get("artist").and_then(|v| v.as_str()).unwrap_or("");
    if title.is_empty() && artist.is_empty() {
        return;
    }
    let image = song
        .get("imageSrc")
        .and_then(|v| v.as_str())
        .unwrap_or("");
    let album = song.get("album").and_then(|v| v.as_str()).unwrap_or("");
    let is_paused = song
        .get("isPaused")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    let duration = song
        .get("songDuration")
        .and_then(|v| v.as_f64())
        .unwrap_or(0.0);
    let elapsed = song
        .get("elapsedSeconds")
        .and_then(|v| v.as_f64())
        .unwrap_or(0.0);
    let video_id = song
        .get("videoId")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();

    // Throttle: always update on song change or pause toggle; otherwise rate-limit
    // progress refreshes to PROGRESS_THROTTLE_MS (Discord rate-limits ~5 updates/20s).
    {
        let mut last_id = state.last_video_id.lock().unwrap();
        let song_changed = last_id.as_deref() != Some(video_id.as_str());
        let mut last_update = state.last_update.lock().unwrap();
        let due = last_update
            .map(|t| t.elapsed().as_millis() >= PROGRESS_THROTTLE_MS)
            .unwrap_or(true);
        if !song_changed && !due {
            return;
        }
        *last_id = Some(video_id);
        *last_update = Some(Instant::now());
    }

    let mut guard = state.client.lock().unwrap();
    let Some(client) = guard.as_mut() else {
        return;
    };

    let mut assets = Assets::new();
    if !image.is_empty() {
        assets = assets.large_image(image);
    }
    if is_paused {
        assets = assets.large_text("⏸︎");
    } else if !album.is_empty() {
        assets = assets.large_text(album);
    }

    let mut activity = Activity::new().details(title).state(artist).assets(assets);

    // Timestamps only while playing and duration is known.
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    if !is_paused && duration > 0.0 {
        let start = now - elapsed as i64;
        let end = start + duration as i64;
        activity = activity.timestamps(Timestamps::new().start(start).end(end));
    }

    if let Err(e) = client.set_activity(activity) {
        eprintln!("[pear] discord set_activity failed: {e}");
        // Drop the client so the next update reconnects.
        *guard = None;
    }
}

/// Wire the Discord plugin: subscribe to the song-info the page pushes
/// (re-emitted by ipc_send as `from-page::peard:update-song-info`). The listener
/// is ALWAYS registered; `plugins.discord.enabled` is checked LIVE per-event so a
/// panel toggle + reload takes effect without restarting the Rust process.
/// Mirrors discord/discord-service.ts updateActivity.
pub fn setup_discord(app: &AppHandle) {
    app.manage(DiscordState::default());
    let handle = app.clone();
    app.listen("from-page::peard:update-song-info", move |event| {
        // Live enablement check.
        let enabled = {
            let state = handle.state::<crate::config::ConfigState>();
            let cfg = state.inner.lock().unwrap();
            cfg.get("plugins")
                .and_then(|p| p.get("discord"))
                .and_then(|d| d.get("enabled"))
                .and_then(|v| v.as_bool())
                .unwrap_or(false)
        };
        if !enabled {
            return;
        }

        // payload = { "args": [songInfo, eventName] }
        if let Ok(payload) = serde_json::from_str::<Value>(event.payload()) {
            if let Some(song) = payload.get("args").and_then(|a| a.get(0)) {
                let state = handle.state::<DiscordState>();
                set_activity_from_song(&state, song);
            }
        }
    });
}
