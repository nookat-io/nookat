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
                send_anonymous_usage_data: false,
                error_reporting: false,
            },
            startup: StartupSettings {
                start_on_system_startup: true,
                minimize_to_tray: false,
                check_for_updates: false,
                last_update_check: DateTime::from_timestamp(1_700_000_000, 0),
                auto_update_settings: false,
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
                engine: EngineSettings { choice: None },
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
            },
            ..AppConfigV3::default()
        };

        let json = serde_json::to_string(&VersionedAppConfig::from(config.clone())).unwrap();

        match serde_json::from_str::<VersionedAppConfig>(&json).unwrap() {
            VersionedAppConfig::V3(deserialized) => assert_eq!(deserialized, config),
            _ => panic!("Expected V3 config"),
        }
    }
}
