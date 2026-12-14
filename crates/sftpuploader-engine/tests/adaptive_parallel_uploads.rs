//! `upload.adaptive_parallel_uploads`: while the upload speed is down, or
//! uploads fail and connections drop, fewer files upload at once (down to
//! `upload.min_parallel_uploads`), and more again once the server copes.

use std::sync::Arc;
use std::time::Duration;

use sftpuploader_core::config::Config;
use sftpuploader_core::run::ExitCode;
use sftpuploader_engine::fakes::{FakeClock, FakeRemote, FakeSecrets, FakeSource, FakeSources};
use sftpuploader_engine::{Engine, EngineDeps, RunEvent, RunRequest};
use time::macros::datetime;
use tokio::time::Instant;

const KIB: usize = 1024;
/// Few enough that the Manifest fits the fake's pipe under paused time.
const FILES: usize = 128;
const SIZE: usize = 192 * KIB;
const FAST: Duration = Duration::from_millis(250);
/// A busy server: a quarter of the speed.
const SLOW: Duration = Duration::from_millis(1000);

fn config(adaptive: bool, min: u32) -> Config {
    Config::from_toml_str(&format!(
        r#"
[sftp]
host = "sftp.example.invalid"
remote_root = "/upload"

[upload]
max_parallel_uploads = 3
adaptive_parallel_uploads = {adaptive}
min_parallel_uploads = {min}

[[source]]
name = "alpha"
"#
    ))
    .unwrap()
}

/// 192 KiB files acknowledged 16 KiB every 250 ms: 64 KiB/s per session
/// while the server is fast.
fn world() -> (FakeRemote, Engine) {
    let remote = FakeRemote::new();
    remote.ack_slowly(16 * KIB, FAST);
    let source = (0..FILES).fold(FakeSource::new(), |source, i| {
        source.file(&format!("f{i:03}.bin"), &vec![i as u8; SIZE])
    });
    let engine = Engine::new(EngineDeps {
        remote: Arc::new(remote.clone()),
        sources: Arc::new(FakeSources::new().with("alpha", source)),
        clock: Arc::new(FakeClock::at(datetime!(2026-12-14 10:00:00 UTC))),
        secrets: Arc::new(FakeSecrets::new()),
    });
    (remote, engine)
}

struct Seen {
    /// (seconds since the start, uploads running).
    active: Vec<(f64, usize)>,
    /// (seconds since the start, message).
    warnings: Vec<(f64, String)>,
    exit: ExitCode,
}

/// Uploads already running finish first: at the slow speed a file takes
/// 12 s.
const DRAIN: f64 = 13.0;

impl Seen {
    /// The speed warnings: (when, message).
    fn slower(&self) -> Vec<&(f64, String)> {
        self.warnings
            .iter()
            .filter(|(_, w)| w.contains("the upload speed fell to"))
            .collect()
    }

    /// The failure warnings: (when, message).
    fn struggling(&self) -> Vec<&(f64, String)> {
        self.warnings
            .iter()
            .filter(|(_, w)| w.contains("the server dropped a connection or an upload failed"))
            .collect()
    }

    /// The most uploads running at once between two times (seconds).
    fn most_between(&self, from: f64, to: f64) -> usize {
        self.active
            .iter()
            .filter(|(t, _)| (from..to).contains(t))
            .map(|&(_, n)| n)
            .max()
            .unwrap_or(0)
    }
}

/// Runs the upload; the server is slow from 25 s to 70 s.
async fn run(config: Config) -> (Seen, FakeRemote) {
    run_with(config, true, |_| {}).await
}

/// Runs the upload after `prepare`; with `slow`, the server is slow from
/// 25 s to 70 s.
async fn run_with(
    config: Config,
    slow: bool,
    prepare: impl FnOnce(&FakeRemote),
) -> (Seen, FakeRemote) {
    let (remote, engine) = world();
    prepare(&remote);
    let start = Instant::now();
    let busy = remote.clone();
    if slow {
        tokio::spawn(async move {
            tokio::time::sleep(Duration::from_secs(25)).await;
            busy.ack_slowly(16 * KIB, SLOW);
            tokio::time::sleep(Duration::from_secs(45)).await;
            busy.ack_slowly(16 * KIB, FAST);
        });
    }
    let mut handle = engine.start(RunRequest::upload(config));
    let mut events = handle.events();
    let mut progress = handle.progress();
    // Read events while the Run goes, so their channel never fills.
    let warnings = tokio::spawn(async move {
        let mut warnings = Vec::new();
        while let Some(event) = events.recv().await {
            if let RunEvent::Warning { message, .. } = event {
                warnings.push((start.elapsed().as_secs_f64(), message));
            }
        }
        warnings
    });
    let mut active = Vec::new();
    while let Some(snapshot) = progress.changed().await {
        active.push((start.elapsed().as_secs_f64(), snapshot.active.len()));
    }
    let result = handle.join().await;
    let warnings = warnings.await.unwrap();
    let seen = Seen {
        active,
        warnings,
        exit: result.exit_code,
    };
    (seen, remote)
}

