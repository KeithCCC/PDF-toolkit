use anyhow::{ensure, Result};
use serde::Serialize;
use std::collections::VecDeque;
pub enum Activation {
    Open { paths: Vec<String> },
    Merge,
}
pub fn parse(args: &[String]) -> Result<Option<Activation>> {
    if args.len() <= 1 {
        return Ok(None);
    }
    if args[1] == "--merge-request" {
        ensure!(args.len() == 3, "Invalid merge request");
        return Ok(Some(Activation::Merge));
    }
    let paths = if args[1] == "--open" {
        &args[2..]
    } else {
        &args[1..]
    };
    ensure!(
        !paths.is_empty()
            && paths.len() <= 100
            && paths.iter().all(|p| !p.starts_with('-')
                && std::path::Path::new(p)
                    .extension()
                    .is_some_and(|e| e.eq_ignore_ascii_case("pdf"))),
        pdf_toolkit_core::i18n::choose("PDFファイルを指定してください", "Expected PDF file paths")
    );
    Ok(Some(Activation::Open {
        paths: paths.to_vec(),
    }))
}
#[derive(Clone, Serialize)]
pub struct OpenRequest {
    pub id: u64,
    pub paths: Vec<String>,
}
#[derive(Default)]
pub struct ActivationQueue {
    next: u64,
    items: VecDeque<OpenRequest>,
    pub errors: Vec<String>,
}
impl ActivationQueue {
    pub fn push(&mut self, paths: Vec<String>) {
        if self.items.len() >= 100 {
            self.errors.push("Open request queue is full".into());
            return;
        }
        self.next += 1;
        self.items.push_back(OpenRequest {
            id: self.next,
            paths,
        });
    }
    pub fn pending(&self) -> Vec<OpenRequest> {
        self.items.iter().cloned().collect()
    }
    pub fn complete(&mut self, id: u64) -> Result<()> {
        ensure!(
            self.items.front().is_some_and(|r| r.id == id),
            "Open requests must be acknowledged in order"
        );
        self.items.pop_front();
        Ok(())
    }
}
pub fn receive(state: &crate::State, args: &[String]) {
    match parse(args) {
        Ok(Some(Activation::Open { paths })) => {
            if let Ok(mut q) = state.activations.lock() {
                q.push(paths);
            }
        }
        Ok(Some(Activation::Merge)) => crate::merge_queue::receive(state, args),
        Ok(None) => {}
        Err(e) => {
            if let Ok(mut q) = state.activations.lock() {
                q.errors.push(e.to_string());
            }
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn paths_and_merge_requests_have_distinct_routes() {
        let args = vec!["koharu.exe".into(), "C:\\日本語 folder\\report.pdf".into()];
        assert!(
            matches!(parse(&args).unwrap(),Some(Activation::Open{paths}) if paths[0]=="C:\\日本語 folder\\report.pdf")
        );
        assert!(matches!(
            parse(&["koharu.exe".into(), "--merge-request".into(), "id".into()]).unwrap(),
            Some(Activation::Merge)
        ));
        assert!(parse(&["app.exe".into(), "--unknown".into()]).is_err());
    }
    #[test]
    fn cancelled_open_is_not_consumed() {
        let mut queue = ActivationQueue::default();
        queue.push(vec!["one.pdf".into()]);
        queue.push(vec!["two.pdf".into()]);
        let first = queue.pending()[0].id;
        assert_eq!(queue.pending().len(), 2);
        assert!(queue.complete(999).is_err());
        assert_eq!(queue.pending()[0].id, first);
        queue.complete(first).unwrap();
        assert_eq!(queue.pending()[0].paths, vec!["two.pdf"]);
    }
}
