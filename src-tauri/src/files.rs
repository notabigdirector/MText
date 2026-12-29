use crate::{pdf, text};
use base64::{engine::general_purpose::STANDARD, Engine};
use rfd::{FileDialog, MessageButtons, MessageDialog, MessageDialogResult};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    fs,
    io::Write,
    path::{Path, PathBuf},
    sync::Mutex,
    time::UNIX_EPOCH,
};
use tauri::{Emitter, Manager, State, WebviewWindow, WebviewWindowBuilder};
use uuid::Uuid;

type Result<T> = std::result::Result<T, String>;

#[derive(Default)]
pub struct Files {
    pub folder: PathBuf,
    pub dropped: Mutex<HashMap<String, PathBuf>>,
    paths: Mutex<HashMap<String, (PathBuf, f64)>>,
    sessions: Mutex<Sessions>,
}

#[derive(Default)]
struct Sessions {
    windows: HashMap<String, Value>,
    returned: Vec<Value>,
}

// 文件时间与旧版工作区使用相同的毫秒单位。
fn modified(path: &Path) -> Result<f64> {
    let time = fs::metadata(path)
        .and_then(|m| m.modified())
        .map_err(|e| e.to_string())?;
    Ok(time
        .duration_since(UNIX_EPOCH)
        .map_err(|e| e.to_string())?
        .as_nanos() as f64
        / 1e6)
}

// 同目录写完后再替换文件，失败时自动清理临时文件。
fn write(path: &Path, data: &[u8]) -> Result<()> {
    let mut temp = tempfile::NamedTempFile::new_in(path.parent().ok_or("无效路径")?)
        .map_err(|e| e.to_string())?;
    temp.write_all(data)
        .and_then(|_| temp.as_file().sync_all())
        .map_err(|e| e.to_string())?;
    temp.persist(path).map_err(|e| e.to_string())?;
    Ok(())
}

// 首次启动只读旧版快照，后续保存始终使用新版目录。
fn workspace(folder: &Path) -> Result<PathBuf> {
    let path = folder.join("workspace.json");
    if !cfg!(feature = "smoke") && !path.try_exists().map_err(|e| e.to_string())? {
        return Ok(folder.with_file_name("mtext").join("workspace.json"));
    }
    Ok(path)
}

// 恢复草稿，并登记可重新打开或写回的文件。
#[tauri::command]
pub fn load(window: WebviewWindow, files: State<Files>) -> Result<Value> {
    let sessions = files.sessions.lock().unwrap();
    if let Some(snapshot) = sessions.windows.get(window.label()) {
        return Ok(snapshot.clone());
    }
    if window.label() != "main" {
        return Err("找不到独立窗口的文档".into());
    }
    let file = workspace(&files.folder)?;
    if !file.try_exists().map_err(|e| e.to_string())? {
        return Ok(Value::Null);
    }
    let workspace: Value = serde_json::from_slice(&fs::read(file).map_err(|e| e.to_string())?)
        .map_err(|e| e.to_string())?;
    let mut paths = files.paths.lock().unwrap();
    for doc in workspace["docs"].as_array().ok_or("工作区格式无效")? {
        if let (Some(id), Some(path)) = (doc["id"].as_str(), doc["file"].as_str()) {
            let path = PathBuf::from(path);
            if path.is_file() {
                paths.insert(id.into(), (path, doc["modified"].as_f64().unwrap_or(-1.)));
            }
        }
    }
    Ok(workspace)
}

// 各窗口只替换自己的文档，合并和写盘期间串行处理所有窗口的保存。
#[tauri::command(async)]
pub fn persist(window: WebviewWindow, files: State<Files>, snapshot: String) -> Result<()> {
    let mut merged: Value = serde_json::from_str(&snapshot).map_err(|e| e.to_string())?;
    let mut sessions = files.sessions.lock().unwrap();
    sessions.windows.insert(window.label().into(), merged.clone());
    let docs = merged["docs"].as_array_mut().ok_or("工作区格式无效")?;
    sessions.returned.retain(|item| !docs.iter().any(|d| d["id"] == item["id"]));
    for (label, other) in &sessions.windows {
        if label != window.label() {
            docs.extend_from_slice(other["docs"].as_array().ok_or("工作区格式无效")?);
        }
    }
    docs.extend_from_slice(&sessions.returned);
    write(&files.folder.join("workspace.json"), merged.to_string().as_bytes())
}

