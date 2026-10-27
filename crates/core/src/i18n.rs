use std::{cell::Cell, fmt};
thread_local! { static ENGLISH: Cell<bool> = const { Cell::new(false) }; }
pub fn english() -> bool {
    ENGLISH.with(Cell::get)
}
pub fn choose(ja: &'static str, en: &'static str) -> &'static str {
    if english() {
        en
    } else {
        ja
    }
}
pub fn with_locale<T>(en: bool, work: impl FnOnce() -> T) -> T {
    struct Restore(bool);
    impl Drop for Restore {
        fn drop(&mut self) {
            ENGLISH.with(|v| v.set(self.0));
        }
    }
    let previous = ENGLISH.with(|v| v.replace(en));
    let _restore = Restore(previous);
    work()
}
pub fn text(key: &str) -> &'static str {
    let (ja, en) = crate::message_catalog::templates(key);
    if english() {
        en
    } else {
        ja
    }
}
#[derive(Debug)]
pub struct Message {
    pub code: &'static str,
    pub message: String,
}
impl Message {
    pub fn new(code: &'static str, message: String) -> Self {
        Self { code, message }
    }
}
impl fmt::Display for Message {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        self.message.fmt(f)
    }
}
impl std::error::Error for Message {}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn locale_is_scoped_and_does_not_classify_user_text() {
        assert!(!english());
        with_locale(true, || {
            assert_eq!(text("r002"), "Operation cancelled");
            let message = crate::ui_message!("r049", "日本語 {path}.pdf");
            assert_eq!(message.code, "r049");
            assert_eq!(message.message, "Unable to read: 日本語 {path}.pdf");
            assert!(!std::thread::spawn(english).join().unwrap());
        });
        assert!(!english());
    }
    #[test]
    fn locale_restores_after_panic() {
        let _ = std::panic::catch_unwind(|| with_locale(true, || panic!("test")));
        assert!(!english());
    }
}
