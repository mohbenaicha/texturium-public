// storage-backends R5, R11, R14: choosing, refusing, locking and opening the library folder.
use std::fs;
use std::path::{Path, PathBuf};
use texturium_core::error::ErrorKind;
use texturium_core::library::{choose_library_folder, default_library_folder, load_config, open_library, save_config, AppConfig, Forbidden, Refusal};

fn forbidden(app_data: &Path) -> Forbidden {
    Forbidden::new(vec![PathBuf::from("C:\\Windows")], vec![PathBuf::from("C:\\Program Files"), PathBuf::from("C:\\Program Files (x86)")], app_data.to_path_buf())
}

fn refusal_of(path: &str, app_data: &Path) -> Refusal {
    choose_library_folder(Path::new(path), &forbidden(app_data)).expect_err(path)
}

#[test]
fn r11_a_drive_root_is_refused() {
    let app_data = tempfile::tempdir().unwrap();
    for path in ["C:\\", "D:\\", "c:/", "C:"] {
        assert_eq!(refusal_of(path, app_data.path()), Refusal::DriveRoot, "{path}");
    }
}

#[test]
fn r11_the_windows_folder_and_anything_in_it_is_refused_in_any_capitals() {
    let app_data = tempfile::tempdir().unwrap();
    for path in ["C:\\Windows", "c:\\windows", "C:\\WINDOWS\\System32", "C:/Windows/Temp/x"] {
        assert_eq!(refusal_of(path, app_data.path()), Refusal::WindowsFolder, "{path}");
    }
}

#[test]
fn r11_program_files_and_anything_in_it_is_refused() {
    let app_data = tempfile::tempdir().unwrap();
    for path in ["C:\\Program Files", "C:\\Program Files\\Texturium", "c:\\program files (x86)\\x\\y"] {
        assert_eq!(refusal_of(path, app_data.path()), Refusal::ProgramFiles, "{path}");
    }
}

#[test]
fn r11_the_apps_data_folder_and_anything_in_it_is_refused() {
    let app_data = tempfile::tempdir().unwrap();
    let inside = app_data.path().join("library");
    assert_eq!(choose_library_folder(app_data.path(), &forbidden(app_data.path())).expect_err("data folder"), Refusal::AppDataFolder);
    assert_eq!(choose_library_folder(&inside, &forbidden(app_data.path())).expect_err("inside data folder"), Refusal::AppDataFolder);
    assert!(!inside.exists(), "a refused folder is not created");
}

#[test]
fn r11_a_name_that_only_starts_like_a_forbidden_folder_is_fine() {
    let app_data = tempfile::tempdir().unwrap();
    let parent = tempfile::tempdir().unwrap();
    let similar = parent.path().join("Windows Backup");
    assert!(choose_library_folder(&similar, &forbidden(app_data.path())).is_ok());
}

#[test]
fn r11_a_missing_folder_is_created_and_used_as_it_is() {
    let parent = tempfile::tempdir().unwrap();
    let app_data = tempfile::tempdir().unwrap();
    let wanted = parent.path().join("Texturium");
    assert_eq!(choose_library_folder(&wanted, &forbidden(app_data.path())).unwrap(), wanted);
    assert!(wanted.is_dir());
}

#[test]
fn r11_an_empty_folder_and_a_folder_that_already_holds_a_library_are_used_as_they_are() {
    let app_data = tempfile::tempdir().unwrap();
    let empty = tempfile::tempdir().unwrap();
    assert_eq!(choose_library_folder(empty.path(), &forbidden(app_data.path())).unwrap(), empty.path());
    let library = tempfile::tempdir().unwrap();
    fs::write(library.path().join("library.db"), b"").unwrap();
    fs::write(library.path().join("other.txt"), b"x").unwrap();
    assert_eq!(choose_library_folder(library.path(), &forbidden(app_data.path())).unwrap(), library.path());
}

