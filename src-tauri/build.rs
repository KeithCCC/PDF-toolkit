fn main() {
    println!("cargo:rerun-if-env-changed=PDFTK_CHANNEL");
    tauri_build::build()
}
