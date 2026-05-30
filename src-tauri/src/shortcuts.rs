use serde_json::json;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

use crate::config::ConfigState;

/// Emit a `peard:*` event to the main webview, matching the bridge's
/// ipcRenderer.on(channel) contract (payload carries an `args` array).
fn send_to_page(app: &AppHandle, channel: &str) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.emit(channel, json!({ "args": [] }));
    }
}

/// Map a song-control action name to its peard:* channel (subset used by the
/// shortcuts plugin: previous / playPause / next + media keys).
fn channel_for(action: &str) -> Option<&'static str> {
    match action {
        "previous" => Some("peard:previous-video"),
        "next" => Some("peard:next-video"),
        "playPause" => Some("peard:toggle-play"),
        _ => None,
    }
}

/// Register the configured global shortcuts. Mirrors shortcuts/main.ts global
/// branch (the Linux MPRIS branch is dropped — Windows target). Reads
/// plugins.shortcuts.{overrideMediaKeys, global:{previous,playPause,next}}.
pub fn register_shortcuts(app: &AppHandle) {
    let cfg = {
        let state = app.state::<ConfigState>();
        let cfg = state.inner.lock().unwrap();
        cfg.get("plugins")
            .and_then(|p| p.get("shortcuts"))
            .cloned()
            .unwrap_or(json!({}))
    };

    let enabled = cfg.get("enabled").and_then(|v| v.as_bool()).unwrap_or(false);
    if !enabled {
        return;
    }

    let gs = app.global_shortcut();

    // Build (accelerator, channel) pairs from config.
    let mut bindings: Vec<(String, &'static str)> = Vec::new();

    if cfg
        .get("overrideMediaKeys")
        .and_then(|v| v.as_bool())
        .unwrap_or(false)
    {
        bindings.push(("MediaPlayPause".into(), "peard:toggle-play"));
        bindings.push(("MediaTrackNext".into(), "peard:next-video"));
        bindings.push(("MediaTrackPrevious".into(), "peard:previous-video"));
    }

    if let Some(global) = cfg.get("global").and_then(|g| g.as_object()) {
        for (action, accel) in global {
            if let (Some(accel), Some(channel)) =
                (accel.as_str(), channel_for(action))
            {
                if !accel.is_empty() {
                    bindings.push((accel.to_string(), channel));
                }
            }
        }
    }

    for (accel, channel) in bindings {
        let app_handle = app.clone();
        let channel_owned = channel.to_string();
        let res = gs.on_shortcut(accel.as_str(), move |_app, _shortcut, event| {
            if event.state() == ShortcutState::Pressed {
                send_to_page(&app_handle, &channel_owned);
            }
        });
        if let Err(e) = res {
            eprintln!("[pear] failed to register shortcut {accel}: {e}");
        }
    }
}
