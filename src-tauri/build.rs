fn main() {
    println!("cargo:rerun-if-changed=../launcher.ico");
    println!("cargo:rerun-if-changed=../dist");
    if std::env::var("TARGET").as_deref() != Ok("x86_64-pc-windows-msvc") {
        panic!("Build the single-file launcher with --target x86_64-pc-windows-msvc");
    }
    tauri_build::build();
    println!("cargo:rustc-link-arg-bins=/Brepro");
}
