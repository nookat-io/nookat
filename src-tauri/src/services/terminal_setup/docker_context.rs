use crate::entities::{DockerCommandsEngine, DockerInTerminal};
use crate::services::shell::{DOCKER_CONTEXT_LIST_FORMAT, NOOKAT_CONTEXT};
use tracing::instrument;

const DESCRIPTION: &str = "Nookat Engine";

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum ShellVariables {
    AsInTheTerminal,
    WithoutDockerOverrides,
}

pub trait DockerCli {
    async fn run(&self, variables: ShellVariables, args: &[&str]) -> Result<String, String>;
}

#[derive(Debug, Clone, PartialEq)]
struct DockerContext {
    name: String,
    endpoint: Option<String>,
    is_current: bool,
}

struct DockerContexts(Vec<DockerContext>);

impl DockerContexts {
    async fn read(docker: &impl DockerCli, variables: ShellVariables) -> Result<Self, String> {
        let list = docker
            .run(
                variables,
                &["context", "ls", "--format", DOCKER_CONTEXT_LIST_FORMAT],
            )
            .await?;
        Ok(Self::parse(&list))
    }

    fn parse(list: &str) -> Self {
        Self(list.lines().filter_map(parse_context).collect())
    }

    fn current(&self) -> Result<&DockerContext, String> {
        self.0
            .iter()
            .find(|context| context.is_current)
            .ok_or_else(|| "Docker did not name its current context".to_string())
    }

    fn has(&self, name: &str) -> bool {
        self.0.iter().any(|context| context.name == name)
    }
}

fn parse_context(line: &str) -> Option<DockerContext> {
    let mut columns = line.split('\t').map(str::trim);
    let is_current = columns.next()?.parse().ok()?;
    let name = columns.next().filter(|name| !name.is_empty())?;
    let endpoint = columns.next()?;
    Some(DockerContext {
        name: name.to_string(),
        endpoint: (!endpoint.is_empty()).then(|| endpoint.to_string()),
        is_current,
    })
}

#[instrument(skip_all, err)]
pub async fn read_docker_in_terminal(
    docker: &impl DockerCli,
    engine_endpoint: &str,
) -> Result<DockerInTerminal, String> {
    let (in_the_terminal, chosen) = tokio::try_join!(
        DockerContexts::read(docker, ShellVariables::AsInTheTerminal),
        DockerContexts::read(docker, ShellVariables::WithoutDockerOverrides),
    )?;
    let used = in_the_terminal.current()?;

    Ok(DockerInTerminal {
        context: used.name.clone(),
        endpoint: used.endpoint.clone(),
        engine: engine_of_docker_commands(used, chosen.current()?, engine_endpoint),
    })
}

fn engine_of_docker_commands(
    used: &DockerContext,
    chosen: &DockerContext,
    engine_endpoint: &str,
) -> DockerCommandsEngine {
    if used.endpoint.as_deref() == Some(engine_endpoint) {
        DockerCommandsEngine::NookatEngine
    } else if chosen.name == NOOKAT_CONTEXT && used.name != NOOKAT_CONTEXT {
        DockerCommandsEngine::SetByTheShell
    } else {
        DockerCommandsEngine::AnotherEngine
    }
}

#[instrument(skip_all, err)]
pub async fn use_nookat_context(
    docker: &impl DockerCli,
    engine_endpoint: &str,
    remember_context_before: impl FnOnce(&str) -> Result<(), String>,
) -> Result<(), String> {
    let contexts = DockerContexts::read(docker, ShellVariables::WithoutDockerOverrides).await?;
    let before = &contexts.current()?.name;
    if before != NOOKAT_CONTEXT {
        remember_context_before(before)?;
    }

    let create_or_update = if contexts.has(NOOKAT_CONTEXT) {
        "update"
    } else {
        "create"
    };
    run_for_the_chosen_context(
        docker,
        &[
            "context",
            create_or_update,
            NOOKAT_CONTEXT,
            "--description",
            DESCRIPTION,
            "--docker",
            &format!("host={engine_endpoint}"),
        ],
    )
    .await?;
    run_for_the_chosen_context(docker, &["context", "use", NOOKAT_CONTEXT]).await
}

#[instrument(skip_all, err)]
pub async fn remove_nookat_context(
    docker: &impl DockerCli,
    context_before: Option<&str>,
) -> Result<(), String> {
    let contexts = DockerContexts::read(docker, ShellVariables::WithoutDockerOverrides).await?;
    if contexts.current()?.name == NOOKAT_CONTEXT {
        if let Some(before) = context_before.filter(|before| contexts.has(before)) {
            run_for_the_chosen_context(docker, &["context", "use", before]).await?;
        }
    }
    if contexts.has(NOOKAT_CONTEXT) {
        run_for_the_chosen_context(docker, &["context", "rm", "--force", NOOKAT_CONTEXT]).await?;
    }
    Ok(())
}

