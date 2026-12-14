//! A new Machine Config (`config::edit::create_machine_config`): written
//! when there is none, with every default commented out so later default
//! changes still apply, and never over an existing file.

use sftpuploader_core::config::edit::{
    SettingsEditor, create_machine_config, default_machine_config,
};
use sftpuploader_core::config::{Config, ConfigInputs, load};
use toml::Value;

fn inputs(machine: &std::path::Path) -> ConfigInputs {
    ConfigInputs {
        machine_config: Some(machine.to_path_buf()),
        machine_config_required: false,
        user_overrides: None,
        env: Vec::new(),
        flags: Vec::new(),
    }
}

#[test]
fn creates_a_machine_config_that_loads_as_the_defaults() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("config.toml");

    assert!(create_machine_config(&path).unwrap(), "created");

    let loaded = load(&inputs(&path));
    assert!(!loaded.has_errors(), "{:?}", loaded.problems());
    assert_eq!(loaded.config(), Some(&Config::default()));
}

#[test]
fn every_default_is_listed_commented_out() {
    let text = default_machine_config();
    assert!(text.contains("\nschema_version = 1\n"), "{text}");
    assert!(text.contains("\n[sftp]\n# port = 22\n"), "{text}");
    assert!(text.contains("# max_parallel_uploads = 3"), "{text}");
    assert!(
        text.contains("# [[source]]"),
        "a commented Source example: {text}"
    );
    // Only the schema version and table headers are live.
    for line in text.lines() {
        let live = !line.is_empty() && !line.starts_with('#');
        assert!(
            !live || line.starts_with("schema_version") || line.starts_with('['),
            "live line {line:?}"
        );
    }
}

#[test]
fn an_existing_machine_config_is_left_alone() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("config.toml");
    std::fs::write(&path, "schema_version = 1\n[sftp]\nport = 2200\n").unwrap();

    assert!(!create_machine_config(&path).unwrap(), "not created");
    assert_eq!(
        std::fs::read_to_string(&path).unwrap(),
        "schema_version = 1\n[sftp]\nport = 2200\n"
    );
}

#[test]
fn a_missing_folder_is_an_error_and_creates_nothing() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("no-data-dir").join("config.toml");

    assert!(create_machine_config(&path).is_err());
    assert!(!path.parent().unwrap().exists());
}

#[test]
fn the_settings_editor_saves_into_the_new_file_under_its_table() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("config.toml");
    create_machine_config(&path).unwrap();

    let mut editor = SettingsEditor::open(&inputs(&path)).unwrap();
    editor
        .set("sftp.host", Value::String("sftp.example.invalid".into()))
        .unwrap();
    editor.save().unwrap();

    let text = std::fs::read_to_string(&path).unwrap();
    assert!(text.contains("# port = 22"), "comments kept: {text}");
    let loaded = load(&inputs(&path));
    assert_eq!(
        loaded.config().unwrap().sftp.host.as_deref(),
        Some("sftp.example.invalid")
    );
}
