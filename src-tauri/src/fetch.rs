use std::collections::HashMap;

use serde_json::Value;

/// Proxy for requests that need forbidden headers (User-Agent, Cookie, etc.)
/// which a webview fetch cannot set. Mirrors synced-lyrics/backend.ts, which
/// used Electron's net.fetch. Returns [status, body, headers] to match the
/// renderer's `netFetch` contract.
pub async fn proxy_fetch(url: &str, init: &Value) -> Result<Value, String> {
    let client = reqwest::Client::builder()
        .build()
        .map_err(|e| e.to_string())?;

    let method = init
        .get("method")
        .and_then(|m| m.as_str())
        .unwrap_or("GET")
        .to_uppercase();

    let mut req = client.request(
        reqwest::Method::from_bytes(method.as_bytes()).unwrap_or(reqwest::Method::GET),
        url,
    );

    if let Some(headers) = init.get("headers").and_then(|h| h.as_object()) {
        for (k, v) in headers {
            if let Some(val) = v.as_str() {
                req = req.header(k.as_str(), val);
            }
        }
    }

    if let Some(body) = init.get("body").and_then(|b| b.as_str()) {
        req = req.body(body.to_string());
    }

    let res = req.send().await.map_err(|e| e.to_string())?;
    let status = res.status().as_u16();

    let mut header_map: HashMap<String, String> = HashMap::new();
    for (k, v) in res.headers().iter() {
        if let Ok(val) = v.to_str() {
            header_map.insert(k.as_str().to_string(), val.to_string());
        }
    }

    let text = res.text().await.map_err(|e| e.to_string())?;

    Ok(serde_json::json!([status, text, header_map]))
}