async fn run_for_the_chosen_context(docker: &impl DockerCli, args: &[&str]) -> Result<(), String> {
    docker
        .run(ShellVariables::WithoutDockerOverrides, args)
        .await
        .map(|_| ())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::RefCell;
    use std::collections::BTreeMap;

    const ENGINE: &str = "unix:///Users/me/.nookat/vm/nookat/docker.sock";
    const ORBSTACK: &str = "unix:///Users/me/.orbstack/run/docker.sock";
    const DEFAULT: &str = "unix:///var/run/docker.sock";

    #[derive(Debug, Clone, PartialEq)]
    struct Stored {
        contexts: BTreeMap<String, String>,
        current: String,
    }

    struct FakeDocker {
        stored: RefCell<Stored>,
        docker_host: Option<&'static str>,
        fails_on: Option<&'static str>,
    }

    impl FakeDocker {
        fn with(contexts: &[(&str, &str)], current: &str) -> Self {
            Self {
                stored: RefCell::new(Stored {
                    contexts: contexts
                        .iter()
                        .map(|(name, endpoint)| (name.to_string(), endpoint.to_string()))
                        .collect(),
                    current: current.to_string(),
                }),
                docker_host: None,
                fails_on: None,
            }
        }

        fn with_docker_host(self, docker_host: &'static str) -> Self {
            Self {
                docker_host: Some(docker_host),
                ..self
            }
        }

        fn failing_on(self, action: &'static str) -> Self {
            Self {
                fails_on: Some(action),
                ..self
            }
        }

        fn list(&self, variables: ShellVariables) -> String {
            let stored = self.stored.borrow();
            let docker_host = self
                .docker_host
                .filter(|_| variables == ShellVariables::AsInTheTerminal);
            let current = docker_host.map_or(stored.current.as_str(), |_| "default");

            let mut contexts = stored.contexts.clone();
            contexts.insert(
                "default".to_string(),
                docker_host.unwrap_or(DEFAULT).to_string(),
            );
            contexts.entry(current.to_string()).or_default();
            contexts
                .iter()
                .map(|(name, endpoint)| format!("{}\t{name}\t{endpoint}\n", name == current))
                .collect()
        }

        fn stored(&self) -> Stored {
            self.stored.borrow().clone()
        }
    }

    impl DockerCli for FakeDocker {
        async fn run(&self, variables: ShellVariables, args: &[&str]) -> Result<String, String> {
            let action = args[1];
            if self.fails_on == Some(action) {
                return Err(format!("docker context {action} failed"));
            }
            if action == "ls" {
                return Ok(self.list(variables));
            }
            assert_eq!(variables, ShellVariables::WithoutDockerOverrides);

            let mut stored = self.stored.borrow_mut();
            match args {
                ["context", "create", name, "--description", DESCRIPTION, "--docker", host] => {
                    assert!(!stored.contexts.contains_key(*name));
                    let endpoint = host.strip_prefix("host=").unwrap();
                    stored
                        .contexts
                        .insert(name.to_string(), endpoint.to_string());
                }
                ["context", "update", name, "--description", DESCRIPTION, "--docker", host] => {
                    let endpoint = host.strip_prefix("host=").unwrap();
                    *stored.contexts.get_mut(*name).unwrap() = endpoint.to_string();
                }
                ["context", "use", name] => {
                    assert!(*name == "default" || stored.contexts.contains_key(*name));
                    stored.current = name.to_string();
                }
                ["context", "rm", "--force", name] => {
                    stored.contexts.remove(*name).unwrap();
                    if stored.current == *name {
                        stored.current = "default".to_string();
                    }
                }
                unexpected => panic!("Unexpected docker arguments {unexpected:?}"),
            }
            Ok(String::new())
        }
    }

    async fn connect(docker: &FakeDocker) -> (Result<(), String>, Option<String>) {
        let mut before = None;
        let result = use_nookat_context(docker, ENGINE, |context| {
            before = Some(context.to_string());
            Ok(())
        })
        .await;
        (result, before)
    }

    #[tokio::test]
    async fn connecting_and_disconnecting_returns_docker_to_the_context_from_before() {
        for before in ["orbstack", "default"] {
            let docker = FakeDocker::with(&[("orbstack", ORBSTACK)], before);
            let original = docker.stored();

            let (connected, remembered) = connect(&docker).await;

            connected.unwrap();
            assert_eq!(remembered.as_deref(), Some(before));
            assert_eq!(docker.stored().current, "nookat");
            assert_eq!(docker.stored().contexts["nookat"], ENGINE);

            remove_nookat_context(&docker, remembered.as_deref())
                .await
                .unwrap();

            assert_eq!(docker.stored(), original);
        }
    }

    #[tokio::test]
    async fn connecting_again_keeps_the_remembered_context_and_corrects_the_endpoint() {
        let docker = FakeDocker::with(
            &[("nookat", "unix:///Users/old/.nookat/vm/nookat/docker.sock")],
            "nookat",
        );

        let (connected, remembered) = connect(&docker).await;

        connected.unwrap();
        assert_eq!(remembered, None);
        assert_eq!(docker.stored().contexts["nookat"], ENGINE);
        assert_eq!(docker.stored().current, "nookat");
    }

    #[tokio::test]
    async fn a_current_context_that_no_longer_exists_does_not_stop_connecting() {
        let docker = FakeDocker::with(&[], "colima");

        let (connected, remembered) = connect(&docker).await;

        connected.unwrap();
        assert_eq!(remembered.as_deref(), Some("colima"));

        remove_nookat_context(&docker, remembered.as_deref())
            .await
            .unwrap();
        assert_eq!(docker.stored().current, "default");
        assert!(docker.stored().contexts.is_empty());
    }

    #[tokio::test]
    async fn docker_is_not_switched_when_the_context_before_cannot_be_remembered() {
        let docker = FakeDocker::with(&[("orbstack", ORBSTACK)], "orbstack");
        let original = docker.stored();

        let connected =
            use_nookat_context(&docker, ENGINE, |_| Err("The disk is full".to_string())).await;

        assert_eq!(connected, Err("The disk is full".to_string()));
        assert_eq!(docker.stored(), original);
    }

    #[tokio::test]
    async fn a_failed_docker_command_is_reported() {
        for action in ["ls", "create", "use"] {
            let docker = FakeDocker::with(&[], "default").failing_on(action);

            assert_eq!(
                connect(&docker).await.0,
                Err(format!("docker context {action} failed"))
            );
        }
        for action in ["ls", "use", "rm"] {
            let docker = FakeDocker::with(&[("nookat", ENGINE)], "nookat").failing_on(action);

            assert_eq!(
                remove_nookat_context(&docker, Some("default")).await,
                Err(format!("docker context {action} failed"))
            );
        }
    }

    #[tokio::test]
    async fn disconnecting_leaves_a_context_that_the_user_chose_since_then() {
        let docker = FakeDocker::with(&[("nookat", ENGINE), ("orbstack", ORBSTACK)], "orbstack");

        remove_nookat_context(&docker, Some("default"))
            .await
            .unwrap();

        assert_eq!(docker.stored().current, "orbstack");
        assert!(!docker.stored().contexts.contains_key("nookat"));
    }

    #[tokio::test]
    async fn disconnecting_without_our_context_changes_nothing() {
        let docker = FakeDocker::with(&[("orbstack", ORBSTACK)], "orbstack");
        let original = docker.stored();

        remove_nookat_context(&docker, None).await.unwrap();

        assert_eq!(docker.stored(), original);
    }

    #[tokio::test]
    async fn names_the_engine_that_docker_commands_reach() {
        let contexts = [("nookat", ENGINE), ("orbstack", ORBSTACK)];
        let connected = FakeDocker::with(&contexts, "nookat");
        let switched_away = FakeDocker::with(&contexts, "orbstack");
        let removed = FakeDocker::with(&contexts, "colima");
        let moved_home = FakeDocker::with(&[("nookat", "unix:///Users/old/docker.sock")], "nookat");
        let overridden = FakeDocker::with(&contexts, "nookat").with_docker_host("tcp://build:2375");
        let overridden_before =
            FakeDocker::with(&contexts, "orbstack").with_docker_host("tcp://build:2375");
        let host_of_the_engine = FakeDocker::with(&contexts, "orbstack").with_docker_host(ENGINE);

        for (docker, context, endpoint, engine) in [
            (
                connected,
                "nookat",
                Some(ENGINE),
                DockerCommandsEngine::NookatEngine,
            ),
            (
                switched_away,
                "orbstack",
                Some(ORBSTACK),
                DockerCommandsEngine::AnotherEngine,
            ),
            (removed, "colima", None, DockerCommandsEngine::AnotherEngine),
            (
                moved_home,
                "nookat",
                Some("unix:///Users/old/docker.sock"),
                DockerCommandsEngine::AnotherEngine,
            ),
            (
                overridden,
                "default",
                Some("tcp://build:2375"),
                DockerCommandsEngine::SetByTheShell,
            ),
            (
                overridden_before,
                "default",
                Some("tcp://build:2375"),
                DockerCommandsEngine::AnotherEngine,
            ),
            (
                host_of_the_engine,
                "default",
                Some(ENGINE),
                DockerCommandsEngine::NookatEngine,
            ),
        ] {
            assert_eq!(
                read_docker_in_terminal(&docker, ENGINE).await.unwrap(),
                DockerInTerminal {
                    context: context.to_string(),
                    endpoint: endpoint.map(str::to_string),
                    engine,
                }
            );
        }
    }

    #[tokio::test]
    async fn lines_that_a_shell_profile_prints_are_not_contexts() {
        let contexts = DockerContexts::parse(
            "Welcome back\ntrue\ttabs\nfalse\tdefault\tunix:///var/run/docker.sock\ntrue\tnookat\tunix:///nookat.sock\n",
        );

        assert_eq!(contexts.0.len(), 2);
        assert_eq!(contexts.current().unwrap().name, "nookat");
        assert!(DockerContexts::parse("").current().is_err());
    }
}
