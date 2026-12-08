use super::EngineStatus;
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq, Default)]
pub struct EngineTimeline {
    pub status_since: DateTime<Utc>,
    pub last_reachable_at: Option<DateTime<Utc>>,
}

#[derive(Debug, Clone)]
pub struct EngineStatusHistory {
    status: EngineStatus,
    timeline: EngineTimeline,
}

impl EngineStatusHistory {
    pub fn starting_at(at: DateTime<Utc>) -> Self {
        Self {
            status: EngineStatus::Unknown,
            timeline: EngineTimeline {
                status_since: at,
                last_reachable_at: None,
            },
        }
    }

    pub fn record(&mut self, status: &EngineStatus, at: DateTime<Utc>) {
        if *status != self.status {
            self.status = status.clone();
            self.timeline.status_since = at;
        }
        if matches!(status, EngineStatus::Running(_)) {
            self.timeline.last_reachable_at = Some(at);
        }
    }

    pub fn timeline(&self) -> EngineTimeline {
        self.timeline.clone()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::entities::{EndpointFailure, EngineInfo, EngineUnreachable};
    use chrono::TimeZone;

    fn at(minute: u32) -> DateTime<Utc> {
        Utc.with_ymd_and_hms(2026, 12, 7, 10, minute, 0).unwrap()
    }

    fn refused() -> EngineStatus {
        EngineStatus::Unreachable(EngineUnreachable::Endpoint {
            engine: "Colima".to_string(),
            endpoint: "unix:///Users/me/.colima/default/docker.sock".to_string(),
            failure: EndpointFailure::Refused,
        })
    }

    #[test]
    fn starts_unknown_and_never_reached() {
        let history = EngineStatusHistory::starting_at(at(0));

        assert_eq!(
            history.timeline(),
            EngineTimeline {
                status_since: at(0),
                last_reachable_at: None,
            }
        );
    }

    #[test]
    fn keeps_the_time_of_the_change_while_the_status_stays_the_same() {
        let mut history = EngineStatusHistory::starting_at(at(0));

        history.record(&refused(), at(1));
        history.record(&refused(), at(2));

        assert_eq!(history.timeline().status_since, at(1));
        assert_eq!(history.timeline().last_reachable_at, None);
    }

    #[test]
    fn remembers_the_last_time_the_engine_answered_after_it_stops_answering() {
        let mut history = EngineStatusHistory::starting_at(at(0));

        history.record(&EngineStatus::Running(EngineInfo::Docker), at(1));
        history.record(&EngineStatus::Running(EngineInfo::Docker), at(5));
        history.record(&refused(), at(6));

        assert_eq!(
            history.timeline(),
            EngineTimeline {
                status_since: at(6),
                last_reachable_at: Some(at(5)),
            }
        );
    }

    #[test]
    fn a_different_reason_is_a_status_change() {
        let mut history = EngineStatusHistory::starting_at(at(0));

        history.record(&refused(), at(1));
        history.record(
            &EngineStatus::Unreachable(EngineUnreachable::NoEngine),
            at(3),
        );

        assert_eq!(history.timeline().status_since, at(3));
    }
}
