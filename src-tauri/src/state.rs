use crate::config::ConfigStore;
use crate::radar::Radar;
use std::sync::Arc;

pub struct AppState {
    pub store: Arc<ConfigStore>,
    pub radar: Arc<Radar>,
}
