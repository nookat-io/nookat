use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum CliPluginState {
    Linked,
    CanBeLinked,
    KeptExisting,
    KeptBrokenLink,
    NotInstalled,
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
pub struct CliPlugin {
    pub name: String,
    pub path: String,
    pub state: CliPluginState,
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
pub struct TerminalFiles {
    pub connected: bool,
    pub shell_files: Vec<String>,
    pub plugins: Vec<CliPlugin>,
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum DockerCommandsEngine {
    NookatEngine,
    AnotherEngine,
    SetByTheShell,
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
pub struct DockerInTerminal {
    pub context: String,
    pub endpoint: Option<String>,
    pub engine: DockerCommandsEngine,
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
pub struct TerminalSetup {
    pub nookat_engine_chosen: bool,
    pub files: TerminalFiles,
    pub shell_files_to_change: Vec<String>,
    pub docker: Option<DockerInTerminal>,
}
