#![windows_subsystem = "windows"]
mod files;
mod pdf;
mod text;

use files::Files;
use std::{env, fs, path::PathBuf};
use tauri::{DragDropEvent, Emitter, Manager, WindowEvent};
use uuid::Uuid;

// 用一次性标识向编辑器传递系统拖入的文件。
fn drag(window: &tauri::Window, event: &WindowEvent) {
    if matches!(event, WindowEvent::Destroyed) {
        files::return_docs(window);
        return;
    }
    let WindowEvent::DragDrop(event) = event else {
        return;
    };
    match event {
        DragDropEvent::Enter { .. } => {
            let _ = window.emit_to(window.label(), "drag-active", true);
        }
        DragDropEvent::Leave => {
            let _ = window.emit_to(window.label(), "drag-active", false);
        }
        DragDropEvent::Drop { paths, .. } => {
            let files = window.state::<Files>();
            let mut pending = files.dropped.lock().unwrap();
            let ids: Vec<_> = paths
                .iter()
                .map(|path| {
                    let id = Uuid::new_v4().to_string();
                    pending.insert(id.clone(), path.clone());
                    id
                })
                .collect();
            let _ = window.emit_to(window.label(), "documents", ids);
        }
        _ => (),
    }
}

// 测试窗口将运行结果写到隔离目录。
#[tauri::command]
fn report(window: tauri::WebviewWindow, result: String) {
    #[cfg(feature = "smoke")]
    fs::write(window.state::<Files>().folder.join("result.txt"), result).unwrap();
    #[cfg(not(feature = "smoke"))]
    let _ = (window, result);
}

// 仅测试构建使用独立目录和模拟选择的文件。
#[tauri::command]
fn fixtures(_window: tauri::WebviewWindow) -> bool {
    #[cfg(feature = "smoke")]
    {
        let files = _window.state::<Files>();
        let mut paths = files.dropped.lock().unwrap();
        for name in ["示例.cpp", "笔记.txt", "京都漫行笔记.md", "图表.mmd"] {
            paths.insert(name.to_owned(), files.folder.join(name));
        }
    }
    cfg!(feature = "smoke")
}

// 启动主窗口，两个版本分别保存各自的工作区。
fn main() {
    let folder = if cfg!(feature = "smoke") {
        PathBuf::from(env::var_os("MTEXT_TEST_DIR").expect("缺少测试目录"))
    } else {
        PathBuf::from(env::var_os("APPDATA").unwrap()).join("mtext-rust")
    };
    fs::create_dir_all(&folder).expect("无法创建工作区");
    let mut files = Files::default();
    files.folder = folder;
    let mut app = tauri::Builder::default();
    if !cfg!(feature = "smoke") {
        app = app.plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(win) = app.get_webview_window("main").or_else(|| app.webview_windows().into_values().next()) {
                let _ = win.unminimize();
                let _ = win.set_focus();
            }
        }));
    }
    app.manage(files)
        .on_window_event(drag)
        .register_uri_scheme_protocol("picture", |ctx, req| {
            let response =
                tauri::http::Response::builder().header("Access-Control-Allow-Origin", "*");
            match files::image(ctx.app_handle().state(), &req.uri().to_string()) {
                Some((mime, bytes)) => response.header("Content-Type", mime).body(bytes).unwrap(),
                None => response.status(404).body(Vec::new()).unwrap(),
            }
        })
        .invoke_handler(tauri::generate_handler![
            files::load,
            files::detach,
            files::persist,
            files::open,
            files::save,
            fixtures,
            report
        ])
        .run(tauri::generate_context!())
        .expect("无法启动 MText");
}
