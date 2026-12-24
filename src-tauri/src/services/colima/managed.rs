use super::nookat_engine::NookatEngine;
use super::profile::{
    colima_docker_socket, colima_profile, profile_config_path, ColimaInstance, ColimaProfileConfig,
};
use super::start_args::colima_start_args;
use crate::entities::{
    ColimaHost, ColimaProfile, ColimaVmSettings, ColimaVmSettingsChanges, EngineChoice,
};
use std::path::PathBuf;

const LEAVE_THE_USERS_SSH_AND_DOCKER_ALONE: [&str; 2] = ["--ssh-config=false", "--activate=false"];

#[derive(Debug, Clone, PartialEq)]
pub enum ManagedColima {
    OfTheUser { home: PathBuf, profile: String },
    NookatEngine(NookatEngine),
}

impl ManagedColima {
    pub fn profile_name(&self) -> &str {
        match self {
            Self::OfTheUser { profile, .. } => profile,
            Self::NookatEngine(engine) => engine.profile(),
        }
    }

    pub fn choice(&self) -> EngineChoice {
        match self {
            Self::OfTheUser { .. } => EngineChoice::DetectedEngine,
            Self::NookatEngine(_) => EngineChoice::NookatEngine,
        }
    }

    fn home(&self) -> PathBuf {
        match self {
            Self::OfTheUser { home, .. } => home.clone(),
            Self::NookatEngine(engine) => engine.colima_home(),
        }
    }

    pub fn profile_config_path(&self) -> PathBuf {
        profile_config_path(&self.home(), self.profile_name())
    }

    pub fn docker_socket(&self) -> PathBuf {
        colima_docker_socket(&self.home(), self.profile_name())
    }

    pub fn docker_endpoint(&self) -> String {
        format!("unix://{}", self.docker_socket().display())
    }

    pub fn describe_profile(
        &self,
        instance: Option<&ColimaInstance>,
        config: Option<&ColimaProfileConfig>,
        host: &ColimaHost,
    ) -> ColimaProfile {
        let profile = colima_profile(self.profile_name(), instance, config, host);
        match self {
            Self::OfTheUser { .. } => profile,
            Self::NookatEngine(_) => ColimaProfile {
                choice: self.choice(),
                activates_docker_context: false,
                ..profile
            },
        }
    }

