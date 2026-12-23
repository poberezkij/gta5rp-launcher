fn main() {
    println!("cargo:rerun-if-changed=../launcher.ico");
    println!("cargo:rerun-if-changed=../dist");
    tauri_build::build();
    if std::env::var("CARGO_CFG_TARGET_ENV").as_deref() == Ok("gnu")
        && std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows")
    {
        // Keep an unchanged runtime addressable by the same content hash on rebuild.
        println!("cargo:rustc-cdylib-link-arg=-Wl,--no-insert-timestamp");
        // Tauri already embeds a manifest. Apply the portable build's rule to test binaries too.
        let Ok(output) = std::process::Command::new("gcc").arg("-dumpspecs").output() else {
            return;
        };
        let specs = String::from_utf8_lossy(&output.stdout);
        let mut lines = specs.lines();
        let marker = "%{!shared:%:if-exists(default-manifest.o%s)}";
        if lines.any(|line| line == "*endfile:") {
            if let Some(line) = lines.next().filter(|s| s.contains(marker)) {
                let file = std::path::PathBuf::from(std::env::var_os("OUT_DIR").unwrap())
                    .join("tauri.specs");
                std::fs::write(
                    &file,
                    format!("*endfile:\n{}\n\n", line.replace(marker, "")),
                )
                .unwrap();
                println!("cargo:rustc-link-arg=-specs={}", file.display());
            }
        }
    }
}
