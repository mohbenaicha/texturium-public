// storage-backends R8, R12: atomic chunked file writes, reads, removal and listing under the library folder.
use std::fs;
use std::path::Path;
use texturium_core::error::ErrorKind;
use texturium_core::files::{EntryKind, FileStore, MAX_CHUNK_BYTES};

fn store() -> (tempfile::TempDir, FileStore) {
    let root = tempfile::tempdir().unwrap();
    let files = FileStore::new(root.path());
    (root, files)
}

fn write_whole(files: &FileStore, path: &str, bytes: &[u8]) {
    let id = files.write_begin(path).unwrap();
    files.write_chunk(id, bytes).unwrap();
    files.write_commit(id).unwrap();
}

fn read_all(files: &FileStore, path: &str) -> Option<Vec<u8>> {
    let mut all = Vec::new();
    let mut offset = 0u64;
    loop {
        match files.read_chunk(path, offset, 4).unwrap() {
            None => return None,
            Some(chunk) if chunk.is_empty() => return Some(all),
            Some(chunk) => {
                offset += chunk.len() as u64;
                all.extend(chunk);
            }
        }
    }
}

fn names_in(dir: &Path) -> Vec<String> {
    let mut names: Vec<String> = fs::read_dir(dir).unwrap().map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned()).collect();
    names.sort();
    names
}

#[test]
fn r8_a_written_file_reads_back_whole_in_pieces_and_a_missing_file_is_none() {
    let (_root, files) = store();
    write_whole(&files, "projects/p1/files/a.bin", b"hello world");
    assert_eq!(read_all(&files, "projects/p1/files/a.bin").unwrap(), b"hello world");
    assert_eq!(files.read_chunk("projects/p1/files/none.bin", 0, 8).unwrap(), None);
    assert_eq!(files.read_chunk("projects/p1/files/a.bin", 100, 8).unwrap().unwrap(), Vec::<u8>::new()); // past the end: empty, not an error
}

#[test]
fn r8_several_chunks_make_one_file_and_an_empty_file_is_allowed() {
    let (_root, files) = store();
    let id = files.write_begin("a.bin").unwrap();
    for part in [&b"ab"[..], &b"cde"[..], &b""[..], &b"f"[..]] {
        files.write_chunk(id, part).unwrap();
    }
    files.write_commit(id).unwrap();
    assert_eq!(read_all(&files, "a.bin").unwrap(), b"abcdef");
    let empty = files.write_begin("empty.bin").unwrap();
    files.write_commit(empty).unwrap();
    assert_eq!(read_all(&files, "empty.bin").unwrap(), b"");
}

#[test]
fn r8_a_chunk_over_the_limit_is_refused_and_the_write_can_still_be_aborted() {
    let (root, files) = store();
    let id = files.write_begin("big.bin").unwrap();
    let error = files.write_chunk(id, &vec![0u8; MAX_CHUNK_BYTES + 1]).expect_err("too big");
    assert_eq!(error.kind, ErrorKind::Denied);
    files.write_abort(id).unwrap();
    assert_eq!(names_in(root.path()), Vec::<String>::new());
}

#[test]
fn r8_nothing_shows_at_the_target_until_commit_and_the_old_contents_stay_until_then() {
    let (root, files) = store();
    write_whole(&files, "a.bin", b"old");
    let id = files.write_begin("a.bin").unwrap();
    files.write_chunk(id, b"new contents").unwrap();
    assert_eq!(fs::read(root.path().join("a.bin")).unwrap(), b"old");
    assert!(names_in(root.path()).iter().any(|name| name.ends_with(".tmp")), "the temporary file is in the same folder");
    assert_eq!(files.list("").unwrap().iter().map(|entry| entry.name.clone()).collect::<Vec<_>>(), ["a.bin"]);
    files.write_commit(id).unwrap();
    assert_eq!(fs::read(root.path().join("a.bin")).unwrap(), b"new contents");
    assert_eq!(names_in(root.path()), ["a.bin"]);
}

