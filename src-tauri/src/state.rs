use crate::commands::tunnel::TunnelManager;
use crate::config::ConfigStore;
use crate::radar::Radar;
use crate::runtime::Runtime;
use crate::thumbs::Thumbs;
use std::sync::Arc;

pub struct AppState {
    pub proxy: crate::proxy::Proxy,
    pub store: Arc<ConfigStore>,
    pub radar: Arc<Radar>,
    pub runtime: Arc<Runtime>,
    pub thumbs: Arc<Thumbs>,
    pub tunnels: Arc<TunnelManager>,
}
