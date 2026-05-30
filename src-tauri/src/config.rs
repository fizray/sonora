use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;

use serde_json::{json, Value};
use tauri::{AppHandle, Manager, State};

/// In-memory config, persisted to <app_config_dir>/config.json.
/// Replaces electron-store. Reads are served to the page synchronously via a
/// JSON snapshot injected into the init script; writes come back here async.
pub struct ConfigState {
    pub inner: Mutex<Value>,
    pub path: Mutex<Option<PathBuf>>,
}

impl Default for ConfigState {
    fn default() -> Self {
        ConfigState {
            inner: Mutex::new(default_config()),
            path: Mutex::new(None),
        }
    }
}

/// Mirror of src/config/defaults.ts (the fields the renderer actually reads).
pub fn default_config() -> Value {
    json!({
        "window-size": { "width": 1100, "height": 550 },
        "window-maximized": false,
        "window-position": { "x": -1, "y": -1 },
        "url": "https://music.youtube.com",
        "options": {
            "tray": false,
            "appVisible": true,
            "autoUpdates": true,
            "alwaysOnTop": false,
            "hideMenu": false,
            "hideMenuWarned": false,
            "startAtLogin": false,
            "disableHardwareAcceleration": false,
            "removeUpgradeButton": false,
            "restartOnConfigChanges": false,
            "trayClickPlayPause": false,
            "autoResetAppCache": false,
            "resumeOnStart": true,
            "likeButtons": "",
            "swapLikeButtonsOrder": false,
            "proxy": "",
            "startingPage": "",
            "overrideUserAgent": false,
            "usePodcastParticipantAsArtist": false,
            "themes": []
        },
        "plugins": {}
    })
}

/// Recursively merge `patch` into `base` (objects deep-merged, other values replaced).
fn deep_merge(base: &mut Value, patch: &Value) {
    match (base, patch) {
        (Value::Object(base_map), Value::Object(patch_map)) => {
            for (k, v) in patch_map {
                deep_merge(base_map.entry(k.clone()).or_insert(Value::Null), v);
            }
        }
        (base_slot, patch_val) => {
            *base_slot = patch_val.clone();
        }
    }
}

/// Set a dot-path key (e.g. "options.language" or "plugins.discord.enabled").
fn set_dot_path(root: &mut Value, key: &str, value: Value) {
    let mut cur = root;
    let parts: Vec<&str> = key.split('.').collect();
    for part in &parts[..parts.len().saturating_sub(1)] {
        if !cur.is_object() {
            *cur = json!({});
        }
        cur = cur
            .as_object_mut()
            .unwrap()
            .entry((*part).to_string())
            .or_insert(json!({}));
    }
    if let Some(last) = parts.last() {
        if !cur.is_object() {
            *cur = json!({});
        }
        cur.as_object_mut()
            .unwrap()
            .insert((*last).to_string(), value);
    }
}

pub fn init_config(app: &AppHandle) {
    let state = app.state::<ConfigState>();
    let dir = app
        .path()
        .app_config_dir()
        .unwrap_or_else(|_| PathBuf::from("."));
    let _ = fs::create_dir_all(&dir);
    let path = dir.join("config.json");

    let mut merged = default_config();
    if let Ok(text) = fs::read_to_string(&path) {
        if let Ok(stored) = serde_json::from_str::<Value>(&text) {
            deep_merge(&mut merged, &stored);
        }
    }

    *state.inner.lock().unwrap() = merged;
    *state.path.lock().unwrap() = Some(path);
}

fn persist(state: &ConfigState) {
    let snapshot = state.inner.lock().unwrap().clone();
    if let Some(path) = state.path.lock().unwrap().clone() {
        if let Ok(text) = serde_json::to_string_pretty(&snapshot) {
            let _ = fs::write(path, text);
        }
    }
}

/// Full config snapshot (used to hydrate the page synchronously on load).
#[tauri::command]
pub fn get_config(state: State<ConfigState>) -> Value {
    state.inner.lock().unwrap().clone()
}

/// Set a single dot-path key and persist.
#[tauri::command]
pub fn set_config(state: State<ConfigState>, key: String, value: Value) {
    {
        let mut cfg = state.inner.lock().unwrap();
        set_dot_path(&mut cfg, &key, value);
    }
    persist(&state);
}

/// Deep-merge a partial object into plugins.<id> and persist. Shared by the
/// set_plugin_config command and the ipc_invoke "peard:set-config" channel.
pub fn merge_plugin_config(state: &ConfigState, id: &str, partial: &Value) {
    {
        let mut cfg = state.inner.lock().unwrap();
        let plugins = cfg
            .as_object_mut()
            .unwrap()
            .entry("plugins".to_string())
            .or_insert(json!({}));
        let entry = plugins
            .as_object_mut()
            .unwrap()
            .entry(id.to_string())
            .or_insert(json!({}));
        deep_merge(entry, partial);
    }
    persist(state);
}

/// Deep-merge a partial object into plugins.<id> and persist (mirrors setPartial).
#[tauri::command]
pub fn set_plugin_config(state: State<ConfigState>, id: String, partial: Value) {
    merge_plugin_config(&state, &id, &partial);
}
