// storage-backends R5, R7, R17: the record store is all-or-none against real SQLite, and its wire format is strict.
use std::path::Path;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};
use texturium_core::db::{Db, Entry, Op, Query};
use texturium_core::error::ErrorKind;
use texturium_core::wire::{encode_entries, parse_commit_body};

fn open(dir: &Path) -> Db {
    Db::open(&dir.join("library.db"), "projection").unwrap()
}

fn put(collection: &str, key: &str, parent: Option<&str>, sort: Option<&str>, value: &[u8]) -> Op {
    Op::Put { collection: collection.into(), key: key.into(), parent: parent.map(String::from), sort: sort.map(String::from), value: value.to_vec() }
}

fn keys(entries: Vec<Entry>) -> Vec<String> {
    entries.into_iter().map(|entry| entry.key).collect()
}

#[test]
fn r5_a_record_is_stored_by_collection_and_key_and_read_back_as_the_same_bytes() {
    let dir = tempfile::tempdir().unwrap();
    let db = open(dir.path());
    assert_eq!(db.get("projects", "p1").unwrap(), None);
    db.commit(&[put("projects", "p1", None, Some("2026-01-01"), b"{\"id\":\"p1\"}"), put("thumbnails", "p1", None, None, &[0xff, 0, 1])]).unwrap();
    assert_eq!(db.get("projects", "p1").unwrap().unwrap(), b"{\"id\":\"p1\"}");
    assert_eq!(db.get("thumbnails", "p1").unwrap().unwrap(), vec![0xff, 0, 1]);
    assert_eq!(db.get("sets", "p1").unwrap(), None, "collections are separate key spaces");
}

#[test]
fn r5_sort_descending_lists_newest_first_ties_by_key_largest_first_and_leaves_out_records_without_a_sort() {
    let dir = tempfile::tempdir().unwrap();
    let db = open(dir.path());
    db.commit(&[
        put("projects", "a", None, Some("2026-01-01"), b"a"),
        put("projects", "b", None, Some("2026-03-01"), b"b"),
        put("projects", "c", None, Some("2026-03-01"), b"c"),
        put("projects", "d", None, Some("2026-02-01"), b"d"),
        put("projects", "nosort", None, None, b"x"),
        put("other", "z", None, Some("2099"), b"z"),
    ])
    .unwrap();
    assert_eq!(keys(db.list("projects", &Query::SortDescending).unwrap()), ["c", "b", "d", "a"]);
    let first = db.list("projects", &Query::SortDescending).unwrap().remove(0);
    assert_eq!((first.sort.as_deref(), first.value), (Some("2026-03-01"), b"c".to_vec()));
}

#[test]
fn r5_a_parent_lists_its_records_by_key_and_reports_each_records_parent_and_sort() {
    let dir = tempfile::tempdir().unwrap();
    let db = open(dir.path());
    db.commit(&[
        put("sets", "s2", Some("p1"), None, b"2"),
        put("sets", "s1", Some("p1"), Some("x"), b"1"),
        put("sets", "s3", Some("p2"), None, b"3"),
        put("brushTiles", "s9/0/0/0", Some("p1"), None, b"t"),
    ])
    .unwrap();
    let listed = db.list("sets", &Query::Parent("p1".into())).unwrap();
    assert_eq!(listed.iter().map(|entry| (entry.key.as_str(), entry.parent.as_deref(), entry.sort.as_deref())).collect::<Vec<_>>(), [("s1", Some("p1"), Some("x")), ("s2", Some("p1"), None)]);
    assert!(db.list("sets", &Query::Parent("nobody".into())).unwrap().is_empty());
}

