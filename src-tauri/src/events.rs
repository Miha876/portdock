use std::sync::Arc;

/// Backend -> frontend event sink. Abstracted so core logic is testable without a Tauri app.
pub type Emitter = Arc<dyn Fn(&str, serde_json::Value) + Send + Sync>;

pub fn emit<T: serde::Serialize>(e: &Emitter, name: &str, payload: &T) {
    if let Ok(v) = serde_json::to_value(payload) {
        e(name, v);
    }
}

#[cfg(test)]
pub fn noop() -> Emitter {
    Arc::new(|_, _| {})
}
