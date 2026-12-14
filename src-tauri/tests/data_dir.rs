//! The Data Directory and Machine Config from the app: a default Machine
//! Config when the app opens without one, and the administrator step
//! (`--init-data-dir`) as a button.

use std::path::{Path, PathBuf};

use sftpuploader_app::settings::Settings;
use sftpuploader_core::config::ConfigInputs;
use sftpuploader_engine::secrets::LayeredSecrets;

struct World {
    _base: tempfile::TempDir,
    data: PathBuf,
    settings: Settings,
}

impl World {
    /// The app as launched: the Machine Config is `config.toml` in the
    /// Data Directory (`state.path` from the environment), no `--config`.
    fn new(env: Vec<(String, String)>) -> Self {
        let base = tempfile::tempdir().unwrap();
        let data = base.path().join("data");
        let mut env = env;
        env.push((
            "SFTPUPLOADER_STATE__PATH".into(),
            data.display().to_string(),
        ));
        let inputs = ConfigInputs {
            machine_config: Some(data.join("config.toml")),
            machine_config_required: false,
            user_overrides: Some(base.path().join("account").join("overrides.toml")),
            env: env.clone(),
            flags: Vec::new(),
        };
        let settings = Settings::new(inputs, LayeredSecrets::new(env, None), None, None);
        Self {
            _base: base,
            data,
            settings,
        }
    }

    fn machine(&self) -> PathBuf {
        self.data.join("config.toml")
    }
}

fn shown(path: &Path) -> Option<String> {
    Some(path.display().to_string())
}

#[test]
fn opening_with_a_data_directory_but_no_machine_config_writes_the_defaults() {
    let world = World::new(Vec::new());
    std::fs::create_dir_all(&world.data).unwrap();

    let created = world.settings.ensure_machine_config().unwrap();

    assert_eq!(created, Some(world.machine()));
    let text = std::fs::read_to_string(world.machine()).unwrap();
    assert!(text.contains("# port = 22"), "{text}");
    let view = world.settings.view();
    assert!(view.machine_config_writable);
    assert!(
        view.problems
            .iter()
            .all(|p| p.severity != sftpuploader_core::config::Severity::Error)
    );
}

#[test]
fn an_existing_machine_config_is_never_replaced() {
    let world = World::new(Vec::new());
    std::fs::create_dir_all(&world.data).unwrap();
    std::fs::write(world.machine(), "schema_version = 1\n").unwrap();

    assert_eq!(world.settings.ensure_machine_config().unwrap(), None);
    assert_eq!(
        std::fs::read_to_string(world.machine()).unwrap(),
        "schema_version = 1\n"
    );
}

#[test]
fn without_a_data_directory_nothing_is_created_and_the_view_says_so() {
    let world = World::new(Vec::new());

    assert_eq!(world.settings.ensure_machine_config().unwrap(), None);

    assert!(!world.data.exists());
    let view = world.settings.view();
    assert_eq!(view.data_dir, shown(&world.data));
    assert!(!view.data_dir_exists);
}

#[test]
fn a_machine_config_named_with_config_is_not_created() {
    let base = tempfile::tempdir().unwrap();
    let inputs = ConfigInputs {
        machine_config: Some(base.path().join("named.toml")),
        machine_config_required: true,
        user_overrides: None,
        env: Vec::new(),
        flags: Vec::new(),
    };
    let settings = Settings::new(inputs, LayeredSecrets::new(Vec::new(), None), None, None);

    assert_eq!(settings.ensure_machine_config().unwrap(), None);
    assert!(!base.path().join("named.toml").exists());
}

/// The primary group of this account, so creating needs no administrator.
#[cfg(unix)]
fn own_group() -> String {
    let out = std::process::Command::new("id")
        .arg("-gn")
        .output()
        .unwrap();
    String::from_utf8(out.stdout).unwrap().trim().to_owned()
}

#[cfg(unix)]
#[test]
fn the_button_creates_the_shared_data_directory_and_its_machine_config() {
    use std::os::unix::fs::MetadataExt;
    let group = own_group();
    let world = World::new(vec![(
        "SFTPUPLOADER_STATE__ACCESS_GROUP".into(),
        group.clone(),
    )]);

    let created = world.settings.init_data_dir().unwrap();

    assert_eq!(Some(created.path.clone()), shown(&world.data));
    assert_eq!(created.group, group);
    assert_eq!(created.shared_with, format!("group {group}"));
    assert_eq!(created.machine_config, shown(&world.machine()));
    let mode = std::fs::metadata(&world.data).unwrap().mode() & 0o7777;
    assert_eq!(mode, 0o2770, "mode {mode:o}");
    assert!(world.machine().is_file());
    assert!(world.settings.view().data_dir_exists);

    // Again: the access is reapplied, the Machine Config kept.
    std::fs::write(world.machine(), "schema_version = 1\n").unwrap();
    let again = world.settings.init_data_dir().unwrap();
    assert_eq!(again.machine_config, None);
    assert_eq!(
        std::fs::read_to_string(world.machine()).unwrap(),
        "schema_version = 1\n"
    );
}

#[cfg(unix)]
#[test]
fn without_the_rights_the_error_names_the_administrator_command() {
    let world = World::new(vec![(
        "SFTPUPLOADER_STATE__ACCESS_GROUP".into(),
        "no-such-group-sftpuploader".into(),
    )]);

    let e = world.settings.init_data_dir().unwrap_err();

    assert!(
        e.message.contains("sftpuploader --init-data-dir"),
        "{}",
        e.message
    );
    assert!(!world.data.exists());
}