// 从刚保存的快照移交草稿，创建窗口时释放锁，允许新页面立即加载。
#[tauri::command]
pub async fn detach(window: WebviewWindow, files: State<'_, Files>, id: String) -> Result<()> {
    let mut config = window.app_handle().config().app.windows[0].clone();
    config.label = format!("doc-{}", Uuid::new_v4());
    // 根据松手位置选择显示器，让标题栏留在可用桌面内。
    if let Ok(point) = window.cursor_position() {
        if let Ok(Some(monitor)) = window.monitor_from_point(point.x, point.y) {
            let scale = monitor.scale_factor();
            let area = monitor.work_area();
            let origin = area.position.to_logical::<f64>(scale);
            let size = area.size.to_logical::<f64>(scale);
            config.width = config.width.min(size.width);
            config.height = config.height.min(size.height);
            config.x = Some((point.x / scale - 300.).clamp(origin.x, origin.x + (size.width - config.width)));
            config.y = Some((point.y / scale - 30.).clamp(origin.y, origin.y + (size.height - config.height)));
        }
    }
    let builder = WebviewWindowBuilder::from_config(window.app_handle(), &config).map_err(|e| e.to_string())?;
    let original = {
        let mut sessions = files.sessions.lock().unwrap();
        let source = sessions.windows.get_mut(window.label()).ok_or("工作区尚未保存")?;
        let original = source.clone();
        let docs = source["docs"].as_array_mut().ok_or("工作区格式无效")?;
        let index = docs.iter().position(|d| d["id"] == id).ok_or("文档已关闭")?;
        let item = docs.remove(index);
        sessions.windows.insert(config.label.clone(), json!({"theme":original["theme"],"current":id,"docs":[item]}));
        original
    };
    if let Err(error) = builder.build() {
        let mut sessions = files.sessions.lock().unwrap();
        sessions.windows.remove(&config.label);
        sessions.windows.insert(window.label().into(), original);
        return Err(error.to_string());
    }
    Ok(())
}

// 在接收窗口确认保存前保留关闭窗口的草稿，避免并发保存遗漏文档。
pub fn return_docs(window: &tauri::Window) {
    let files = window.state::<Files>();
    let docs = {
        let mut sessions = files.sessions.lock().unwrap();
        let Some(snapshot) = sessions.windows.remove(window.label()) else { return };
        let docs = snapshot["docs"].as_array().unwrap();
        sessions.returned.extend_from_slice(docs);
        docs.clone()
    };
    if let Some(target) = window.webview_windows().into_keys().filter(|key| key != window.label()).max_by_key(|key| key == "main") {
        let _ = window.emit_to(target, "returned", docs);
    }
}

// 仅读取选择器、拖放事件或已登记文档提供的路径。
#[tauri::command(async)]
pub fn open(
    window: WebviewWindow,
    files: State<Files>,
    id: Option<String>,
    drop_id: Option<String>,
    encoding: Option<String>,
) -> Result<Value> {
    let path = if let Some(token) = drop_id {
        files
            .dropped
            .lock()
            .unwrap()
            .remove(&token)
            .ok_or("拖放文件已失效")?
    } else if let Some(id) = id {
        files
            .paths
            .lock()
            .unwrap()
            .get(&id)
            .ok_or("请重新选择文件")?
            .0
            .clone()
    } else {
        let Some(file) = FileDialog::new()
            .set_parent(&window)
            .add_filter("所有文件", &["*"])
            .add_filter("Markdown", &["md", "markdown", "mdown", "mkd", "mdwn"])
            .add_filter("文本文档和图表", &["txt", "text", "log", "csv", "tsv", "tex", "mmd", "mermaid"])
            .add_filter("源代码", &["rs", "c", "h", "cpp", "hpp", "cs", "go", "java", "kt", "py", "js", "jsx", "ts", "tsx", "html", "css", "php", "rb", "lua", "sql", "sh", "ps1"])
            .add_filter("数据和配置", &["json", "jsonc", "xml", "svg", "yaml", "yml", "toml", "ini", "cfg", "conf", "env"])
            .pick_file()
        else {
            return Ok(Value::Null);
        };
        file
    };
    if !path.is_file() {
        return Err("请选择本地文件".into());
    }
    let stamp = modified(&path)?;
    let data = fs::read(&path).map_err(|e| e.to_string())?;
    let (md, settings) = text::decode(&data, encoding.as_deref())?;
    let id = Uuid::new_v4().to_string();
    files
        .paths
        .lock()
        .unwrap()
        .insert(id.clone(), (path.clone(), stamp));
    Ok(
        json!({"id":id,"name":path.file_name().unwrap().to_string_lossy(),"file":path,"modified":stamp,"md":md,"settings":settings}),
    )
}

#[derive(Deserialize)]
pub struct Save {
    id: String,
    name: String,
    format: String,
    data: Option<String>,
    #[serde(rename = "as")]
    save_as: bool,
    example: Option<bool>,
    settings: text::Settings,
}

