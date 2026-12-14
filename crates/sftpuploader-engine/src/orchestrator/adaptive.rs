//! Adaptive parallel uploads (`upload.adaptive_parallel_uploads`): fewer
//! files upload at once while the server is slow, so a busy server is not
//! pushed into dropping connections.
//!
//! The total upload speed is measured over [`WINDOW`]s. A window counts only
//! when the allowed number of uploads was running for most of it (not the
//! end of a Source, Archive builds or the pause between Sources). The
//! reference is the best recent speed, slowly forgotten:
//!
//! - the total speed more than `adaptive_slowdown_percent` below it, and
//!   each upload's speed too: one upload less, down to
//!   `min_parallel_uploads`;
//! - each upload's speed back within half that margin of what one upload
//!   got with every upload running, for [`CALM_WINDOWS`] windows: one more,
//!   up to `max_parallel_uploads`. (Fewer uploads cannot reach the old
//!   total, so recovery is judged per upload.)
//!
//! Failures react at once: an upload attempt that failed in a way another
//! attempt could fix (a dropped connection, an I/O error, a damaged
//! transfer) or a session that could not be opened again takes one upload
//! away, at most once per [`FAILURE_SPACING`] (several uploads failing
//! together count once). No upload is added back until [`QUIET`] has passed
//! without one.
//!
//! The window after a change is not judged: the change needs time to show.

use std::time::Duration;

use tokio::time::Instant;

/// How long one speed measurement lasts.
pub(super) const WINDOW: Duration = Duration::from_secs(10);
/// The share of a window the uploads must have been running at the limit.
const SATURATED_SHARE: f64 = 0.8;
/// Good windows before one more upload is allowed again.
const CALM_WINDOWS: u32 = 3;
/// The reference speed loses this share per window, so a server that
/// stays slower for minutes becomes the new normal.
const FORGET: f64 = 0.02;
/// Failures closer together than this take one upload away only once.
const FAILURE_SPACING: Duration = WINDOW;
/// How long after the last failure no upload is added back.
const QUIET: Duration = Duration::from_secs(60);
/// Observations further apart than this (the transfer was not waiting:
/// between Sources) start a new window.
const MAX_GAP: Duration = Duration::from_secs(1);

/// Why there are fewer uploads now.
#[derive(Debug, Clone, Copy, PartialEq)]
pub(super) enum Why {
    Slower {
        speed: f64,
        reference: f64,
    },
    /// Failed attempts and lost sessions so far in the Run.
    Failures {
        count: u64,
    },
}

/// What a window or a failure decided.
#[derive(Debug, Clone, Copy, PartialEq)]
pub(super) enum Change {
    Fewer { to: usize, why: Why },
    More { to: usize, speed: f64 },
}

struct Window {
    start: Instant,
    bytes: u64,
    saturated: Duration,
}

pub(super) struct Adaptive {
    min: usize,
    max: usize,
    /// `adaptive_slowdown_percent` as a share.
    slowdown: f64,
    limit: usize,
    /// The reference total speed, and one upload's share of it at `max`.
    reference: Option<(f64, f64)>,
    last: Option<(Instant, u64)>,
    window: Option<Window>,
    cooldown: bool,
    calm: u32,
    /// Failures seen so far, the last one, and the last cut they caused.
    failures: u64,
    last_failure: Option<Instant>,
    last_cut: Option<Instant>,
}

impl Adaptive {
    pub(super) fn new(min: u32, max: u32, slowdown_percent: u32) -> Self {
        let max = (max as usize).max(1);
        Self {
            min: (min as usize).clamp(1, max),
            max,
            slowdown: f64::from(slowdown_percent.clamp(1, 90)) / 100.0,
            limit: max,
            reference: None,
            last: None,
            window: None,
            cooldown: false,
            calm: 0,
            failures: 0,
            last_failure: None,
            last_cut: None,
        }
    }

