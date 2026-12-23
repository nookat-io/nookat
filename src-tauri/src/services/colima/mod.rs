mod defaults;
mod docker_context;
mod host;
mod managed;
mod nookat_engine;
mod profile;
mod readiness;
mod start_args;
mod start_failure;
mod warnings;

pub use defaults::*;
pub use nookat_engine::*;

#[cfg(target_os = "macos")]
pub use self::{
    docker_context::*, host::*, managed::*, profile::*, readiness::*, start_failure::*, warnings::*,
};

const BYTES_PER_GIB: f64 = (1u64 << 30) as f64;

fn gib_from_bytes(bytes: u64) -> f64 {
    bytes as f64 / BYTES_PER_GIB
}