    pub fn start_args(
        &self,
        existing: Option<&ColimaVmSettings>,
        changes: &ColimaVmSettingsChanges,
        host: &ColimaHost,
    ) -> Result<Vec<String>, String> {
        let args = colima_start_args(self.profile_name(), existing, changes, host);
        match self {
            Self::OfTheUser { .. } => Ok(args),
            Self::NookatEngine(engine) => {
                engine.check_socket_paths_fit()?;
                Ok(args
                    .into_iter()
                    .chain(LEAVE_THE_USERS_SSH_AND_DOCKER_ALONE.map(String::from))
                    .collect())
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::super::profile::{parse_colima_list, parse_profile_config};
    use super::*;
    use crate::entities::ColimaArchitecture;
    use std::path::Path;

    const APPLE_SILICON: ColimaHost = ColimaHost {
        cpus: 12,
        memory_gib: 36.0,
        architecture: ColimaArchitecture::Aarch64,
        supports_vz: true,
    };

    fn colima_of_the_user() -> ManagedColima {
        ManagedColima::OfTheUser {
            home: PathBuf::from("/Users/me/.colima"),
            profile: "default".to_string(),
        }
    }

    fn nookat_engine() -> ManagedColima {
        ManagedColima::NookatEngine(NookatEngine::in_home(Path::new("/Users/me")))
    }

    fn start_args(colima: &ManagedColima, existing: Option<&ColimaVmSettings>) -> Vec<String> {
        colima
            .start_args(
                existing,
                &ColimaVmSettingsChanges::default(),
                &APPLE_SILICON,
            )
            .expect("the engine can start")
    }

    #[test]
    fn the_nookat_engine_shares_no_path_with_the_colima_of_the_user() {
        assert_eq!(
            colima_of_the_user().docker_endpoint(),
            "unix:///Users/me/.colima/default/docker.sock"
        );
        assert_eq!(
            nookat_engine().docker_endpoint(),
            "unix:///Users/me/.nookat/vm/nookat/docker.sock"
        );
        assert_eq!(
            colima_of_the_user().profile_config_path(),
            PathBuf::from("/Users/me/.colima/default/colima.yaml")
        );
        assert_eq!(
            nookat_engine().profile_config_path(),
            PathBuf::from("/Users/me/.nookat/vm/nookat/colima.yaml")
        );
    }

    #[test]
    fn every_start_of_the_nookat_engine_leaves_the_ssh_config_and_the_docker_context_alone() {
        let current = colima_profile("nookat", None, None, &APPLE_SILICON).settings;

        for existing in [None, Some(&current)] {
            let args = start_args(&nookat_engine(), existing);

            assert_eq!(args[..2], ["start", "--profile=nookat"]);
            assert!(args.contains(&"--ssh-config=false".to_string()), "{args:?}");
            assert!(args.contains(&"--activate=false".to_string()), "{args:?}");
        }
    }

    #[test]
    fn the_colima_of_the_user_starts_with_the_same_flags_as_before() {
        assert_eq!(
            start_args(&colima_of_the_user(), None),
            colima_start_args(
                "default",
                None,
                &ColimaVmSettingsChanges::default(),
                &APPLE_SILICON
            )
        );
    }

    #[test]
    fn the_nookat_engine_does_not_start_from_a_folder_too_long_for_its_sockets() {
        let home = format!("/Users/{}", "m".repeat(60));
        let colima = ManagedColima::NookatEngine(NookatEngine::in_home(Path::new(&home)));

        let error = colima
            .start_args(None, &ColimaVmSettingsChanges::default(), &APPLE_SILICON)
            .expect_err("must fail");

        assert!(error.contains(&home), "{error}");
    }

    #[test]
    fn the_kind_of_the_colima_and_not_its_profile_name_tells_the_engine() {
        let profile_called_nookat = ManagedColima::OfTheUser {
            home: PathBuf::from("/Users/me/.colima"),
            profile: "nookat".to_string(),
        };
        let instance = &parse_colima_list(r#"{"name":"nookat","status":"Stopped"}"#).unwrap()[0];

        assert_eq!(
            profile_called_nookat.profile_name(),
            nookat_engine().profile_name()
        );
        for (colima, choice) in [
            (nookat_engine(), EngineChoice::NookatEngine),
            (colima_of_the_user(), EngineChoice::DetectedEngine),
            (profile_called_nookat, EngineChoice::DetectedEngine),
        ] {
            assert_eq!(colima.choice(), choice, "{colima:?}");
            for instance in [None, Some(instance)] {
                let profile = colima.describe_profile(instance, None, &APPLE_SILICON);
                assert_eq!(profile.choice, choice, "{colima:?}");
            }
        }
    }

    #[test]
    fn only_the_colima_of_the_user_switches_the_docker_context_on_start() {
        let instance = &parse_colima_list(r#"{"name":"nookat","status":"Stopped"}"#).unwrap()[0];
        let config = parse_profile_config("autoActivate: true\n").unwrap();
        let switches = |colima: ManagedColima, instance, config| {
            colima
                .describe_profile(instance, config, &APPLE_SILICON)
                .activates_docker_context
        };

        assert!(switches(colima_of_the_user(), None, None));
        assert!(switches(
            colima_of_the_user(),
            Some(instance),
            Some(&config)
        ));
        assert!(!switches(nookat_engine(), None, None));
        assert!(!switches(nookat_engine(), Some(instance), Some(&config)));
    }
}
