use crate::entities::config::AppConfigV2;
use crate::entities::config::Language;
use crate::entities::config::StartupSettings;
use crate::entities::config::TelemetrySettings;
use crate::entities::config::Theme;
use crate::entities::config::VersionedAppConfig;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum EngineChoice {
    NookatEngine,
    DetectedEngine,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq, Eq)]
#[serde(default)]
pub struct EngineSettings {
    pub choice: Option<EngineChoice>,
    pub docker_context_before_nookat: Option<String>,
    pub setup_unfinished: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq, Eq)]
#[serde(default)]
pub struct AppConfigV3 {
    pub theme: Theme,
    pub language: Language,
    pub telemetry: TelemetrySettings,
    pub startup: StartupSettings,
    pub sidebar_collapsed: bool,
    pub engine: EngineSettings,
}

impl AppConfigV3 {
    #[cfg(any(target_os = "macos", test))]
    pub fn choose_engine(&mut self, choice: EngineChoice) {
        self.switch_engine(choice, false);
    }

    pub fn switch_engine(&mut self, choice: EngineChoice, setup_goes_on: bool) {
        self.engine.choice = Some(choice);
        self.engine.setup_unfinished &= setup_goes_on;
    }

    #[cfg(any(target_os = "macos", test))]
    pub fn forget_nookat_engine(&mut self) {
        self.engine
            .choice
            .take_if(|choice| *choice == EngineChoice::NookatEngine);
        self.engine.setup_unfinished = false;
    }

    #[cfg(any(target_os = "macos", test))]
    pub fn choose_engine_if_undecided(&mut self, choice: EngineChoice) {
        self.engine.choice.get_or_insert(choice);
    }
}

impl From<AppConfigV2> for AppConfigV3 {
    fn from(v2: AppConfigV2) -> Self {
        Self {
            theme: v2.theme,
            language: v2.language,
            telemetry: v2.telemetry,
            startup: v2.startup,
            sidebar_collapsed: v2.sidebar_collapsed,
            engine: EngineSettings::default(),
        }
    }
}

impl From<AppConfigV3> for VersionedAppConfig {
    fn from(v3: AppConfigV3) -> Self {
        VersionedAppConfig::V3(v3)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::DateTime;

    fn v2_with_every_value_changed() -> AppConfigV2 {
        AppConfigV2 {
            theme: Theme::Dark,
            language: Language::Russian,
            telemetry: TelemetrySettings {
                send_anonymous_usage_data: true,
                error_reporting: true,
            },
            startup: StartupSettings {
                start_on_system_startup: true,
                minimize_to_tray: false,
                check_for_updates: true,
                last_update_check: DateTime::from_timestamp(1_700_000_000, 0),
                auto_update_settings: true,
            },
            sidebar_collapsed: true,
        }
    }

    #[test]
    fn test_v2_to_v3_migration_keeps_every_setting_and_leaves_the_choice_open() {
        let v2 = v2_with_every_value_changed();

        let v3 = AppConfigV3::from(v2.clone());

        assert_eq!(
            v3,
            AppConfigV3 {
                theme: v2.theme,
                language: v2.language,
                telemetry: v2.telemetry,
                startup: v2.startup,
                sidebar_collapsed: v2.sidebar_collapsed,
                engine: EngineSettings::default(),
            }
        );
    }

    #[test]
    fn test_migration_fixture_differs_from_the_defaults_in_every_field() {
        let changed = v2_with_every_value_changed();
        let default = AppConfigV2::default();

        assert_ne!(changed.theme, default.theme);
        assert_ne!(changed.language, default.language);
        assert_ne!(
            changed.telemetry.send_anonymous_usage_data,
            default.telemetry.send_anonymous_usage_data
        );
        assert_ne!(
            changed.telemetry.error_reporting,
            default.telemetry.error_reporting
        );
        assert_ne!(
            changed.startup.start_on_system_startup,
            default.startup.start_on_system_startup
        );
        assert_ne!(
            changed.startup.minimize_to_tray,
            default.startup.minimize_to_tray
        );
        assert_ne!(
            changed.startup.check_for_updates,
            default.startup.check_for_updates
        );
        assert_ne!(
            changed.startup.last_update_check,
            default.startup.last_update_check
        );
        assert_ne!(
            changed.startup.auto_update_settings,
            default.startup.auto_update_settings
        );
        assert_ne!(changed.sidebar_collapsed, default.sidebar_collapsed);
    }

    #[test]
    fn test_choosing_an_engine_ends_an_unfinished_setup_and_a_detected_engine_does_not() {
        let mut config = AppConfigV3::default();
        config.engine.setup_unfinished = true;

        config.choose_engine_if_undecided(EngineChoice::DetectedEngine);
        assert!(config.engine.setup_unfinished);

        config.choose_engine(EngineChoice::NookatEngine);
        assert!(!config.engine.setup_unfinished);
    }

    #[test]
    fn test_choosing_an_engine_changes_only_the_engine_choice() {
        let before = AppConfigV3::from(v2_with_every_value_changed());
        let mut after = before.clone();

        after.choose_engine(EngineChoice::NookatEngine);

        assert_eq!(
            after,
            AppConfigV3 {
                engine: EngineSettings {
                    choice: Some(EngineChoice::NookatEngine),
                    ..before.engine.clone()
                },
                ..before
            }
        );
    }

    #[test]
    fn test_fresh_config_has_no_engine_choice() {
        assert_eq!(AppConfigV3::default().engine.choice, None);
    }

    #[test]
    fn test_engine_choice_is_stored_in_snake_case() {
        let config = AppConfigV3 {
            engine: EngineSettings {
                choice: Some(EngineChoice::NookatEngine),
                ..EngineSettings::default()
            },
            ..AppConfigV3::default()
        };

        let stored = serde_json::to_value(VersionedAppConfig::from(config)).unwrap();

        assert_eq!(stored["version"], "3");
        assert_eq!(stored["engine"]["choice"], "nookat_engine");
    }

    #[test]
    fn test_undecided_engine_choice_is_stored_as_null() {
        let stored =
            serde_json::to_value(VersionedAppConfig::from(AppConfigV3::default())).unwrap();

        assert!(stored["engine"]["choice"].is_null());
    }

    #[test]
    fn test_versioned_v3_config_round_trips() {
        let config = AppConfigV3 {
            engine: EngineSettings {
                choice: Some(EngineChoice::DetectedEngine),
                docker_context_before_nookat: Some("orbstack".to_string()),
                setup_unfinished: true,
            },
            ..AppConfigV3::default()
        };

        let json = serde_json::to_string(&VersionedAppConfig::from(config.clone())).unwrap();

        match serde_json::from_str::<VersionedAppConfig>(&json).unwrap() {
            VersionedAppConfig::V3(deserialized) => assert_eq!(deserialized, config),
            _ => panic!("Expected V3 config"),
        }
    }

    #[test]
    fn forgetting_the_nookat_engine_leaves_the_choice_open_only_when_it_was_in_use() {
        let after_removal = |choice| {
            let mut config = AppConfigV3::default();
            config.engine.choice = choice;
            config.engine.setup_unfinished = true;
            config.forget_nookat_engine();
            config.engine
        };

        assert_eq!(
            after_removal(Some(EngineChoice::NookatEngine)),
            EngineSettings::default()
        );
        assert_eq!(
            after_removal(Some(EngineChoice::DetectedEngine)),
            EngineSettings {
                choice: Some(EngineChoice::DetectedEngine),
                ..EngineSettings::default()
            }
        );
    }
}
