use crate::entities::ColimaArchitecture;
use std::borrow::Cow;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ArtifactLayout {
    Executable {
        install_as: &'static str,
    },
    DockerCliPlugin {
        install_as: &'static str,
    },
    PrefixArchive,
    ArchivedExecutable {
        path_in_archive: &'static str,
        install_as: &'static str,
    },
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ReleaseArtifact {
    pub name: &'static str,
    pub version: &'static str,
    pub url: Cow<'static, str>,
    pub sha256: Cow<'static, str>,
    pub download_bytes: u64,
    pub unpacked_bytes: u64,
    pub layout: ArtifactLayout,
    pub check_command: &'static str,
}

pub(super) const COLIMA: &str = "Colima";
pub(super) const COLIMA_VERSION: &str = "0.10.3";
pub(super) const LIMA: &str = "Lima";
pub(super) const LIMA_VERSION: &str = "2.3.2";
pub(super) const DOCKER_CLI: &str = "Docker CLI";
pub(super) const DOCKER_CLI_VERSION: &str = "29.10.0";
pub(super) const DOCKER_COMPOSE: &str = "Docker Compose";
pub(super) const DOCKER_COMPOSE_VERSION: &str = "5.8.1";
pub(super) const DOCKER_BUILDX: &str = "Docker Buildx";
pub(super) const DOCKER_BUILDX_VERSION: &str = "0.39.1";

const COLIMA_EXECUTABLE: ArtifactLayout = ArtifactLayout::Executable {
    install_as: "colima",
};
const DOCKER_CLI_EXECUTABLE: ArtifactLayout = ArtifactLayout::ArchivedExecutable {
    path_in_archive: "docker/docker",
    install_as: "docker",
};
const DOCKER_COMPOSE_PLUGIN: ArtifactLayout = ArtifactLayout::DockerCliPlugin {
    install_as: "docker-compose",
};
const DOCKER_BUILDX_PLUGIN: ArtifactLayout = ArtifactLayout::DockerCliPlugin {
    install_as: "docker-buildx",
};

const APPLE_SILICON_RELEASES: [ReleaseArtifact; 5] = [
    ReleaseArtifact {
        name: COLIMA,
        version: COLIMA_VERSION,
        url: Cow::Borrowed(
            "https://github.com/abiosoft/colima/releases/download/v0.10.3/colima-Darwin-arm64",
        ),
        sha256: Cow::Borrowed("980ad8bf61a4ca370243f4cb41401a61276dcd2c2502bee7b9b86f9250169f34"),
        download_bytes: 15_656_320,
        unpacked_bytes: 15_656_320,
        layout: COLIMA_EXECUTABLE,
        check_command: "colima",
    },
    ReleaseArtifact {
        name: LIMA,
        version: LIMA_VERSION,
        url: Cow::Borrowed(
            "https://github.com/lima-vm/lima/releases/download/v2.3.2/lima-2.3.2-Darwin-arm64.tar.gz",
        ),
        sha256: Cow::Borrowed("40fcf4757d218735382c25ac69b82eb6cff87e85f55eb476352372080d92cf51"),
        download_bytes: 53_190_364,
        unpacked_bytes: 118_725_364,
        layout: ArtifactLayout::PrefixArchive,
        check_command: "limactl",
    },
    ReleaseArtifact {
        name: DOCKER_CLI,
        version: DOCKER_CLI_VERSION,
        url: Cow::Borrowed(
            "https://download.docker.com/mac/static/stable/aarch64/docker-29.10.0.tgz",
        ),
        sha256: Cow::Borrowed("84025e01f7716eb8bd1064c49a9d2b3a38547fa963983e81017c73ee8c5d540b"),
        download_bytes: 10_331_557,
        unpacked_bytes: 33_174_226,
        layout: DOCKER_CLI_EXECUTABLE,
        check_command: "docker",
    },
    ReleaseArtifact {
        name: DOCKER_COMPOSE,
        version: DOCKER_COMPOSE_VERSION,
        url: Cow::Borrowed(
            "https://github.com/docker/compose/releases/download/v5.8.1/docker-compose-darwin-aarch64",
        ),
        sha256: Cow::Borrowed("775ddf9cfad37b21a29dd83707481d3806c2a83ed2139bc5f19543857d341d81"),
        download_bytes: 31_680_242,
        unpacked_bytes: 31_680_242,
        layout: DOCKER_COMPOSE_PLUGIN,
        check_command: "docker-compose",
    },
    ReleaseArtifact {
        name: DOCKER_BUILDX,
        version: DOCKER_BUILDX_VERSION,
        url: Cow::Borrowed(
            "https://github.com/docker/buildx/releases/download/v0.39.1/buildx-v0.39.1.darwin-arm64",
        ),
        sha256: Cow::Borrowed("7a7f10602f0826d36b046e8db012b4cbfaa4ba56f9d2a5d374fe5bb7ae864fc4"),
        download_bytes: 65_238_528,
        unpacked_bytes: 65_238_528,
        layout: DOCKER_BUILDX_PLUGIN,
        check_command: "docker-buildx",
    },
];

const INTEL_RELEASES: [ReleaseArtifact; 5] = [
    ReleaseArtifact {
        name: COLIMA,
        version: COLIMA_VERSION,
        url: Cow::Borrowed(
            "https://github.com/abiosoft/colima/releases/download/v0.10.3/colima-Darwin-x86_64",
        ),
        sha256: Cow::Borrowed("3082737fe8a98afda11cba7d9a20b6e56fe80c6153464beda04bec630758770b"),
        download_bytes: 16_954_240,
        unpacked_bytes: 16_954_240,
        layout: COLIMA_EXECUTABLE,
        check_command: "colima",
    },
    ReleaseArtifact {
        name: LIMA,
        version: LIMA_VERSION,
        url: Cow::Borrowed(
            "https://github.com/lima-vm/lima/releases/download/v2.3.2/lima-2.3.2-Darwin-x86_64.tar.gz",
        ),
        sha256: Cow::Borrowed("ee8fdd7001c04ae27056b212cef451a5453fa9533858a2d74773dc8a179f9f6f"),
        download_bytes: 39_772_557,
        unpacked_bytes: 88_531_093,
        layout: ArtifactLayout::PrefixArchive,
        check_command: "limactl",
    },
    ReleaseArtifact {
        name: DOCKER_CLI,
        version: DOCKER_CLI_VERSION,
        url: Cow::Borrowed(
            "https://download.docker.com/mac/static/stable/x86_64/docker-29.10.0.tgz",
        ),
        sha256: Cow::Borrowed("18fd600a2fc0bc2e62f34f66b0fd717dc2a774aa533bf3cef98011b9d37e0459"),
        download_bytes: 11_235_689,
        unpacked_bytes: 35_134_512,
        layout: DOCKER_CLI_EXECUTABLE,
        check_command: "docker",
    },
    ReleaseArtifact {
        name: DOCKER_COMPOSE,
        version: DOCKER_COMPOSE_VERSION,
        url: Cow::Borrowed(
            "https://github.com/docker/compose/releases/download/v5.8.1/docker-compose-darwin-x86_64",
        ),
        sha256: Cow::Borrowed("59ddcb7f6a077b2b11b361fca4c62a1de20fd44054ec6c98188c9bb993db4fbb"),
        download_bytes: 34_056_496,
        unpacked_bytes: 34_056_496,
        layout: DOCKER_COMPOSE_PLUGIN,
        check_command: "docker-compose",
    },
    ReleaseArtifact {
        name: DOCKER_BUILDX,
        version: DOCKER_BUILDX_VERSION,
        url: Cow::Borrowed(
            "https://github.com/docker/buildx/releases/download/v0.39.1/buildx-v0.39.1.darwin-amd64",
        ),
        sha256: Cow::Borrowed("52f6c18ba57d1d103aaaecd9c38087af124909c83aa8aa66fd6f130fc6c0619d"),
        download_bytes: 70_487_664,
        unpacked_bytes: 70_487_664,
        layout: DOCKER_BUILDX_PLUGIN,
        check_command: "docker-buildx",
    },
];

pub fn pinned_releases(architecture: ColimaArchitecture) -> Vec<ReleaseArtifact> {
    match architecture {
        ColimaArchitecture::Aarch64 => APPLE_SILICON_RELEASES.to_vec(),
        ColimaArchitecture::X86_64 => INTEL_RELEASES.to_vec(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn every_release() -> Vec<ReleaseArtifact> {
        [ColimaArchitecture::Aarch64, ColimaArchitecture::X86_64]
            .into_iter()
            .flat_map(pinned_releases)
            .collect()
    }

    #[test]
    fn installs_colima_lima_and_the_docker_cli_followed_by_its_plugins() {
        for architecture in [ColimaArchitecture::Aarch64, ColimaArchitecture::X86_64] {
            let names: Vec<&str> = pinned_releases(architecture)
                .into_iter()
                .map(|release| release.name)
                .collect();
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
        }
    }

    #[test]
    fn every_download_is_pinned_to_a_sha256_digest() {
        for release in every_release() {
            assert_eq!(release.sha256.len(), 64, "{}", release.url);
            assert!(
                release
                    .sha256
                    .chars()
                    .all(|c| c.is_ascii_digit() || ('a'..='f').contains(&c)),
                "{}",
                release.url
            );
        }
    }

    #[test]
    fn every_download_comes_from_an_official_https_release_of_its_version() {
        let official_sources = [
            "https://github.com/abiosoft/colima/releases/download/",
            "https://github.com/lima-vm/lima/releases/download/",
            "https://download.docker.com/mac/static/stable/",
            "https://github.com/docker/compose/releases/download/",
            "https://github.com/docker/buildx/releases/download/",
        ];

        for release in every_release() {
            assert!(
                official_sources
                    .iter()
                    .any(|source| release.url.starts_with(source)),
                "{}",
                release.url
            );
            assert!(release.url.contains(release.version), "{}", release.url);
        }
    }

    #[test]
    fn downloads_match_the_architecture_of_the_mac() {
        assert!(pinned_releases(ColimaArchitecture::Aarch64)
            .iter()
            .all(|release| release.url.contains("arm64") || release.url.contains("aarch64")));
        assert!(pinned_releases(ColimaArchitecture::X86_64)
            .iter()
            .all(|release| release.url.contains("x86_64") || release.url.contains("amd64")));
    }
}
