use crate::text::TextStyle;
use anyhow::{ensure, Context, Result};
use serde::{Deserialize, Serialize};
use std::{path::PathBuf, sync::OnceLock};

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct FontDescriptor {
    pub id: String,
    pub family: String,
    pub bold: bool,
    pub italic: bool,
}
#[derive(Clone)]
struct FontEntry {
    descriptor: FontDescriptor,
    path: Option<PathBuf>,
}
pub enum ResolvedFont {
    Builtin(String),
    TrueType(Vec<u8>),
}
fn entries() -> &'static Vec<FontEntry> {
    static FONTS: OnceLock<Vec<FontEntry>> = OnceLock::new();
    FONTS.get_or_init(|| {
        let mut all = vec![];
        for family in ["Helvetica", "Times", "Courier"] {
            for bold in [false, true] {
                for italic in [false, true] {
                    all.push(FontEntry {
                        descriptor: FontDescriptor {
                            id: family.into(),
                            family: family.into(),
                            bold,
                            italic,
                        },
                        path: None,
                    });
                }
            }
        }
        all.push(FontEntry {
            descriptor: FontDescriptor {
                id: "noto-sans-jp".into(),
                family: "Noto Sans JP".into(),
                bold: false,
                italic: false,
            },
            path: None,
        });
        #[cfg(windows)]
        {
            let directory =
                PathBuf::from(std::env::var_os("WINDIR").unwrap_or_else(|| "C:/Windows".into()))
                    .join("Fonts");
            if let Ok(files) = std::fs::read_dir(directory) {
                for file in files.flatten() {
                    let path = file.path();
                    if !path
                        .extension()
                        .is_some_and(|x| x.eq_ignore_ascii_case("ttf"))
                    {
                        continue;
                    }
                    let Ok(bytes) = std::fs::read(&path) else {
                        continue;
                    };
                    let Ok(face) = ttf_parser::Face::parse(&bytes, 0) else {
                        continue;
                    };
                    if !matches!(
                        face.permissions(),
                        Some(
                            ttf_parser::Permissions::Installable
                                | ttf_parser::Permissions::Editable
                        )
                    ) || !face.is_outline_embedding_allowed()
                        || face.is_variable()
                    {
                        continue;
                    }
                    let name = face
                        .names()
                        .into_iter()
                        .find_map(|n| if n.name_id == 16 { n.to_string() } else { None })
                        .or_else(|| {
                            face.names().into_iter().find_map(|n| {
                                if n.name_id == 1 {
                                    n.to_string()
                                } else {
                                    None
                                }
                            })
                        });
                    if let Some(family) = name {
                        all.push(FontEntry {
                            descriptor: FontDescriptor {
                                id: family.clone(),
                                family,
                                bold: face.is_bold(),
                                italic: face.is_italic(),
                            },
                            path: Some(path),
                        });
                    }
                }
            }
        }
        all.sort_by(|a, b| a.descriptor.family.cmp(&b.descriptor.family));
        all
    })
}
pub fn available_fonts() -> Result<Vec<FontDescriptor>> {
    Ok(entries()
        .iter()
        .filter(|e| e.path.as_ref().is_none_or(|p| p.is_file()))
        .map(|e| e.descriptor.clone())
        .collect())
}
pub fn native_family(name: &str) -> String {
    let name = name
        .split_once('+')
        .filter(|(prefix, _)| prefix.len() == 6)
        .map_or(name, |(_, n)| n);
    for builtin in ["Helvetica", "Times", "Courier"] {
        if name.starts_with(builtin) {
            return builtin.into();
        }
    }
    let normalized = |value: &str| {
        value
            .chars()
            .filter(|c| c.is_ascii_alphanumeric())
            .flat_map(char::to_lowercase)
            .collect::<String>()
    };
    let key = normalized(name);
    for entry in entries() {
        let family = normalized(&entry.descriptor.family);
        if key == family
            || [
                "mt",
                "psmt",
                "bold",
                "italic",
                "bolditalic",
                "boldmt",
                "italicmt",
                "bolditalicmt",
            ]
            .iter()
            .any(|suffix| key == format!("{family}{suffix}"))
        {
            return entry.descriptor.id.clone();
        }
    }
    name.into()
}
pub fn resolve_font(style: &TextStyle, text: &str) -> Result<ResolvedFont> {
    let entry = entries()
        .iter()
        .find(|e| {
            e.descriptor.id == style.font_family
                && e.descriptor.bold == style.bold
                && e.descriptor.italic == style.italic
        })
        .context(crate::i18n::choose(
            "このフォント・書体は使用できません",
            "That font/style is unavailable. Choose an available family and face",
        ))?;
    if style.font_family == "noto-sans-jp" {
        let data = include_bytes!("../../../assets/fonts/NotoSansJP.ttf").to_vec();
        validate_coverage(&data, text)?;
        return Ok(ResolvedFont::TrueType(data));
    }
    if let Some(path) = &entry.path {
        let bytes = std::fs::read(path)?;
        let face = ttf_parser::Face::parse(&bytes, 0)?;
        ensure!(
            matches!(
                face.permissions(),
                Some(ttf_parser::Permissions::Installable | ttf_parser::Permissions::Editable)
            ) && face.is_outline_embedding_allowed(),
            "This font does not allow editable embedding"
        );
        validate_coverage(&bytes, text)?;
        return Ok(ResolvedFont::TrueType(bytes));
    }
    ensure!(
        text.chars()
            .all(|c| c == '\n' || c == '\r' || (' '..='~').contains(&c)),
        crate::i18n::choose(
            "日本語には Noto Sans JP を選択してください",
            "This built-in font supports Latin text. Choose Noto Sans JP for Japanese"
        )
    );
    let name = match (style.font_family.as_str(), style.bold, style.italic) {
        ("Helvetica", false, false) => "Helvetica",
        ("Helvetica", true, false) => "Helvetica-Bold",
        ("Helvetica", false, true) => "Helvetica-Oblique",
        ("Helvetica", true, true) => "Helvetica-BoldOblique",
        ("Times", false, false) => "Times-Roman",
        ("Times", true, false) => "Times-Bold",
        ("Times", false, true) => "Times-Italic",
        ("Times", true, true) => "Times-BoldItalic",
        ("Courier", false, false) => "Courier",
        ("Courier", true, false) => "Courier-Bold",
        ("Courier", false, true) => "Courier-Oblique",
        ("Courier", true, true) => "Courier-BoldOblique",
        _ => unreachable!(),
    };
    Ok(ResolvedFont::Builtin(name.into()))
}
fn validate_coverage(bytes: &[u8], text: &str) -> Result<()> {
    let face = ttf_parser::Face::parse(bytes, 0)?;
    ensure!(
        text.chars()
            .filter(|c| !c.is_control())
            .all(|c| face.glyph_index(c).is_some()),
        crate::i18n::choose(
            "必要な文字が含まれないため、別のフォントを選択してください",
            "This font lacks a required character. Choose another font"
        )
    );
    Ok(())
}
