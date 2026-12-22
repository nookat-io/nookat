use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum CliPluginState {
    Linked,
    KeptExisting,
    NotInstalled,
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
pub struct CliPlugin {
    pub name: String,
    pub state: CliPluginState,
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
pub struct TerminalSetup {
    pub connected: bool,
    pub shell_files: Vec<String>,
    pub plugins: Vec<CliPlugin>,
}
