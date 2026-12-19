fn main() {
    println!("cargo:rerun-if-changed=../launcher.ico");
    tauri_build::build();
}
