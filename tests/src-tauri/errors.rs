// storage-backends R9: what went wrong on the desktop side, as the five kinds the page understands.
use std::io;
use texturium_core::error::{CoreError, ErrorKind};

fn kind_of_os(code: i32) -> ErrorKind {
    CoreError::from(io::Error::from_raw_os_error(code)).kind
}

#[test]
fn r9_a_full_disk_is_no_space_on_every_form_windows_reports_it() {
    assert_eq!(kind_of_os(112), ErrorKind::NoSpace); // ERROR_DISK_FULL
    assert_eq!(kind_of_os(39), ErrorKind::NoSpace); // ERROR_HANDLE_DISK_FULL
}

#[test]
fn r9_access_denied_and_write_protect_are_denied_and_a_sharing_violation_is_busy() {
    assert_eq!(kind_of_os(5), ErrorKind::Denied); // ERROR_ACCESS_DENIED
    assert_eq!(kind_of_os(19), ErrorKind::Denied); // ERROR_WRITE_PROTECT
    assert_eq!(kind_of_os(32), ErrorKind::Busy); // ERROR_SHARING_VIOLATION
    assert_eq!(kind_of_os(33), ErrorKind::Busy); // ERROR_LOCK_VIOLATION
}

#[test]
fn r9_anything_else_is_io_and_the_wire_names_are_the_five_the_page_knows() {
    assert_eq!(CoreError::from(io::Error::new(io::ErrorKind::Other, "x")).kind, ErrorKind::Io);
    let wire: Vec<&str> = [ErrorKind::NoSpace, ErrorKind::Denied, ErrorKind::MissingRoot, ErrorKind::Busy, ErrorKind::Io].iter().map(|kind| kind.wire_name()).collect();
    assert_eq!(wire, ["no-space", "denied", "missing-root", "busy", "io"]);
    assert_eq!(ErrorKind::Locked.wire_name(), "busy"); // a library held by another copy
    assert_eq!(ErrorKind::WrongApp.wire_name(), "io");
}

#[test]
fn r9_sqlite_full_is_no_space_busy_and_locked_are_busy_read_only_is_denied() {
    let from_code = |code: i32| CoreError::from(rusqlite::Error::SqliteFailure(rusqlite::ffi::Error::new(code), None)).kind;
    assert_eq!(from_code(rusqlite::ffi::SQLITE_FULL), ErrorKind::NoSpace);
    assert_eq!(from_code(rusqlite::ffi::SQLITE_BUSY), ErrorKind::Busy);
    assert_eq!(from_code(rusqlite::ffi::SQLITE_LOCKED), ErrorKind::Busy);
    assert_eq!(from_code(rusqlite::ffi::SQLITE_READONLY), ErrorKind::Denied);
    assert_eq!(from_code(rusqlite::ffi::SQLITE_CANTOPEN), ErrorKind::Denied);
    assert_eq!(from_code(rusqlite::ffi::SQLITE_CORRUPT), ErrorKind::Io);
}
