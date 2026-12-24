use super::releases::{
    COLIMA, COLIMA_VERSION, DOCKER_BUILDX, DOCKER_BUILDX_VERSION, DOCKER_CLI, DOCKER_CLI_VERSION,
    DOCKER_COMPOSE, DOCKER_COMPOSE_VERSION, LIMA, LIMA_VERSION,
};
use crate::entities::EngineLicense;

const MIT: &str = "MIT License";
const APACHE_2: &str = "Apache License 2.0";

pub fn program_licenses() -> Vec<EngineLicense> {
    vec![
        EngineLicense {
            name: COLIMA.to_string(),
            version: COLIMA_VERSION.to_string(),
            license: MIT.to_string(),
            url: format!("https://github.com/abiosoft/colima/blob/v{COLIMA_VERSION}/LICENSE"),
        },
        EngineLicense {
            name: LIMA.to_string(),
            version: LIMA_VERSION.to_string(),
            license: APACHE_2.to_string(),
            url: format!("https://github.com/lima-vm/lima/blob/v{LIMA_VERSION}/LICENSE"),
        },
        EngineLicense {
            name: DOCKER_CLI.to_string(),
            version: DOCKER_CLI_VERSION.to_string(),
            license: APACHE_2.to_string(),
            url: format!("https://github.com/docker/cli/blob/v{DOCKER_CLI_VERSION}/LICENSE"),
        },
        EngineLicense {
            name: DOCKER_COMPOSE.to_string(),
            version: DOCKER_COMPOSE_VERSION.to_string(),
            license: APACHE_2.to_string(),
            url: format!(
                "https://github.com/docker/compose/blob/v{DOCKER_COMPOSE_VERSION}/LICENSE"
            ),
        },
        EngineLicense {
            name: DOCKER_BUILDX.to_string(),
            version: DOCKER_BUILDX_VERSION.to_string(),
            license: APACHE_2.to_string(),
            url: format!("https://github.com/docker/buildx/blob/v{DOCKER_BUILDX_VERSION}/LICENSE"),
        },
    ]
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::entities::ColimaArchitecture;
    use crate::services::binary_install::pinned_releases;
    use serde_json::json;

    #[test]
    fn lists_the_programs_and_versions_that_the_setup_installs_in_the_same_order() {
        let licensed: Vec<(String, String)> = program_licenses()
            .into_iter()
            .map(|program| (program.name, program.version))
            .collect();
        let names: Vec<&str> = licensed.iter().map(|(name, _)| name.as_str()).collect();
        assert_eq!(
            names,
            [
                "Colima",
                "Lima",
                "Docker CLI",
                "Docker Compose",
                "Docker Buildx"
            ]
        );

        for architecture in [ColimaArchitecture::Aarch64, ColimaArchitecture::X86_64] {
            let installed: Vec<(String, String)> = pinned_releases(architecture)
                .into_iter()
                .map(|release| (release.name.to_string(), release.version.to_string()))
                .collect();
            assert_eq!(licensed, installed);
        }
    }

    #[test]
    fn every_license_is_named_and_links_to_the_official_repository_at_its_version() {
        let official_repositories = [
            ("Colima", "https://github.com/abiosoft/colima"),
            ("Lima", "https://github.com/lima-vm/lima"),
            ("Docker CLI", "https://github.com/docker/cli"),
            ("Docker Compose", "https://github.com/docker/compose"),
            ("Docker Buildx", "https://github.com/docker/buildx"),
        ];
        let programs = program_licenses();
        assert_eq!(programs.len(), official_repositories.len());

        for (program, (name, repository)) in programs.iter().zip(official_repositories) {
            assert_eq!(program.name, name);
            assert!(!program.license.is_empty(), "{name}");
            assert_eq!(
                program.url,
                format!("{repository}/blob/v{}/LICENSE", program.version)
            );
        }
    }

    #[test]
    fn describes_a_license_in_the_shape_the_frontend_reads() {
        let colima = program_licenses().remove(0);

        assert_eq!(
            serde_json::to_value(colima).unwrap(),
            json!({
                "name": "Colima",
                "version": "0.10.3",
                "license": "MIT License",
                "url": "https://github.com/abiosoft/colima/blob/v0.10.3/LICENSE"
            })
        );
    }
}
