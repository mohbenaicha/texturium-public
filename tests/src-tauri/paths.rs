// storage-backends R12: the desktop side reaches only what a safe relative path names under a root.
use std::fs;
use std::path::Path;
use std::process::Command;
use texturium_core::error::ErrorKind;
use texturium_core::paths::{check_relative, check_single_name, resolve};

fn refused(path: &str) {
    let error = check_relative(path, false).expect_err(path);
    assert_eq!(error.kind, ErrorKind::Denied, "{path}");
}

#[test]
fn r12_dot_dot_dot_and_empty_parts_are_refused() {
    for path in ["..", "a/../b", "../x", "./a", "a/./b", "a//b", "a/", "/a", ""] {
        refused(path);
    }
}

#[test]
fn r12_absolute_paths_drive_letters_and_backslashes_are_refused() {
    for path in ["C:\\Windows", "C:/Windows", "C:x", "c:", "a\\b", "\\\\server\\share", "//server/share"] {
        refused(path);
    }
}

#[test]
fn r12_characters_windows_forbids_and_control_characters_are_refused() {
    for path in ["a<b", "a>b", "a:b", "a\"b", "a|b", "a?b", "a*b", "a\u{0}b", "a\u{1f}b", "x/y\tz"] {
        refused(path);
    }
}

#[test]
fn r12_trailing_dots_and_spaces_and_windows_device_names_are_refused() {
    for path in ["a.", "a ", "dir./x", "con", "CON.png", "nul.txt", "x/Aux", "com1", "LPT9.dat", "prn/x", "COM1 .txt"] {
        refused(path);
    }
}

#[test]
fn r12_the_tmp_suffix_is_reserved_for_the_writer_and_refused_in_any_case() {
    for path in ["a.tmp", "x/b.TMP", "model.glb.tmp"] {
        refused(path);
    }
}

#[test]
fn r12_the_names_the_escape_produces_are_accepted() {
    for path in ["projects/p1/files/tex/a%3Ab%3F.png", "projects/p1/files/model.glb", "a b/c d.png", "projects/ünïcode/files/日本.png", "%2ETmp/x", "con%.txt", "console/x", "communist.png"] {
        assert!(check_relative(path, false).is_ok(), "{path}");
    }
}

#[test]
fn r12_an_empty_path_is_the_root_only_when_the_caller_allows_it() {
    assert_eq!(check_relative("", true).unwrap(), Vec::<&str>::new());
    assert!(check_relative("", false).is_err());
}

#[test]
fn r12_a_single_name_is_one_safe_part_and_nothing_else() {
    for name in ["Bricks.zip", "Bricks (2).zip", "a b.zip"] {
        assert!(check_single_name(name).is_ok(), "{name}");
    }
    for name in ["", ".", "..", "a/b", "a\\b", "C:x", "con.zip", "x.tmp", "a:b.zip", "trailing."] {
        assert_eq!(check_single_name(name).expect_err(name).kind, ErrorKind::Denied, "{name}");
    }
}

#[test]
fn r12_resolve_joins_under_the_root_and_does_not_need_the_parts_to_exist() {
    let root = tempfile::tempdir().unwrap();
    let path = resolve(root.path(), "projects/p1/files/a.png", false).unwrap();
    assert_eq!(path, root.path().join("projects").join("p1").join("files").join("a.png"));
    assert_eq!(resolve(root.path(), "", true).unwrap(), root.path());
}

#[test]
fn r9_a_root_that_is_not_there_is_missing_root() {
    let root = tempfile::tempdir().unwrap();
    let gone = root.path().join("not-there");
    assert_eq!(resolve(&gone, "a.png", false).expect_err("missing root").kind, ErrorKind::MissingRoot);
}

fn make_junction(link: &Path, target: &Path) -> bool {
    Command::new("cmd").args(["/C", "mklink", "/J"]).arg(link).arg(target).output().map(|out| out.status.success()).unwrap_or(false)
}

#[cfg(windows)]
#[test]
fn r12_a_path_through_a_junction_or_symlink_is_refused_whatever_it_points_to() {
    let root = tempfile::tempdir().unwrap();
    let outside = tempfile::tempdir().unwrap();
    fs::write(outside.path().join("secret.txt"), "x").unwrap();
    fs::create_dir(root.path().join("projects")).unwrap();
    let link = root.path().join("projects").join("evil");
    assert!(make_junction(&link, outside.path()), "the test needs to make a junction");
    let error = resolve(root.path(), "projects/evil/secret.txt", false).expect_err("junction");
    assert_eq!(error.kind, ErrorKind::Denied);
    assert!(resolve(root.path(), "projects/fine/secret.txt", false).is_ok());
}
