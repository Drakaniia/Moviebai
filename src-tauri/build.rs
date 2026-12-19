fn main() {
    // Inline plugins get no ACL permissions unless declared here.
    let apk_installer = tauri_build::InlinedPlugin::new()
        .commands(&["download_and_install"])
        .default_permission(tauri_build::DefaultPermissionRule::AllowAllCommands);
    tauri_build::try_build(tauri_build::Attributes::new().plugin("apk-installer", apk_installer))
        .expect("failed to run tauri-build");
}
