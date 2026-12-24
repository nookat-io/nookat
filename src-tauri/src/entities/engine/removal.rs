use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize, Debug, Clone, Copy, PartialEq)]
pub struct EngineRemoval {
    pub programs_kept_for_colima: bool,
}