// 在覆盖前检查磁盘时间，导出文件不改变当前文档的关联路径。
#[tauri::command(async)]
pub fn save(window: WebviewWindow, files: State<Files>, options: Save) -> Result<Value> {
    let Save {
        id,
        name,
        format,
        data,
        save_as,
        example,
        settings,
    } = options;
    let md = format == "md";
    if !matches!(format.as_str(), "md" | "docx" | "pdf" | "png") {
        return Err("未知格式".into());
    }
    let mut prior = files
        .paths
        .lock()
        .unwrap()
        .get(&id)
        .cloned()
        .filter(|_| md && !save_as);
    if let Some((path, stamp)) = &prior {
        if path.exists() && (modified(path)? - stamp).abs() > 0.001 {
            let answer = MessageDialog::new()
                .set_parent(&window)
                .set_title("MText")
                .set_description("磁盘文件已被其他程序修改。是否另存为？选择“否”会覆盖磁盘文件。")
                .set_buttons(MessageButtons::YesNoCancel)
                .show();
            match answer {
                MessageDialogResult::Yes => prior = None,
                MessageDialogResult::No => (),
                _ => return Ok(Value::Null),
            }
        }
    }
    let path = if let Some((path, _)) = prior {
        path
    } else {
        let mut filename =
            PathBuf::from(name.replace(['\\', '/', ':', '*', '?', '"', '<', '>', '|'], "_"));
        if !md {
            filename.set_extension(&format);
        }
        if cfg!(feature = "smoke") {
            files.folder.join(filename)
        } else {
            let dialog = FileDialog::new()
                .set_parent(&window)
                .set_file_name(filename.to_string_lossy());
            let dialog = if md {
                dialog
            } else {
                dialog.add_filter(format.to_uppercase(), &[&format])
            };
            let Some(path) = dialog.save_file() else {
                return Ok(Value::Null);
            };
            path
        }
    };
    let output = match format.as_str() {
        "pdf" => pdf::export(&window, &path)?,
        "docx" | "png" => STANDARD
            .decode(data.ok_or("缺少导出数据")?)
            .map_err(|e| e.to_string())?,
        _ => {
            let value = data.ok_or("缺少文本")?;
            let bytes = text::encode(&value, &settings)?;
            if example == Some(true) && value.contains("](kyoto.png)") {
                let cover = path.with_file_name("kyoto.png");
                let image = window
                    .app_handle()
                    .asset_resolver()
                    .get("kyoto.png".into())
                    .ok_or("找不到示例图片")?
                    .bytes;
                if cover.exists() {
                    if fs::read(&cover).map_err(|e| e.to_string())? != image {
                        return Err("同名图片已存在".into());
                    }
                } else {
                    fs::File::create_new(cover)
                        .and_then(|mut f| f.write_all(&image))
                        .map_err(|e| e.to_string())?;
                }
            }
            bytes
        }
    };
    write(&path, &output)?;
    let stamp = modified(&path)?;
    if md {
        files
            .paths
            .lock()
            .unwrap()
            .insert(id, (path.clone(), stamp));
    }
    Ok(json!({"file":path,"name":path.file_name().unwrap().to_string_lossy(),"modified":stamp}))
}

// 从文档所在目录读取相对图片，禁止通过路径跳转访问目录外的文件。
pub fn image(files: State<Files>, uri: &str) -> Option<(&'static str, Vec<u8>)> {
    let url = tauri::Url::parse(uri).ok()?;
    let id = url.path().trim_start_matches('/');
    let (_, src) = url.query_pairs().next()?;
    let folder = files
        .paths
        .lock()
        .ok()?
        .get(id)?
        .0
        .parent()?
        .canonicalize()
        .ok()?;
    let path = folder.join(src.as_ref()).canonicalize().ok()?;
    if !path.starts_with(folder) || !path.is_file() {
        return None;
    }
    let mime = match path.extension()?.to_str()?.to_lowercase().as_str() {
        "jpg" | "jpeg" => "image/jpeg",
        "png" => "image/png",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "bmp" => "image/bmp",
        "avif" => "image/avif",
        "svg" => "image/svg+xml",
        _ => return None,
    };
    Some((mime, fs::read(path).ok()?))
}

#[cfg(all(test, not(feature = "smoke")))]
mod tests {
    use super::workspace;
    use std::fs;

    // 只在首次启动采用旧版草稿，新版写入后保留两份独立数据。
    #[test]
    fn keeps_legacy_workspace() {
        let root = tempfile::tempdir().unwrap();
        let old = root.path().join("mtext");
        let new = root.path().join("mtext-rust");
        fs::create_dir(&old).unwrap();
        fs::create_dir(&new).unwrap();
        let legacy = old.join("workspace.json");
        fs::write(&legacy, "旧草稿").unwrap();
        assert_eq!(workspace(&new).unwrap(), legacy);
        fs::write(new.join("workspace.json"), "新草稿").unwrap();
        assert_eq!(
            fs::read_to_string(workspace(&new).unwrap()).unwrap(),
            "新草稿"
        );
        assert_eq!(fs::read_to_string(legacy).unwrap(), "旧草稿");
    }
}
