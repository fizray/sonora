mod config;
mod discord;
mod fetch;
mod scrobbler;
mod shortcuts;
mod utils;

use config::{
    get_config, init_config, set_config, set_plugin_config, ConfigState,
};
use serde_json::{json, Value};
use tauri::{Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder};

// The page-side bridge (Electron preload equivalent). Embedded at compile time.
const BRIDGE_JS: &str = include_str!("bridge.js");

// The compiled renderer plugin bundle (built by `vite build --config
// vite.renderer.config.ts` into dist-renderer/). Embedded at compile time, so
// the renderer build must run before `cargo build`. Injected after the bridge.
const RENDERER_JS: &str =
    include_str!(concat!(env!("CARGO_MANIFEST_DIR"), "/../dist-renderer/pear-renderer.js"));

/// Page -> Rust fire-and-forget IPC. Re-emits the channel as a Tauri event so
/// native (Rust-side) plugins can subscribe. Foundation routing; native plugins
/// add their own handling in Phase 3.
#[tauri::command]
fn ipc_send(app: tauri::AppHandle, channel: String, args: Vec<Value>) {
    let _ = app.emit(&format!("from-page::{channel}"), json!({ "args": args }));
}

/// Page -> Rust request/response IPC. Handles the config channels the renderer
/// loader relies on, plus the synced-lyrics forbidden-header fetch proxy; other
/// channels return null until their native plugin lands.
#[tauri::command]
async fn ipc_invoke(
    state: State<'_, ConfigState>,
    channel: String,
    args: Vec<Value>,
) -> Result<Value, String> {
    match channel.as_str() {
        "peard:get-config" => {
            let id = args.first().and_then(|v| v.as_str()).unwrap_or("");
            let cfg = state.inner.lock().unwrap();
            Ok(cfg
                .get("plugins")
                .and_then(|p| p.get(id))
                .cloned()
                .unwrap_or(json!({ "enabled": false })))
        }
        "peard:set-config" => {
            if let (Some(id), Some(partial)) =
                (args.first().and_then(|v| v.as_str()), args.get(1).cloned())
            {
                config::merge_plugin_config(&state, id, &partial);
            }
            Ok(Value::Null)
        }
        "synced-lyrics:fetch" => {
            let url = args.first().and_then(|v| v.as_str()).unwrap_or("");
            let init = args.get(1).cloned().unwrap_or(json!({}));
            // Extract owned data before await (State isn't Send across .await).
            let url = url.to_string();
            fetch::proxy_fetch(&url, &init).await
        }
        _ => Ok(Value::Null),
    }
}

/// Build the init script: hydrate the config snapshot, set dev flag, then run the bridge.
fn build_init_script(config_snapshot: &Value, is_dev: bool) -> String {
    let cfg_json = serde_json::to_string(config_snapshot)
        .unwrap_or_else(|_| "{}".to_string());
    format!(
        "window.__PEAR_CONFIG__ = {cfg_json};\n\
         window.__PEAR_DEV__ = {is_dev};\n\
         {BRIDGE_JS}\n\
         window.__PEAR_BRIDGE_READY__ = true;\n\
         console.log('[pear-bridge] ready; mainConfig/ipcRenderer/electronIs installed');"
    )
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .manage(ConfigState::default())
        .invoke_handler(tauri::generate_handler![
            get_config,
            set_config,
            set_plugin_config,
            ipc_send,
            ipc_invoke,
            scrobbler::scrobbler_lastfm_connect
        ])
        .setup(|app| {
            #[cfg(desktop)]
            app.handle()
                .plugin(tauri_plugin_global_shortcut::Builder::new().build())?;

            init_config(app.handle());

            let snapshot = {
                let state = app.state::<ConfigState>();
                let cfg = state.inner.lock().unwrap();
                cfg.clone()
            };
            let is_dev = cfg!(debug_assertions);
            let init_script = build_init_script(&snapshot, is_dev);

            let url = {
                let state = app.state::<ConfigState>();
                let cfg = state.inner.lock().unwrap();
                cfg.get("url")
                    .and_then(|v| v.as_str())
                    .unwrap_or("https://music.youtube.com")
                    .to_string()
            };
            let url = url.parse().unwrap_or_else(|_| {
                "https://music.youtube.com".parse().unwrap()
            });
            WebviewWindowBuilder::new(app, "main", WebviewUrl::External(url))
                .title("Sonora")
                .inner_size(1280.0, 800.0)
                // YT Music serves a degraded page to unknown UAs; present a recent desktop Edge UA.
                .user_agent(
                    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 \
                     (KHTML, like Gecko) Chrome/148.0.0.0 Safari/537.36 Edg/148.0.0.0",
                )
                .initialization_script(&init_script)
                .initialization_script(RENDERER_JS)
                .build()?;

            #[cfg(desktop)]
            shortcuts::register_shortcuts(app.handle());

            discord::setup_discord(app.handle());
            scrobbler::setup_scrobbler(app.handle());

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