#[test]
fn r11_a_folder_with_other_things_in_it_gets_a_texturium_subfolder_instead() {
    let app_data = tempfile::tempdir().unwrap();
    let busy = tempfile::tempdir().unwrap();
    fs::write(busy.path().join("holiday.jpg"), b"x").unwrap();
    let chosen = choose_library_folder(busy.path(), &forbidden(app_data.path())).unwrap();
    assert_eq!(chosen, busy.path().join("Texturium"));
    assert!(chosen.is_dir());
    assert!(!busy.path().join("library.db").exists());
    fs::write(chosen.join("library.db"), b"").unwrap();
    assert_eq!(choose_library_folder(busy.path(), &forbidden(app_data.path())).unwrap(), chosen, "choosing the same parent again finds the library made before");
}

#[test]
fn r11_the_default_folder_is_per_app_under_the_users_home_and_not_under_documents() {
    let home = Path::new("C:\\Users\\Someone");
    assert_eq!(default_library_folder(home, "projection"), home.join("Texturium"));
    assert_eq!(default_library_folder(home, "material"), home.join("Texturium Materials"));
}

#[test]
fn r14_a_library_is_held_by_one_opener_at_a_time_and_free_again_when_it_is_dropped() {
    let folder = tempfile::tempdir().unwrap();
    let first = open_library(folder.path(), "projection").unwrap();
    let error = open_library(folder.path(), "projection").err().expect("held");
    assert_eq!(error.kind, ErrorKind::Locked);
    assert_eq!(error.kind.wire_name(), "busy");
    drop(first);
    assert!(open_library(folder.path(), "projection").is_ok());
}

#[test]
fn r14_the_other_app_cannot_take_a_held_library_either() {
    let folder = tempfile::tempdir().unwrap();
    let _first = open_library(folder.path(), "projection").unwrap();
    assert_eq!(open_library(folder.path(), "material").err().expect("held").kind, ErrorKind::Locked);
}

#[test]
fn r5_a_library_made_by_the_other_app_is_refused_and_does_not_stay_locked() {
    let folder = tempfile::tempdir().unwrap();
    drop(open_library(folder.path(), "projection").unwrap());
    let error = open_library(folder.path(), "material").err().expect("other app");
    assert_eq!(error.kind, ErrorKind::WrongApp);
    assert!(open_library(folder.path(), "projection").is_ok(), "the refusal released the lock");
}

#[test]
fn r5_an_opened_library_has_the_database_and_the_files_in_the_one_folder() {
    let folder = tempfile::tempdir().unwrap();
    let library = open_library(folder.path(), "projection").unwrap();
    assert!(folder.path().join("library.db").exists());
    assert!(folder.path().join("library.lock").exists());
    let id = library.files.write_begin("projects/p1/files/a.bin").unwrap();
    library.files.write_chunk(id, b"x").unwrap();
    library.files.write_commit(id).unwrap();
    assert!(folder.path().join("projects").join("p1").join("files").join("a.bin").exists());
    assert_eq!(library.db.get("projects", "none").unwrap(), None);
}

#[test]
fn r9_a_library_folder_that_is_gone_is_missing_root_not_silently_created() {
    let parent = tempfile::tempdir().unwrap();
    let error = open_library(&parent.path().join("gone"), "projection").err().expect("missing");
    assert_eq!(error.kind, ErrorKind::MissingRoot);
    assert!(!parent.path().join("gone").exists());
}

#[test]
fn r5_the_remembered_library_path_lives_in_the_app_data_folder_as_config_json() {
    let app_data = tempfile::tempdir().unwrap();
    assert_eq!(load_config(app_data.path()).unwrap(), None);
    let config = AppConfig { version: 1, library_path: "D:\\Mine\\Library".to_string() };
    save_config(app_data.path(), &config).unwrap();
    assert!(app_data.path().join("config.json").exists());
    assert_eq!(load_config(app_data.path()).unwrap(), Some(config));
}

#[test]
fn r5_an_unreadable_config_is_an_error_not_a_silent_reset() {
    let app_data = tempfile::tempdir().unwrap();
    fs::write(app_data.path().join("config.json"), b"not json").unwrap();
    assert!(load_config(app_data.path()).is_err());
}