#[tokio::test(start_paused = true)]
async fn a_slow_server_gets_fewer_uploads_at_once_and_more_once_it_recovers() {
    let (seen, remote) = run(config(true, 1)).await;

    assert_eq!(seen.exit, ExitCode::Ok);
    assert_eq!(seen.most_between(0.0, 25.0), 3, "all three while fast");
    // Two slow windows: one upload less each, down to the minimum.
    let slower = seen.slower();
    assert_eq!(slower.len(), 2, "{:?}", seen.warnings);
    let (first, second) = (slower[0], slower[1]);
    assert!(
        first.1.contains("uploading at most 2 files at once"),
        "{}",
        first.1
    );
    assert!(
        second.1.contains("uploading at most 1 file at once"),
        "{}",
        second.1
    );
    assert!((25.0..50.0).contains(&first.0), "{first:?}");
    assert_eq!(seen.most_between(first.0 + DRAIN, second.0), 2);
    // Fast again from 70 s; more only after three good windows.
    assert_eq!(seen.most_between(second.0 + DRAIN, 95.0), 1);
    // Recovered: back to all three.
    let last = seen.active.last().unwrap().0;
    assert_eq!(seen.most_between(140.0, last), 3);
    for i in 0..FILES {
        assert!(
            remote
                .object(&format!("/upload/alpha/f{i:03}.bin"))
                .is_some(),
            "f{i:03}"
        );
    }
}

#[tokio::test(start_paused = true)]
async fn never_fewer_than_the_minimum() {
    let (seen, _) = run(config(true, 2)).await;

    assert_eq!(seen.exit, ExitCode::Ok);
    let slower = seen.slower();
    assert_eq!(slower.len(), 1, "{:?}", seen.warnings);
    assert!(slower[0].1.contains("at most 2 files"), "{}", slower[0].1);
    assert_eq!(seen.most_between(slower[0].0 + DRAIN, 95.0), 2);
}

#[tokio::test(start_paused = true)]
async fn off_by_default_the_number_never_changes() {
    assert!(!Config::default().upload.adaptive_parallel_uploads);

    let (seen, _) = run(config(false, 1)).await;

    assert_eq!(seen.exit, ExitCode::Ok);
    assert_eq!(seen.most_between(55.0, 70.0), 3);
    assert!(seen.slower().is_empty(), "{:?}", seen.warnings);
}

fn path(i: usize) -> String {
    format!("/upload/alpha/f{i:03}.bin")
}

/// The failed uploads try again (2 s later, 3 s each) before the lower
/// limit shows.
const RETRIED: f64 = 10.0;

#[tokio::test(start_paused = true)]
async fn uploads_failing_together_take_one_upload_away_once() {
    // The second three files start together, and each fails once.
    let (seen, remote) = run_with(config(true, 1), false, |remote| {
        for i in 3..6 {
            remote.fail_uploads_transiently(&path(i), 1, "connection reset by peer");
        }
    })
    .await;

    assert_eq!(seen.exit, ExitCode::Ok, "every retry succeeds");
    let struggling = seen.struggling();
    assert_eq!(struggling.len(), 1, "{:?}", seen.warnings);
    let (cut, message) = struggling[0];
    assert!(
        message.contains("uploading at most 2 files at once"),
        "{message}"
    );
    assert!(message.contains("3 so far"), "{message}");
    assert!(*cut < 10.0, "at once, not after a window: {cut}");
    // No upload back while it was failing lately.
    assert_eq!(seen.most_between(cut + RETRIED, cut + 60.0), 2);
    // Then, at the good speed, back to all three.
    let last = seen.active.last().unwrap().0;
    assert_eq!(seen.most_between(cut + 100.0, last), 3);
    assert!(seen.slower().is_empty(), "{:?}", seen.warnings);
    for i in 0..FILES {
        assert!(remote.object(&path(i)).is_some(), "f{i:03}");
    }
}

#[tokio::test(start_paused = true)]
async fn failures_apart_take_one_upload_away_each() {
    let (seen, _) = run_with(config(true, 1), false, |remote| {
        remote.fail_uploads_transiently(&path(3), 1, "connection reset by peer");
        remote.fail_uploads_transiently(&path(30), 1, "connection reset by peer");
    })
    .await;

    assert_eq!(seen.exit, ExitCode::Ok);
    let struggling = seen.struggling();
    assert_eq!(struggling.len(), 2, "{:?}", seen.warnings);
    let (first, second) = (struggling[0], struggling[1]);
    assert!(first.1.contains("at most 2 files"), "{}", first.1);
    assert!(second.1.contains("at most 1 file at once"), "{}", second.1);
    assert!(second.0 - first.0 >= 10.0, "{struggling:?}");
    assert_eq!(seen.most_between(second.0 + RETRIED, second.0 + 60.0), 1);
}

#[tokio::test(start_paused = true)]
async fn a_failure_that_is_not_the_server_struggling_changes_nothing() {
    // A refusal (permission denied) fails the file without a retry.
    let (seen, _) = run_with(config(true, 1), false, |remote| {
        remote.fail_uploads_to(&path(3), "permission denied");
    })
    .await;

    assert_eq!(seen.exit, ExitCode::SomeFailed);
    assert!(seen.struggling().is_empty(), "{:?}", seen.warnings);
    assert_eq!(seen.most_between(20.0, 40.0), 3);
}

#[tokio::test(start_paused = true)]
async fn without_adaptive_failures_change_nothing() {
    let (seen, _) = run_with(config(false, 1), false, |remote| {
        for i in 3..6 {
            remote.fail_uploads_transiently(&path(i), 1, "connection reset by peer");
        }
    })
    .await;

    assert_eq!(seen.exit, ExitCode::Ok);
    assert!(seen.struggling().is_empty(), "{:?}", seen.warnings);
    assert_eq!(seen.most_between(20.0, 40.0), 3);
}
