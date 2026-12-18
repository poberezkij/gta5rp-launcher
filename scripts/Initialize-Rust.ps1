if(Test-Path obj/cargo/bin/cargo.exe){
    $env:RUSTUP_HOME="$PWD\obj\rustup"
    $env:CARGO_HOME="$PWD\obj\cargo"
    $env:PATH="$env:CARGO_HOME\bin;$PWD\obj\mingw\bin;$env:PATH"
}
$env:CARGO_TARGET_DIR="$PWD\obj\target"
