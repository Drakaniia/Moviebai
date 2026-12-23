use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use tauri::webview::{NewWindowResponse, WebviewWindowBuilder};
use tauri::Manager;

#[cfg(target_os = "android")]
mod apk_installer;
mod adblock;
mod downloads;
mod image_cache;
mod probe;
mod proxy;
#[cfg(desktop)]
mod tray;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let adblock_enabled = Arc::new(AtomicBool::new(true));
    let blocked_count = Arc::new(AtomicU64::new(0));

    let state = adblock::AdblockState {
        enabled: Arc::clone(&adblock_enabled),
        blocked_count: Arc::clone(&blocked_count),
    };

    let builder = tauri::Builder::default()
        .manage(state)
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init());

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    let builder = builder
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init());

    #[cfg(target_os = "android")]
    let builder = builder.plugin(apk_installer::init());

    builder
        .setup(move |app| {
            app.manage(downloads::Downloads::load(app.handle())?);
            let cache_handle = app.handle().clone();
            let img_cache = tauri::async_runtime::block_on(image_cache::start(cache_handle))?;
            app.manage(img_cache);
            if let Some(win_cfg) = app.config().app.windows.first().cloned() {
                let enabled_popup = Arc::clone(&adblock_enabled);
                let count_popup = Arc::clone(&blocked_count);
                let enabled_nav = Arc::clone(&adblock_enabled);
                let count_nav = Arc::clone(&blocked_count);

                let enabled_res = Arc::clone(&adblock_enabled);
                let count_res = Arc::clone(&blocked_count);

                let window = WebviewWindowBuilder::from_config(app.handle(), &win_cfg)?
                    .initialization_script_for_all_frames(adblock::INIT_SCRIPT)
                    .initialization_script_for_all_frames(include_str!("embed-status.js"))
                    .on_new_window(move |_url, _features| {
                        if enabled_popup.load(Ordering::Relaxed) {
                            count_popup.fetch_add(1, Ordering::Relaxed);
                            NewWindowResponse::Deny
                        } else {
                            NewWindowResponse::Allow
                        }
                    })
                    .on_navigation(move |url| {
                        if enabled_nav.load(Ordering::Relaxed) && adblock::is_ad_url(url.as_str()) {
                            count_nav.fetch_add(1, Ordering::Relaxed);
                            false
                        } else {
                            true
                        }
                    })
                    .build()?;

                #[cfg(windows)]
                adblock::install_webview2_adblock(&window, app.handle().clone(), enabled_res, count_res);
                #[cfg(not(windows))]
                let _ = (&window, enabled_res, count_res);
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            #[cfg(desktop)]
            if let tauri::WindowEvent::CloseRequested { api, .. } = event
                && tray::hide_if_downloading(window)
            {
                api.prevent_close();
            }
            #[cfg(not(desktop))]
            let _ = (window, event);
        })
        .invoke_handler(tauri::generate_handler![
            proxy::proxy_fetch_bytes,
            proxy::proxy_fetch_text,
            probe::probe_url,
            image_cache::image_cache_base,
            adblock::set_adblock_enabled,
            adblock::get_adblock_stats,
            downloads::commands::list_downloads,
            downloads::commands::download_folder,
            downloads::commands::set_download_folder,
            downloads::commands::probe_stream,
            downloads::commands::start_download,
            downloads::commands::pause_download,
            downloads::commands::resume_download,
            downloads::commands::remove_download,
            downloads::commands::offline_media,
            downloads::commands::finish_conversion
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