#[test]
fn r8_a_new_file_does_not_exist_before_commit() {
    let (root, files) = store();
    let id = files.write_begin("projects/p1/files/new.bin").unwrap();
    files.write_chunk(id, b"x").unwrap();
    assert!(!root.path().join("projects/p1/files/new.bin").exists());
    files.write_commit(id).unwrap();
    assert!(root.path().join("projects/p1/files/new.bin").exists());
}

#[test]
fn r8_abort_removes_the_temporary_file_and_keeps_the_old_one() {
    let (root, files) = store();
    write_whole(&files, "dir/a.bin", b"old");
    let id = files.write_begin("dir/a.bin").unwrap();
    files.write_chunk(id, b"half").unwrap();
    files.write_abort(id).unwrap();
    assert_eq!(names_in(&root.path().join("dir")), ["a.bin"]);
    assert_eq!(read_all(&files, "dir/a.bin").unwrap(), b"old");
}

#[test]
fn r8_a_write_id_is_good_once_a_finished_or_unknown_one_is_refused() {
    let (_root, files) = store();
    let id = files.write_begin("a.bin").unwrap();
    files.write_commit(id).unwrap();
    assert!(files.write_chunk(id, b"x").is_err());
    assert!(files.write_commit(id).is_err());
    assert!(files.write_chunk(9999, b"x").is_err());
    assert!(files.write_abort(9999).is_ok()); // aborting what is not there is harmless
}

#[test]
fn r8_two_writes_to_different_files_run_side_by_side() {
    let (_root, files) = store();
    let first = files.write_begin("a.bin").unwrap();
    let second = files.write_begin("b.bin").unwrap();
    files.write_chunk(first, b"A").unwrap();
    files.write_chunk(second, b"B").unwrap();
    files.write_commit(second).unwrap();
    files.write_commit(first).unwrap();
    assert_eq!(read_all(&files, "a.bin").unwrap(), b"A");
    assert_eq!(read_all(&files, "b.bin").unwrap(), b"B");
}

#[cfg(windows)]
fn hold_open_without_sharing(path: &Path) -> fs::File {
    use std::os::windows::fs::OpenOptionsExt;
    fs::OpenOptions::new().read(true).share_mode(0).open(path).unwrap()
}

#[cfg(windows)]
#[test]
fn r8_a_rename_blocked_by_a_sharing_violation_is_retried_and_then_fails_with_the_old_file_intact() {
    let (root, files) = store();
    write_whole(&files, "a.bin", b"old");
    let held = hold_open_without_sharing(&root.path().join("a.bin"));
    let id = files.write_begin("a.bin").unwrap();
    files.write_chunk(id, b"new").unwrap();
    let error = files.write_commit(id).expect_err("blocked");
    assert!(matches!(error.kind, ErrorKind::Busy | ErrorKind::Denied), "{:?}", error.kind);
    drop(held);
    assert_eq!(fs::read(root.path().join("a.bin")).unwrap(), b"old");
    assert_eq!(names_in(root.path()), ["a.bin"], "the temporary file is removed after the failure");
}

#[cfg(windows)]
#[test]
fn r8_a_rename_that_is_blocked_only_briefly_succeeds_on_the_retry() {
    let (root, files) = store();
    write_whole(&files, "a.bin", b"old");
    let held = hold_open_without_sharing(&root.path().join("a.bin"));
    let id = files.write_begin("a.bin").unwrap();
    files.write_chunk(id, b"new").unwrap();
    let releaser = std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(80));
        drop(held);
    });
    files.write_commit(id).expect("retried after the other program let go");
    releaser.join().unwrap();
    assert_eq!(fs::read(root.path().join("a.bin")).unwrap(), b"new");
}