#[test]
fn r5_a_put_replaces_the_whole_record_so_an_old_parent_and_sort_do_not_linger() {
    let dir = tempfile::tempdir().unwrap();
    let db = open(dir.path());
    db.commit(&[put("sets", "s1", Some("p1"), Some("2026"), b"old")]).unwrap();
    db.commit(&[put("sets", "s1", Some("p2"), None, b"new")]).unwrap();
    assert!(db.list("sets", &Query::Parent("p1".into())).unwrap().is_empty());
    assert_eq!(keys(db.list("sets", &Query::Parent("p2".into())).unwrap()), ["s1"]);
    assert!(db.list("sets", &Query::SortDescending).unwrap().is_empty());
    assert_eq!(db.get("sets", "s1").unwrap().unwrap(), b"new");
}

#[test]
fn r5_remove_and_remove_by_parent_touch_only_their_collection_and_parent_and_ops_apply_in_order() {
    let dir = tempfile::tempdir().unwrap();
    let db = open(dir.path());
    db.commit(&[
        put("brushTiles", "s1/0/0/0", Some("s1"), None, b"1"),
        put("brushTiles", "s1/0/0/1", Some("s1"), None, b"2"),
        put("brushTiles", "s2/0/0/0", Some("s2"), None, b"3"),
        put("sets", "s1", Some("s1"), None, b"same parent name, other collection"),
    ])
    .unwrap();
    db.commit(&[Op::RemoveByParent { collection: "brushTiles".into(), parent: "s1".into() }, put("brushTiles", "s1/5/5/5", Some("s1"), None, b"after")]).unwrap();
    assert_eq!(keys(db.list("brushTiles", &Query::Parent("s1".into())).unwrap()), ["s1/5/5/5"], "the put after the removal stays");
    assert_eq!(keys(db.list("brushTiles", &Query::Parent("s2".into())).unwrap()), ["s2/0/0/0"]);
    assert!(db.get("sets", "s1").unwrap().is_some());
    db.commit(&[Op::Remove { collection: "sets".into(), key: "s1".into() }, Op::Remove { collection: "sets".into(), key: "never-there".into() }]).unwrap();
    assert_eq!(db.get("sets", "s1").unwrap(), None);
}

#[test]
fn r17_a_batch_with_a_failing_operation_changes_nothing() {
    let dir = tempfile::tempdir().unwrap();
    let db = open(dir.path());
    db.commit(&[put("projects", "keep", None, Some("1"), b"keep")]).unwrap();
    let error = db
        .commit(&[
            put("projects", "new", None, Some("2"), b"new"),
            Op::Remove { collection: "projects".into(), key: "keep".into() },
            put("projects", "", None, None, b"a record needs a key"),
        ])
        .expect_err("empty key");
    assert_eq!(error.kind, ErrorKind::Io);
    assert_eq!(db.get("projects", "new").unwrap(), None);
    assert_eq!(db.get("projects", "keep").unwrap().unwrap(), b"keep");
    assert_eq!(keys(db.list("projects", &Query::SortDescending).unwrap()), ["keep"]);
}

#[test]
fn r17_an_empty_collection_or_parent_is_refused_the_same_way() {
    let dir = tempfile::tempdir().unwrap();
    let db = open(dir.path());
    assert!(db.commit(&[put("", "k", None, None, b"x")]).is_err());
    assert!(db.commit(&[Op::RemoveByParent { collection: "c".into(), parent: String::new() }]).is_err());
    assert!(db.commit(&[Op::Remove { collection: "c".into(), key: String::new() }]).is_err());
    assert!(db.commit(&[]).is_ok(), "an empty batch is nothing to do");
}

#[test]
fn r17_a_connection_dropped_before_commit_changes_nothing() {
    let dir = tempfile::tempdir().unwrap();
    let db = open(dir.path());
    db.commit(&[put("projects", "before", None, Some("1"), b"b")]).unwrap();
    {
        let raw = rusqlite::Connection::open(dir.path().join("library.db")).unwrap();
        raw.execute_batch("BEGIN IMMEDIATE; INSERT INTO records(collection, key, parent, sort, value) VALUES ('projects', 'half', NULL, '2', x'00');").unwrap();
        // dropped here without COMMIT: the connection goes away in the middle of the transaction
    }
    assert_eq!(db.get("projects", "half").unwrap(), None);
    drop(db);
    let reopened = open(dir.path());
    assert_eq!(keys(reopened.list("projects", &Query::SortDescending).unwrap()), ["before"]);
}

