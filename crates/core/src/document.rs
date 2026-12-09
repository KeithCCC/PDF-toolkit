//! Logical saved state and narrowly scoped, conflict-checked PDF replacement.
use crate::model::{Group, Project};
use anyhow::{ensure, Context, Result};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    fs::File,
    io::{Read, Seek, SeekFrom, Write},
    path::{Path, PathBuf},
};

pub fn digest(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}
pub fn group_digest(group: &Group) -> Result<String> {
    Ok(digest(&serde_json::to_vec(&(
        &group.pages,
        &group.pdf_settings,
    ))?))
}

#[derive(Clone, Copy, Debug, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum DocumentMode {
    #[default]
    View,
    Edit,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct DocumentPageInfo {
    pub width: f32,
    pub height: f32,
    pub rotation: i32,
    #[serde(default)]
    pub has_saved_text_boxes: bool,
    #[serde(default)]
    pub highlights: Vec<crate::highlight::Highlight>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct DocumentInfo {
    pub pages: Vec<DocumentPageInfo>,
    pub capabilities: DocumentCapabilities,
    pub protected: bool,
    pub signed: bool,
    pub has_forms: bool,
}
#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum PrintPermission {
    Denied,
    Low,
    Normal,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct DocumentCapabilities {
    pub view: bool,
    pub copy_text: bool,
    #[serde(default)]
    pub print: Option<PrintPermission>,
    pub assemble: bool,
    pub annotate: bool,
    pub modify_text: bool,
}
impl Default for DocumentCapabilities {
    fn default() -> Self {
        Self {
            view: true,
            copy_text: true,
            print: None,
            assemble: true,
            annotate: true,
            modify_text: true,
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct DestinationBinding {
    pub canonical_path: PathBuf,
    pub file_identity: String,
    pub fingerprint: String,
}
fn open_bound(path: &Path) -> Result<File> {
    let metadata = std::fs::symlink_metadata(path)?;
    ensure!(
        !metadata.file_type().is_symlink(),
        crate::i18n::choose(
            "リンク先への保存は「名前を付けて保存」を使用してください",
            "Symbolic link destinations require Save As"
        )
    );
    #[cfg(windows)]
    {
        use std::os::windows::fs::{MetadataExt, OpenOptionsExt};
        ensure!(
            metadata.file_attributes() & 0x400 == 0,
            "Reparse-point destinations require Save As"
        );
        Ok(std::fs::OpenOptions::new()
            .read(true)
            .share_mode(7)
            .open(path)?)
    }
    #[cfg(not(windows))]
    {
        Ok(File::open(path)?)
    }
}
fn identity(file: &File) -> Result<String> {
    #[cfg(windows)]
    {
        use std::os::windows::io::AsRawHandle;
        #[repr(C)]
        #[derive(Default)]
        struct Info {
            attributes: u32,
            created: [u32; 2],
            accessed: [u32; 2],
            written: [u32; 2],
            volume: u32,
            size_high: u32,
            size_low: u32,
            links: u32,
            index_high: u32,
            index_low: u32,
        }
        #[link(name = "kernel32")]
        unsafe extern "system" {
            fn GetFileInformationByHandle(file: *mut std::ffi::c_void, info: *mut Info) -> i32;
        }
        let mut info = Info::default();
        ensure!(
            unsafe { GetFileInformationByHandle(file.as_raw_handle(), &mut info) } != 0,
            "Cannot inspect destination identity"
        );
        ensure!(
            info.links == 1,
            crate::i18n::choose(
                "ハードリンクは「名前を付けて保存」を使用してください",
                "Hard-linked destinations require Save As"
            )
        );
        Ok(format!(
            "{}:{}:{}",
            info.volume, info.index_high, info.index_low
        ))
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        let m = file.metadata()?;
        ensure!(m.nlink() == 1, "Hard-linked destinations require Save As");
        Ok(format!("{}:{}", m.dev(), m.ino()))
    }
    #[cfg(not(any(windows, unix)))]
    {
        Ok(format!("{:?}", file.metadata()?.created()?))
    }
}
impl DestinationBinding {
    fn from_file(path: &Path, file: &mut File) -> Result<Self> {
        file.seek(SeekFrom::Start(0))?;
        let file_identity = identity(file)?;
        let mut h = Sha256::new();
        let mut buf = [0u8; 65536];
        loop {
            let n = file.read(&mut buf)?;
            if n == 0 {
                break;
            }
            h.update(&buf[..n]);
        }
        Ok(Self {
            canonical_path: path.canonicalize()?,
            file_identity,
            fingerprint: format!("{:x}", h.finalize()),
        })
    }
    pub fn capture(path: &Path) -> Result<Self> {
        let mut file = open_bound(path)?;
        Self::from_file(path, &mut file)
    }
}
#[cfg(windows)]
fn lock_destination(file: &File) -> Result<Box<[usize; 4]>> {
    use std::os::windows::io::AsRawHandle;
    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn LockFileEx(
            file: *mut std::ffi::c_void,
            flags: u32,
            reserved: u32,
            low: u32,
            high: u32,
            overlapped: *mut std::ffi::c_void,
        ) -> i32;
    }
    // Zeroed OVERLAPPED, aligned for pointers on x64; file handle is synchronous.
    let mut overlap = Box::new([0usize; 4]);
    let result = unsafe {
        LockFileEx(
            file.as_raw_handle(),
            3,
            0,
            u32::MAX,
            u32::MAX,
            overlap.as_mut_ptr().cast(),
        )
    };
    if result == 0 {
        return Err(std::io::Error::last_os_error().into());
    }
    Ok(overlap)
}
pub fn replace_document(
    path: &Path,
    bytes: &[u8],
    expected: &DestinationBinding,
) -> Result<DestinationBinding> {
    let mut guard = open_bound(path).context(crate::i18n::choose(
        "PDFが別のアプリで使用されています",
        "The PDF may be locked by another app",
    ))?;
    #[cfg(windows)]
    let _lock = lock_destination(&guard).context("Lock destination")?;
    ensure!(
        DestinationBinding::from_file(path, &mut guard).context("Hash locked destination")?
            == *expected,
        crate::i18n::choose(
            "PDFが外部で変更されました。「名前を付けて保存」を使用してください",
            "The PDF changed outside Koharu. Use Save As"
        )
    );
    let mut temp = tempfile::NamedTempFile::new_in(
        expected
            .canonical_path
            .parent()
            .context("Destination has no parent")?,
    )?;
    temp.write_all(bytes)?;
    temp.as_file().sync_all()?;
    ensure!(
        DestinationBinding::from_file(path, &mut guard).context("Hash locked destination")?
            == *expected
            && identity(&open_bound(path)?)? == expected.file_identity,
        "The destination changed while saving"
    );
    // Windows replacement cannot retain the target byte-range lock. Revalidate
    // under that lock, release it immediately before the atomic rename.
    drop(guard);
    #[cfg(windows)]
    {
        use std::os::windows::ffi::OsStrExt;
        let temp_path = temp.into_temp_path();
        #[link(name = "kernel32")]
        unsafe extern "system" {
            fn SetFileAttributesW(path: *const u16, attributes: u32) -> i32;
            fn ReplaceFileW(
                replaced: *const u16,
                replacement: *const u16,
                backup: *const u16,
                flags: u32,
                exclude: *mut std::ffi::c_void,
                reserved: *mut std::ffi::c_void,
            ) -> i32;
        }
        let original: Vec<_> = expected
            .canonical_path
            .as_os_str()
            .encode_wide()
            .chain(Some(0))
            .collect();
        let replacement: Vec<_> = temp_path.as_os_str().encode_wide().chain(Some(0)).collect();
        // ReplaceFile needs exclusive access to the replacement. Its file
        // handle is closed above; TempPath still cleans it up on a failure.
        if unsafe { SetFileAttributesW(replacement.as_ptr(), 0x80) } == 0 {
            return Err(std::io::Error::last_os_error().into());
        }
        // ReplaceFile preserves the destination's ACL and metadata.
        if unsafe {
            ReplaceFileW(
                original.as_ptr(),
                replacement.as_ptr(),
                std::ptr::null(),
                0,
                std::ptr::null_mut(),
                std::ptr::null_mut(),
            )
        } == 0
        {
            return Err(std::io::Error::last_os_error().into());
        }
    }
    #[cfg(not(windows))]
    temp.persist(&expected.canonical_path)
        .context("Atomic PDF replacement")?;
    DestinationBinding::capture(&expected.canonical_path).context("Capture saved destination")
}
pub fn create_document(path: &Path, bytes: &[u8]) -> Result<DestinationBinding> {
    let parent = path.parent().context("Destination has no parent")?;
    let mut temp = tempfile::NamedTempFile::new_in(parent)?;
    temp.write_all(bytes)?;
    temp.as_file().sync_all()?;
    temp.persist_noclobber(path)?;
    DestinationBinding::capture(path)
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct OutputDocumentState {
    pub destination: Option<DestinationBinding>,
    pub saved_content_digest: Option<String>,
    #[serde(default)]
    pub protected_original: bool,
    #[serde(default)]
    pub signed_original: bool,
}
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct DocumentState {
    pub mode: DocumentMode,
    pub active_group: String,
    pub capabilities: DocumentCapabilities,
    pub outputs: HashMap<String, OutputDocumentState>,
    pub project_path: Option<PathBuf>,
    pub saved_project_digest: Option<String>,
}
impl DocumentState {
    pub fn authorize(&self, op: &str) -> Result<()> {
        let cap = match op {
            "rotate" | "delete" | "transfer" | "extract" | "split" | "merge" | "remove_group"
            | "merge_accept" | "import" | "accept_office" | "sample" => self.capabilities.assemble,
            "add_highlights" => self.capabilities.annotate && self.capabilities.copy_text,
            "change_highlight" | "comment" | "delete_comment" => self.capabilities.annotate,
            "upsert_text_box"
            | "delete_text_box"
            | "apply_text_edit"
            | "replace_unavailable_fonts" => self.capabilities.modify_text,
            "undo" | "redo" => {
                self.capabilities.assemble
                    || self.capabilities.annotate
                    || self.capabilities.modify_text
            }
            "set_output_settings" | "set_decorations" | "rename" => {
                self.capabilities.assemble
                    && self.capabilities.annotate
                    && self.capabilities.modify_text
            }
            _ => return Ok(()),
        };
        ensure!(
            self.mode == DocumentMode::Edit,
            crate::i18n::choose(
                "編集モードに切り替えてください",
                "Switch to Edit mode first"
            )
        );
        ensure!(
            cap,
            crate::i18n::choose(
                "このPDFではこの操作が許可されていません",
                "This PDF does not allow this operation"
            )
        );
        Ok(())
    }
    pub fn is_dirty(&self, group: &Group) -> bool {
        self.outputs
            .get(&group.id)
            .and_then(|d| d.saved_content_digest.as_ref())
            != group_digest(group).ok().as_ref()
    }
    pub fn mark_saved(
        &mut self,
        group: &Group,
        destination: Option<DestinationBinding>,
    ) -> Result<()> {
        let output = self.outputs.entry(group.id.clone()).or_default();
        output.destination = destination;
        output.saved_content_digest = Some(group_digest(group)?);
        Ok(())
    }
    pub fn mark_project_saved(&mut self, project: &Project, path: PathBuf) -> Result<()> {
        self.project_path = Some(path);
        self.saved_project_digest = Some(digest(&serde_json::to_vec(project)?));
        Ok(())
    }
    pub fn project_dirty(&self, project: &Project) -> bool {
        self.project_path.is_some()
            && self.saved_project_digest.as_ref()
                != Some(&digest(&serde_json::to_vec(project).unwrap_or_default()))
    }
    pub fn has_unsaved(&self, project: &Project) -> bool {
        self.project_dirty(project)
            || project
                .groups
                .iter()
                .any(|g| !g.pages.is_empty() && self.is_dirty(g))
    }
    pub fn unbind(&mut self, id: &str) {
        self.outputs.entry(id.into()).or_default().destination = None;
    }
}
