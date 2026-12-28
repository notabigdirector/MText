use std::{path::Path, sync::mpsc, time::Duration};
use webview2_com::{
    Microsoft::Web::WebView2::Win32::{ICoreWebView2Environment6, ICoreWebView2_7},
    PrintToPdfCompletedHandler,
};
use windows::core::{Interface, HSTRING};

// 在 WebView2 所属线程启动打印，等待回调的工作留给后台线程。
pub fn export(window: &tauri::WebviewWindow, target: &Path) -> Result<Vec<u8>, String> {
    let folder = tempfile::tempdir_in(target.parent().unwrap()).map_err(|e| e.to_string())?;
    let file = folder.path().join("print.pdf");
    let path = HSTRING::from(file.as_os_str());
    let (tx, rx) = mpsc::channel();
    window
        .with_webview(move |view| {
            let done = tx.clone();
            let handler = PrintToPdfCompletedHandler::create(Box::new(move |result, success| {
                let _ = done.send(result.map(|_| success));
                Ok(())
            }));
            // COM 接口和打印设置只在窗口线程使用。
            let start = || unsafe {
                let core: ICoreWebView2_7 = view.controller().CoreWebView2()?.cast()?;
                let settings = view
                    .environment()
                    .cast::<ICoreWebView2Environment6>()?
                    .CreatePrintSettings()?;
                settings.SetPageWidth(210.0 / 25.4)?;
                settings.SetPageHeight(297.0 / 25.4)?;
                settings.SetShouldPrintBackgrounds(true)?;
                core.PrintToPdf(&path, &settings, &handler)
            };
            if let Err(e) = start() {
                let _ = tx.send(Err(e));
            }
        })
        .map_err(|e| e.to_string())?;
    if !rx
        .recv_timeout(Duration::from_secs(120))
        .map_err(|_| "等待 PDF 超时")?
        .map_err(|e| e.to_string())?
    {
        return Err("PDF 导出失败".into());
    }
    std::fs::read(file).map_err(|e| e.to_string())
}
