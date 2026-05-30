/// Shared utilities used across multiple Rust modules.

use serde_json::Value;

/// Extract a string field from a JSON Value, returning "" if missing/not a string.
pub fn get_str(v: &Value, key: &str) -> String {
    v.get(key).and_then(|x| x.as_str()).unwrap_or("").to_string()
}