#[test]
fn r8_remove_succeeds_when_absent_removes_a_file_and_needs_recursive_for_a_folder() {
    let (root, files) = store();
    files.remove("nothing/here.bin", false).unwrap();
    write_whole(&files, "dir/sub/a.bin", b"x");
    files.remove("dir/sub/a.bin", false).unwrap();
    assert!(!root.path().join("dir/sub/a.bin").exists());
    write_whole(&files, "dir/sub/a.bin", b"x");
    assert!(files.remove("dir", false).is_err(), "a folder with something in it needs recursive");
    files.remove("dir", true).unwrap();
    assert!(!root.path().join("dir").exists());
}

#[test]
fn r12_remove_never_removes_the_root_and_every_call_checks_the_path() {
    let (root, files) = store();
    write_whole(&files, "a.bin", b"x");
    assert_eq!(files.remove("", true).expect_err("root").kind, ErrorKind::Denied);
    assert!(root.path().join("a.bin").exists());
    for path in ["../x", "a/../../x", "C:/Windows", "con", "x.tmp"] {
        assert_eq!(files.remove(path, true).expect_err(path).kind, ErrorKind::Denied, "remove {path}");
        assert_eq!(files.read_chunk(path, 0, 1).expect_err(path).kind, ErrorKind::Denied, "read {path}");
        assert_eq!(files.write_begin(path).expect_err(path).kind, ErrorKind::Denied, "write {path}");
        assert_eq!(files.list(path).expect_err(path).kind, ErrorKind::Denied, "list {path}");
    }
}

#[test]
fn r8_list_gives_names_kinds_and_sizes_and_is_empty_for_a_missing_folder() {
    let (_root, files) = store();
    assert!(files.list("projects/none/files").unwrap().is_empty());
    write_whole(&files, "p/a.bin", b"12345");
    write_whole(&files, "p/sub/b.bin", b"1");
    let mut entries = files.list("p").unwrap();
    entries.sort_by(|a, b| a.name.cmp(&b.name));
    assert_eq!(entries.iter().map(|entry| (entry.name.as_str(), entry.kind, entry.size)).collect::<Vec<_>>(), [("a.bin", EntryKind::File, 5), ("sub", EntryKind::Dir, 0)]);
}

#[test]
fn r8_a_leftover_temporary_file_is_removed_the_first_time_its_folder_is_listed_but_a_live_write_is_not_touched() {
    let (root, files) = store();
    fs::create_dir_all(root.path().join("p")).unwrap();
    fs::write(root.path().join("p/crashed.bin.1a2b3c.tmp"), b"half").unwrap();
    let live = files.write_begin("p/live.bin").unwrap();
    files.write_chunk(live, b"in progress").unwrap();
    assert!(files.list("p").unwrap().is_empty(), "temporary files are never listed");
    let after_first = names_in(&root.path().join("p"));
    assert_eq!(after_first.len(), 1, "{after_first:?}");
    assert!(after_first[0].starts_with("live.bin."), "only the live write's temp is left: {after_first:?}");
    files.write_commit(live).unwrap();
    assert_eq!(names_in(&root.path().join("p")), ["live.bin"]);
}

#[test]
fn r9_a_root_that_is_gone_is_missing_root_for_every_call() {
    let root = tempfile::tempdir().unwrap();
    let path = root.path().join("library");
    let files = FileStore::new(&path);
    assert_eq!(files.list("p").expect_err("list").kind, ErrorKind::MissingRoot);
    assert_eq!(files.write_begin("a.bin").expect_err("write").kind, ErrorKind::MissingRoot);
    assert_eq!(files.read_chunk("a.bin", 0, 1).expect_err("read").kind, ErrorKind::MissingRoot);
}

#[test]
fn r10_free_space_gives_free_and_total_bytes() {
    let (_root, files) = store();
    let (free, total) = files.free_space().unwrap().expect("the disk says");
    assert!(total > 0 && free <= total);
}
