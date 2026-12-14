//! Desktop tray that keeps downloads running after the window is closed.

use crate::downloads::Downloads;
use tauri::{
    AppHandle, Manager, Window,
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
};

const TRAY_ID: &str = "downloads";

/// Hides the window instead of closing it when downloads are running. Returns true if it hid.
pub fn hide_if_downloading(window: &Window) -> bool {
    let app = window.app_handle();
    if !app.try_state::<Downloads>().is_some_and(|downloads| downloads.is_busy()) {
        return false;
    }
    if app.tray_by_id(TRAY_ID).is_none() && build(app).is_err() {
        // Without a tray the user could not get the window back, so let it close.
        return false;
    }
    let _ = window.hide();
    refresh(app);
    true
}

/// Updates the tray tooltip with download progress, if the tray exists.
pub fn refresh(app: &AppHandle) {
    if let (Some(tray), Some(downloads)) = (app.tray_by_id(TRAY_ID), app.try_state::<Downloads>()) {
        let _ = tray.set_tooltip(Some(downloads.tray_status()));
    }
}

fn build(app: &AppHandle) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, "open", "Open Moviebai", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit (pauses downloads)", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open, &quit])?;
    let mut tray = TrayIconBuilder::with_id(TRAY_ID)
        .tooltip("Moviebai")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "open" => show(app),
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                show(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    Ok(())
}

fn show(app: &AppHandle) {
    if let Some(window) = app.webview_windows().into_values().next() {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}