#[test]
fn r7_a_reader_on_another_connection_sees_every_change_of_a_commit_or_none() {
    let dir = tempfile::tempdir().unwrap();
    let writer = open(dir.path());
    let reader = Db::open(&dir.path().join("library.db"), "projection").unwrap();
    const BATCH: usize = 150;
    let stop = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
    let watching = {
        let stop = stop.clone();
        std::thread::spawn(move || {
            let mut seen = Vec::new();
            while !stop.load(std::sync::atomic::Ordering::SeqCst) {
                seen.push(reader.list("rows", &Query::Parent("batch".into())).unwrap().len());
            }
            seen
        })
    };
    for round in 0..40 {
        let ops: Vec<Op> = (0..BATCH).map(|i| put("rows", &format!("r{round}-{i}"), Some("batch"), None, &[round as u8; 512])).collect();
        writer.commit(&ops).unwrap();
    }
    stop.store(true, std::sync::atomic::Ordering::SeqCst);
    let seen = watching.join().unwrap();
    assert!(!seen.is_empty());
    assert!(seen.iter().all(|count| count % BATCH == 0), "a reader saw part of a commit: {:?}", seen.iter().find(|count| *count % BATCH != 0));
    assert_eq!(reader_count(dir.path()), BATCH * 40);
}

fn reader_count(dir: &Path) -> usize {
    open(dir).list("rows", &Query::Parent("batch".into())).unwrap().len()
}

#[test]
fn r17_crash_child() {
    // Not a test on its own: the next test starts this one in a separate process and kills it in the middle of its commits.
    let Ok(dir) = std::env::var("TEXTURIUM_CRASH_DIR") else { return };
    let db = Db::open(&Path::new(&dir).join("library.db"), "projection").unwrap();
    std::fs::write(Path::new(&dir).join("child-ready"), b"1").unwrap();
    for round in 0u64.. {
        let ops: Vec<Op> = (0..120).map(|i| put("rows", &format!("t{round}-{i}"), Some(&format!("t{round}")), None, &vec![(round % 251) as u8; 16 * 1024])).collect();
        db.commit(&ops).unwrap();
    }
}

#[test]
fn r17_reopening_after_a_killed_process_reads_whole_transactions_or_none() {
    let dir = tempfile::tempdir().unwrap();
    let mut child = Command::new(std::env::current_exe().unwrap())
        .args(["--exact", "r17_crash_child", "--nocapture", "--test-threads=1"])
        .env("TEXTURIUM_CRASH_DIR", dir.path())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .unwrap();
    let started = Instant::now();
    while !dir.path().join("child-ready").exists() {
        assert!(started.elapsed() < Duration::from_secs(20), "the child did not start");
        std::thread::sleep(Duration::from_millis(20));
    }
    std::thread::sleep(Duration::from_millis(600));
    child.kill().unwrap();
    child.wait().unwrap();

    let db = open(dir.path());
    let mut per_parent = std::collections::BTreeMap::<String, usize>::new();
    for round in 0..2000u64 {
        let parent = format!("t{round}");
        let count = db.list("rows", &Query::Parent(&parent)).unwrap().len();
        per_parent.insert(parent, count);
        if count == 0 {
            break; // transactions run one after another, so the first empty one is where the process was killed
        }
    }
    assert!(per_parent.values().any(|count| *count == 120), "at least one whole transaction was committed before the kill: {per_parent:?}");
    assert!(per_parent.values().all(|count| *count == 0 || *count == 120), "a transaction was half there after the kill: {per_parent:?}");
}

