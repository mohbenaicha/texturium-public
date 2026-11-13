// storage-backends R12, R13: the page holds opaque handles to what the user picked, never a path.
use std::fs;
use texturium_core::error::ErrorKind;
use texturium_core::files::MAX_CHUNK_BYTES;
use texturium_core::handles::HandleTable;

#[test]
fn r12_a_handle_is_opaque_random_and_does_not_hold_any_part_of_the_path() {
    let dir = tempfile::tempdir().unwrap();
    let table = HandleTable::new();
    let target = dir.path().join("Bricks.zip");
    let first = table.register_save_file(target.clone());
    let second = table.register_save_file(target.clone());
    assert_ne!(first, second);
    assert!(first.len() >= 32 && first.chars().all(|c| c.is_ascii_hexdigit()), "{first}");
    let path_text = target.to_string_lossy().to_lowercase();
    assert!(!path_text.contains(&first.to_lowercase()));
    assert!(!first.contains("Bricks") && !first.contains(':') && !first.contains('\\'));
}

#[test]
fn r13_a_save_handle_writes_the_picked_file_in_chunks_and_replaces_it_whole_on_commit() {
    let dir = tempfile::tempdir().unwrap();
    let target = dir.path().join("Bricks.zip");
    fs::write(&target, b"old").unwrap();
    let table = HandleTable::new();
    let handle = table.register_save_file(target.clone());
    table.write_chunk(&handle, b"PK").unwrap();
    table.write_chunk(&handle, b"data").unwrap();
    assert_eq!(fs::read(&target).unwrap(), b"old", "nothing changes before commit");
    table.commit(&handle).unwrap();
    assert_eq!(fs::read(&target).unwrap(), b"PKdata");
    assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1, "no temporary file is left");
}

#[test]
fn r12_a_handle_is_good_for_one_export_after_commit_or_abort_it_is_refused() {
    let dir = tempfile::tempdir().unwrap();
    let table = HandleTable::new();
    let committed = table.register_save_file(dir.path().join("a.zip"));
    table.write_chunk(&committed, b"x").unwrap();
    table.commit(&committed).unwrap();
    assert_eq!(table.write_chunk(&committed, b"y").expect_err("used").kind, ErrorKind::Denied);
    assert_eq!(table.commit(&committed).expect_err("used").kind, ErrorKind::Denied);

    let aborted = table.register_save_file(dir.path().join("b.zip"));
    table.write_chunk(&aborted, b"x").unwrap();
    table.abort(&aborted).unwrap();
    assert!(!dir.path().join("b.zip").exists());
    assert!(fs::read_dir(dir.path()).unwrap().all(|entry| !entry.unwrap().file_name().to_string_lossy().ends_with(".tmp")));
    assert_eq!(table.write_chunk(&aborted, b"y").expect_err("used").kind, ErrorKind::Denied);
}

#[test]
fn r12_a_handle_nobody_issued_is_refused_by_every_call() {
    let table = HandleTable::new();
    for handle in ["", "0", "deadbeef", "C:\\Windows\\win.ini", "../x"] {
        assert_eq!(table.write_chunk(handle, b"x").expect_err(handle).kind, ErrorKind::Denied);
        assert_eq!(table.commit(handle).expect_err(handle).kind, ErrorKind::Denied);
        assert_eq!(table.folder_has(handle, "a.zip").expect_err(handle).kind, ErrorKind::Denied);
        assert_eq!(table.create_file(handle, "a.zip").expect_err(handle).kind, ErrorKind::Denied);
    }
    assert!(table.abort("deadbeef").is_ok());
    assert!(table.release("deadbeef").is_ok());
}

#[test]
fn r13_a_folder_handle_says_whether_a_name_is_taken_and_creates_new_files_only() {
    let dir = tempfile::tempdir().unwrap();
    fs::write(dir.path().join("Bricks.zip"), b"mine").unwrap();
    let table = HandleTable::new();
    let folder = table.register_folder(dir.path().to_path_buf());
    assert!(table.folder_has(&folder, "Bricks.zip").unwrap());
    assert!(!table.folder_has(&folder, "Bricks (2).zip").unwrap());
    assert_eq!(table.create_file(&folder, "Bricks.zip").expect_err("exists").kind, ErrorKind::Denied);
    assert_eq!(fs::read(dir.path().join("Bricks.zip")).unwrap(), b"mine");

    let file = table.create_file(&folder, "Bricks (2).zip").unwrap();
    table.write_chunk(&file, b"zip two").unwrap();
    table.commit(&file).unwrap();
    assert_eq!(fs::read(dir.path().join("Bricks (2).zip")).unwrap(), b"zip two");
    assert!(table.folder_has(&folder, "Bricks (2).zip").unwrap(), "the folder handle stays good for the next file");
}

#[test]
fn r12_names_given_with_a_folder_handle_are_one_safe_part_so_nothing_leaves_the_folder() {
    let dir = tempfile::tempdir().unwrap();
    let inner = dir.path().join("picked");
    fs::create_dir(&inner).unwrap();
    let table = HandleTable::new();
    let folder = table.register_folder(inner.clone());
    for name in ["../escape.zip", "sub/a.zip", "a\\b.zip", "C:x.zip", "con.zip", "..", "", "a.tmp"] {
        assert_eq!(table.create_file(&folder, name).expect_err(name).kind, ErrorKind::Denied, "{name}");
        assert_eq!(table.folder_has(&folder, name).expect_err(name).kind, ErrorKind::Denied, "{name}");
    }
    assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
}

#[test]
fn r12_a_save_handle_is_not_a_folder_and_a_folder_handle_is_not_a_file() {
    let dir = tempfile::tempdir().unwrap();
    let table = HandleTable::new();
    let save = table.register_save_file(dir.path().join("a.zip"));
    let folder = table.register_folder(dir.path().to_path_buf());
    assert_eq!(table.folder_has(&save, "a.zip").expect_err("not a folder").kind, ErrorKind::Denied);
    assert_eq!(table.write_chunk(&folder, b"x").expect_err("not a file").kind, ErrorKind::Denied);
    assert_eq!(table.commit(&folder).expect_err("not a file").kind, ErrorKind::Denied);
}

#[test]
fn r12_a_released_folder_handle_is_refused_afterwards() {
    let dir = tempfile::tempdir().unwrap();
    let table = HandleTable::new();
    let folder = table.register_folder(dir.path().to_path_buf());
    table.release(&folder).unwrap();
    assert_eq!(table.folder_has(&folder, "a.zip").expect_err("released").kind, ErrorKind::Denied);
    assert!(table.release(&folder).is_ok());
}

#[test]
fn r8_handle_chunks_are_limited_like_library_files() {
    let dir = tempfile::tempdir().unwrap();
    let table = HandleTable::new();
    let handle = table.register_save_file(dir.path().join("big.zip"));
    assert_eq!(table.write_chunk(&handle, &vec![0u8; MAX_CHUNK_BYTES + 1]).expect_err("too big").kind, ErrorKind::Denied);
    table.abort(&handle).unwrap();
}

#[test]
fn r13_saving_without_any_chunk_makes_an_empty_file() {
    let dir = tempfile::tempdir().unwrap();
    let table = HandleTable::new();
    let handle = table.register_save_file(dir.path().join("empty.zip"));
    table.commit(&handle).unwrap();
    assert_eq!(fs::read(dir.path().join("empty.zip")).unwrap(), b"");
}
