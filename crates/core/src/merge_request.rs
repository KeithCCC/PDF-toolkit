use anyhow::Result;
use serde::{Deserialize, Serialize};
use std::{cmp::Ordering, collections::HashSet, path::Path};

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct MergeRequest {
    pub id: String,
    pub paths: Vec<String>,
}
impl MergeRequest {
    pub fn validate(&self) -> Result<()> {
        anyhow::ensure!(
            uuid::Uuid::parse_str(&self.id).is_ok() && self.id.len() == 36,
            crate::ui_message!("r036")
        );
        anyhow::ensure!(
            (2..=1000).contains(&self.paths.len()),
            crate::ui_message!("r104")
        );
        let mut unique = HashSet::new();
        for path in &self.paths {
            let p = Path::new(path);
            anyhow::ensure!(
                p.is_absolute()
                    && path.len() <= 131072
                    && !path.chars().any(char::is_control)
                    && p.extension().is_some_and(|e| e.eq_ignore_ascii_case("pdf")),
                crate::ui_message!("r105", path)
            );
            anyhow::ensure!(
                unique.insert(path.replace('/', "\\").to_lowercase()),
                crate::ui_message!("r106", path)
            );
        }
        anyhow::ensure!(
            self.paths.iter().map(String::len).sum::<usize>() <= 3_000_000,
            crate::ui_message!("r107")
        );
        Ok(())
    }
}
#[derive(Default)]
pub struct MergeQueue {
    pending: Vec<MergeRequest>,
    seen: HashSet<String>,
}
impl MergeQueue {
    pub fn contains(&self, id: &str) -> bool {
        self.seen.contains(id)
    }
    pub fn enqueue(&mut self, mut request: MergeRequest) -> Result<bool> {
        request.validate()?;
        if self.seen.contains(&request.id) {
            return Ok(false);
        }
        anyhow::ensure!(
            self.pending.len() < 100 && self.seen.len() < 10000,
            crate::ui_message!("r108")
        );
        natural_sort(&mut request.paths);
        self.seen.insert(request.id.clone());
        self.pending.push(request);
        Ok(true)
    }
    pub fn pending(&self) -> &[MergeRequest] {
        &self.pending
    }
    pub fn complete(&mut self, id: &str) -> Result<()> {
        anyhow::ensure!(
            self.pending.iter().any(|r| r.id == id),
            crate::ui_message!("r042")
        );
        self.pending.retain(|r| r.id != id);
        Ok(())
    }
}
pub fn natural_sort(paths: &mut [String]) {
    paths.sort_by(|a, b| {
        natural_cmp(
            Path::new(a)
                .file_name()
                .unwrap_or_default()
                .to_string_lossy()
                .as_ref(),
            Path::new(b)
                .file_name()
                .unwrap_or_default()
                .to_string_lossy()
                .as_ref(),
        )
        .then_with(|| a.cmp(b))
    });
}
fn natural_cmp(a: &str, b: &str) -> Ordering {
    let a = a.to_lowercase();
    let b = b.to_lowercase();
    let mut a = a.as_str();
    let mut b = b.as_str();
    while !a.is_empty() && !b.is_empty() {
        let ac = a.chars().next().unwrap();
        let bc = b.chars().next().unwrap();
        if ac.is_ascii_digit() && bc.is_ascii_digit() {
            let al = a.bytes().take_while(u8::is_ascii_digit).count();
            let bl = b.bytes().take_while(u8::is_ascii_digit).count();
            let an = a[..al].trim_start_matches('0');
            let bn = b[..bl].trim_start_matches('0');
            let order = an.len().cmp(&bn.len()).then_with(|| an.cmp(bn));
            if order != Ordering::Equal {
                return order;
            }
            a = &a[al..];
            b = &b[bl..];
        } else {
            let order = ac.cmp(&bc);
            if order != Ordering::Equal {
                return order;
            }
            a = &a[ac.len_utf8()..];
            b = &b[bc.len_utf8()..];
        }
    }
    a.len().cmp(&b.len())
}