#[test]
fn r5_a_library_of_the_other_app_is_refused_and_the_same_app_reopens() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("library.db");
    drop(Db::open(&path, "projection").unwrap());
    assert!(Db::open(&path, "projection").is_ok());
    assert_eq!(Db::open(&path, "material").err().expect("other app").kind, ErrorKind::WrongApp);
}

#[test]
fn r9_a_library_written_by_a_newer_version_is_refused_not_opened() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("library.db");
    drop(Db::open(&path, "projection").unwrap());
    rusqlite::Connection::open(&path).unwrap().execute("UPDATE meta SET value = '99' WHERE name = 'schemaVersion'", []).unwrap();
    let error = Db::open(&path, "projection").err().expect("newer");
    assert_eq!(error.kind, ErrorKind::Io);
    assert!(error.message.to_lowercase().contains("newer"), "{}", error.message);
}

fn header_and_payloads(header: &str, payloads: &[u8]) -> Vec<u8> {
    let mut body = (header.len() as u32).to_le_bytes().to_vec();
    body.extend_from_slice(header.as_bytes());
    body.extend_from_slice(payloads);
    body
}

#[test]
fn r8_a_commit_body_is_a_length_a_json_header_and_the_payloads_one_after_another() {
    let header = r#"[{"op":"put","collection":"projects","key":"p1","sort":"2026","length":3},{"op":"remove","collection":"sets","key":"s1"},{"op":"removeByParent","collection":"brushTiles","parent":"s2"},{"op":"put","collection":"thumbnails","key":"p1","length":2}]"#;
    let ops = parse_commit_body(&header_and_payloads(header, b"abcXY")).unwrap();
    assert_eq!(
        ops,
        [
            put("projects", "p1", None, Some("2026"), b"abc"),
            Op::Remove { collection: "sets".into(), key: "s1".into() },
            Op::RemoveByParent { collection: "brushTiles".into(), parent: "s2".into() },
            put("thumbnails", "p1", None, None, b"XY"),
        ]
    );
}

#[test]
fn r8_a_commit_body_that_does_not_add_up_is_refused_and_applies_nothing() {
    let put_header = r#"[{"op":"put","collection":"c","key":"k","length":4}]"#;
    let cases: Vec<(&str, Vec<u8>)> = vec![
        ("too short for its length prefix", vec![1, 0]),
        ("header longer than the body", {
            let mut body = 1000u32.to_le_bytes().to_vec();
            body.extend_from_slice(b"[]");
            body
        }),
        ("payload shorter than declared", header_and_payloads(put_header, b"abc")),
        ("bytes left over after the payloads", header_and_payloads(put_header, b"abcde")),
        ("header that is not json", header_and_payloads("not json", b"")),
        ("an operation nobody knows", header_and_payloads(r#"[{"op":"explode","collection":"c","key":"k"}]"#, b"")),
        ("a put with no length", header_and_payloads(r#"[{"op":"put","collection":"c","key":"k"}]"#, b"")),
        ("a header that is not a list", header_and_payloads(r#"{"op":"put"}"#, b"")),
    ];
    for (name, body) in cases {
        let error = parse_commit_body(&body).expect_err(name);
        assert_eq!(error.kind, ErrorKind::Io, "{name}");
    }
}

#[test]
fn r8_listed_entries_go_back_as_a_length_a_header_and_the_values_in_order() {
    let entries = vec![
        Entry { key: "a".into(), parent: Some("p".into()), sort: Some("2".into()), value: vec![1, 2, 3] },
        Entry { key: "b".into(), parent: None, sort: None, value: vec![] },
    ];
    let body = encode_entries(&entries);
    let header_length = u32::from_le_bytes(body[0..4].try_into().unwrap()) as usize;
    let header: serde_json::Value = serde_json::from_slice(&body[4..4 + header_length]).unwrap();
    assert_eq!(header, serde_json::json!([{ "key": "a", "parent": "p", "sort": "2", "length": 3 }, { "key": "b", "length": 0 }]));
    assert_eq!(&body[4 + header_length..], &[1, 2, 3]);
}
