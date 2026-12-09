//! Resolve the PDF action again at activation while the originating tab is locked.
use crate::{default_apps, field, tabs::Tabs};
use anyhow::{ensure, Context, Result};
use pdf_toolkit_core::{
    document::DocumentMode,
    pdf::{web_url, Engine},
};
use serde_json::Value;

pub fn activate(
    bank: &Tabs,
    engine: &Engine,
    v: &Value,
    launch: impl FnOnce(&str) -> Result<()>,
) -> Result<()> {
    ensure!(
        bank.active_id == field(v, "tabId")?
            && bank.document.active_group == field(v, "groupId")?
            && bank.document.mode == DocumentMode::View,
        "The PDF link is no longer active"
    );
    let page_id = field(v, "pageId")?;
    let page = bank
        .project
        .groups
        .iter()
        .find(|g| g.id == bank.document.active_group)
        .and_then(|g| g.pages.iter().find(|p| p.id == page_id))
        .context("The PDF page is no longer active")?;
    let id = v["linkId"]
        .as_u64()
        .and_then(|i| usize::try_from(i).ok())
        .context("Invalid PDF link")?;
    let source = bank
        .sources
        .get(&page.source)
        .context("Missing PDF source")?;
    let links = engine.reader_links(
        source,
        bank.passwords.get(&page.source).map(String::as_str),
        page,
        |_| None,
    )?;
    let action = links
        .web
        .iter()
        .find(|l| l.link_id == id)
        .context("The web link is no longer available")?;
    launch(&action.url)
}
pub fn open(url: &str) -> Result<()> {
    let target = web_url(url).context("Invalid web link")?;
    default_apps::shell_open(&target)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::path::Path;

    #[test]
    fn only_resolved_current_pdf_actions_reach_the_launcher() {
        let root = Path::new(env!("CARGO_MANIFEST_DIR"));
        let engine = Engine::new(root.join("../vendor/pdfium/bin/pdfium.dll")).unwrap();
        let fixture = root.join("../crates/core/tests/fixtures/reader-interactions.pdf");
        let dir = tempfile::tempdir().unwrap();
        let mut tabs = Tabs::default();
        tabs.open_pdf(&engine, &fixture, None, &dir.path().join("recovery.pdftk"))
            .unwrap();
        let page = &tabs.project.groups[0].pages[0];
        let mut request = json!({"tabId":tabs.active_id,"groupId":tabs.document.active_group,"pageId":page.id,"linkId":1,"url":"https://ignored.invalid/"});
        let recorded = std::cell::RefCell::new(Vec::new());
        let launch = |target: &str| {
            recorded.borrow_mut().push(target.to_owned());
            Ok(())
        };
        activate(&tabs, &engine, &request, launch).unwrap();
        for index in [0, 3, 4, 9000] {
            request["linkId"] = json!(index);
            assert!(activate(&tabs, &engine, &request, launch).is_err());
        }
        request["linkId"] = json!(1);
        for key in ["tabId", "groupId", "pageId"] {
            let mut stale = request.clone();
            stale[key] = json!("stale");
            assert!(activate(&tabs, &engine, &stale, launch).is_err());
        }
        assert_eq!(
            *recorded.borrow(),
            ["http://127.0.0.1:39274/koharu-link-test"]
        );
    }
    #[test]
    fn accepts_only_absolute_web_urls() {
        for v in [
            "file:///path",
            "data:text/plain,test",
            "mailto:user@example.com",
            "https:relative",
            "//example.org",
            "https:///missing",
            "https://a\\\\b",
            "https://a\nfoo",
            "https://",
        ] {
            assert!(web_url(v).is_none(), "{v}");
        }
        assert_eq!(
            web_url("HTTPS://Example.org/path?#").unwrap(),
            "https://example.org/path?#"
        );
    }
}