    /// The Run's count of failed attempts and lost sessions so far: when it
    /// grew, one upload less (at most once per [`FAILURE_SPACING`]).
    pub(super) fn failures(&mut self, now: Instant, count: u64) -> Option<Change> {
        if count <= self.failures {
            return None;
        }
        self.failures = count;
        self.last_failure = Some(now);
        self.calm = 0;
        let spaced = self
            .last_cut
            .is_none_or(|cut| now.saturating_duration_since(cut) >= FAILURE_SPACING);
        if !spaced || self.limit <= self.min {
            return None;
        }
        self.last_cut = Some(now);
        self.limit -= 1;
        // The window running now saw the failure: start over.
        self.cooldown = true;
        self.window = None;
        self.last = None;
        Some(Change::Fewer {
            to: self.limit,
            why: Why::Failures { count },
        })
    }

    /// How many uploads may run at once now.
    pub(super) fn limit(&self) -> usize {
        self.limit
    }

    /// Fewer sessions could be opened than configured: never above `max`.
    pub(super) fn cap(&mut self, max: usize) {
        self.max = max.max(1);
        self.min = self.min.min(self.max);
        self.limit = self.limit.min(self.max);
    }

    /// One observation: the acknowledged bytes so far and how many uploads
    /// are running. Returns a change when a window ends with one.
    pub(super) fn observe(&mut self, now: Instant, bytes: u64, active: usize) -> Option<Change> {
        let previous = self.last.replace((now, bytes));
        let fresh = |now| Window {
            start: now,
            bytes,
            saturated: Duration::ZERO,
        };
        let Some((then, then_bytes)) = previous else {
            self.window = Some(fresh(now));
            return None;
        };
        let gap = now.saturating_duration_since(then);
        // A retried transfer's bytes are taken back: start over.
        if gap > MAX_GAP || bytes < then_bytes {
            self.window = Some(fresh(now));
            return None;
        }
        let window = self.window.get_or_insert_with(|| fresh(now));
        if active >= self.limit {
            window.saturated += gap;
        }
        let span = now.saturating_duration_since(window.start);
        if span < WINDOW {
            return None;
        }
        let ended = self.window.replace(fresh(now)).expect("a window");
        if ended.saturated.as_secs_f64() < span.as_secs_f64() * SATURATED_SHARE {
            return None;
        }
        let speed = bytes.saturating_sub(ended.bytes) as f64 / span.as_secs_f64();
        self.judge(now, speed)
    }

    fn judge(&mut self, now: Instant, speed: f64) -> Option<Change> {
        if std::mem::take(&mut self.cooldown) {
            return None;
        }
        let each = speed / self.limit as f64;
        let Some((reference, each_reference)) = self
            .reference
            .map(|(r, e)| (r * (1.0 - FORGET), e * (1.0 - FORGET)))
        else {
            self.reference = Some((speed, each));
            return None;
        };
        // Slow: the total fell, and each upload is slower too (fewer
        // uploads cannot reach the old total even when each is fast).
        let slow = speed < reference * (1.0 - self.slowdown)
            && each < each_reference * (1.0 - self.slowdown);
        if slow {
            self.reference = Some((reference, each_reference));
            self.calm = 0;
            if self.limit <= self.min {
                return None;
            }
            self.limit -= 1;
            self.cooldown = true;
            return Some(Change::Fewer {
                to: self.limit,
                why: Why::Slower { speed, reference },
            });
        }
        let at_max = self.limit >= self.max;
        let each_reference = if at_max {
            each_reference.max(each)
        } else {
            each_reference
        };
        self.reference = Some((reference.max(speed), each_reference));
        let failed_lately = self
            .last_failure
            .is_some_and(|at| now.saturating_duration_since(at) < QUIET);
        if at_max || failed_lately || each < each_reference * (1.0 - self.slowdown / 2.0) {
            self.calm = 0;
            return None;
        }
        self.calm += 1;
        if self.calm < CALM_WINDOWS {
            return None;
        }
        self.calm = 0;
        self.limit += 1;
        self.cooldown = true;
        Some(Change::More {
            to: self.limit,
            speed,
        })
    }
}

/// A speed for people: `1.5 MB/s`.
pub(super) fn rate(bytes_per_second: f64) -> String {
    if bytes_per_second >= 1e6 {
        format!("{:.1} MB/s", bytes_per_second / 1e6)
    } else {
        format!("{:.0} kB/s", bytes_per_second / 1e3)
    }
}
