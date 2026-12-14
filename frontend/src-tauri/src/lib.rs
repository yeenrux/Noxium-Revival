// @limnixz
#![allow(non_upper_case_globals, non_snake_case)]

use std::fs;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{SocketAddr, TcpStream};
use include_dir::{include_dir, Dir};

static BUNDLED_THEMES: Dir = include_dir!("$CARGO_MANIFEST_DIR/../src/themes");
#[cfg(target_os = "macos")]
use std::process::{Child, Command, Stdio};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicI32, AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};
use tauri::{Emitter, Manager};

mod tray;

static app: OnceLock<tauri::AppHandle> = OnceLock::new();
static hitRects: Mutex<Vec<[f64; 4]>> = Mutex::new(Vec::new());
static overlayActive: AtomicBool = AtomicBool::new(false);
static mouseCapture: AtomicBool = AtomicBool::new(false);
static mouseEventsDirty: AtomicBool = AtomicBool::new(true);
static textInputWanted: AtomicBool = AtomicBool::new(false);
static pointerMode: AtomicI32 = AtomicI32::new(0);
static watchGeneration: AtomicU64 = AtomicU64::new(0);
#[cfg(target_os = "macos")]
static backend: Mutex<Option<Child>> = Mutex::new(None);

#[cfg(target_os = "macos")]
unsafe extern "C" {
    fn kill(pid: i32, signal: i32) -> i32;
}

#[cfg(target_os = "macos")]
fn backend_path() -> Result<PathBuf, String> {
    let exe = std::env::current_exe().map_err(|error| error.to_string())?;
    let folder = exe.parent().ok_or("app path has no parent folder")?;
    let bundled = folder.join("backend");
    if bundled.is_file() {
        return Ok(bundled);
    }

    for folder in folder.ancestors() {
        let dev = folder.join("backend/build/backend");
        if dev.is_file() {
            return Ok(dev);
        }
    }

    Err("backend executable was not found".into())
}

#[cfg(target_os = "macos")]
fn start_backend() -> Result<(), String> {
    let mut child = backend.lock().map_err(|error| error.to_string())?;
    if child.as_mut().is_some_and(|process| process.try_wait().ok().flatten().is_none()) {
        return Ok(());
    }

    let path = backend_path()?;
    *child = Some(
        Command::new(path)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|error| error.to_string())?,
    );
    Ok(())
}

#[cfg(target_os = "macos")]
fn stop_backend() {
    let Ok(mut child) = backend.lock() else {
        return;
    };
    let Some(mut process) = child.take() else {
        return;
    };

    unsafe { kill(process.id() as i32, 15) };
    for _ in 0..50 {
        if process.try_wait().ok().flatten().is_some() {
            return;
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    let _ = process.kill();
    let _ = process.wait();
}

fn external_config_path(
    app_handle: &tauri::AppHandle,
) -> Result<PathBuf, Box<dyn std::error::Error>> {
    Ok(app_handle
        .path()
        .document_dir()?
        .join("Noxium")
        .join("External")
        .join("Configs")
        .join("config.jsonc"))
}

fn ui_config_path(
    app_handle: &tauri::AppHandle,
) -> Result<PathBuf, Box<dyn std::error::Error>> {
    Ok(external_config_path(app_handle)?.with_file_name("uiConfig.jsonc"))
}

#[cfg(target_os = "macos")]
unsafe extern "C" {
    fn rbxContentRect(out: *mut f64, id: *mut u32, needsOrder: *mut bool, below: *mut bool, focused: *mut bool) -> bool;
    fn orderWindow(window: *mut std::ffi::c_void, id: u32, below: bool, focused: bool);
    fn orderOut(window: *mut std::ffi::c_void);
    fn makeOverlay(window: *mut std::ffi::c_void);
    fn setTextInput(window: *mut std::ffi::c_void, active: bool);
    fn mouseLocation(window: *mut std::ffi::c_void, x: *mut f64, y: *mut f64) -> bool;
    fn setMouseEvents(window: *mut std::ffi::c_void, enabled: bool);
    fn setPointerCursor(cursor: i32);
    fn startAltTap(callback: extern "C" fn());
    fn mouseButtons() -> i32;
    fn shiftHeld() -> bool;
    fn commandHeld() -> bool;
    fn requestPermissions() -> i32;
}

extern "C" fn hitTest(x: f64, y: f64) -> bool {
    if !overlayActive.load(Ordering::Relaxed) {
        return false;
    }
    hitRects
        .lock()
        .unwrap()
        .iter()
        .any(|&[rx, ry, rw, rh]| x >= rx && x <= rx + rw && y >= ry && y <= ry + rh)
}

extern "C" fn onLeftAlt() {
    if let Some(handle) = app.get() {
        let _ = handle.emit("noxium-left-alt", ());
    }
}

#[cfg(target_os = "macos")]
fn followRoblox(window: tauri::WebviewWindow) {
    std::thread::spawn(move || {
        let _ = window.unmaximize();
        let mut last = [f64::NAN; 4];
        let mut shown = false;
        let mut lastOrder = None;
        let mut orderAt = Instant::now();
        loop {
            std::thread::sleep(Duration::from_millis(16));
            let Ok(nsWindow) = window.ns_window() else {
                continue;
            };
            let nsWindow = nsWindow as usize;
            let mut rect = [0.0f64; 4];
            let mut id = 0u32;
            let mut needsOrder = false;
            let mut below = false;
            let mut focused = false;
            let found = unsafe { rbxContentRect(rect.as_mut_ptr(), &mut id, &mut needsOrder, &mut below, &mut focused) };
            if !found {
                overlayActive.store(false, Ordering::Relaxed);
                if shown {
                    shown = false;
                    let _ = window.run_on_main_thread(move || unsafe {
                        orderOut(nsWindow as *mut std::ffi::c_void)
                    });
                }
                last = [f64::NAN; 4];
                lastOrder = None;
                continue;
            }

            if tray::overlayHidden.load(Ordering::Relaxed) {
                overlayActive.store(false, Ordering::Relaxed);
                if shown {
                    shown = false;
                    let _ = window.run_on_main_thread(move || unsafe {
                        orderOut(nsWindow as *mut std::ffi::c_void)
                    });
                }
                last = [f64::NAN; 4];
                lastOrder = None;
                continue;
            }

            if !focused {
                overlayActive.store(false, Ordering::Relaxed);
                if shown {
                    shown = false;
                    let _ = window.run_on_main_thread(move || unsafe {
                        orderOut(nsWindow as *mut std::ffi::c_void)
                    });
                }
                last = [f64::NAN; 4];
                lastOrder = None;
                continue;
            }

            let moved = rect.iter().zip(last.iter()).any(|(next, prev)| !prev.is_finite() || (next - prev).abs() >= 0.5);
            if moved {
                let [rx, ry, rw, rh] = rect;
                let position = window.set_position(tauri::LogicalPosition::new(rx, ry));
                let size = window.set_size(tauri::LogicalSize::new(rw, rh));
                if let Err(error) = &position {
                    eprintln!("overlay position update failed: {error}");
                }
                if let Err(error) = &size {
                    eprintln!("overlay size update failed: {error}");
                }
                if position.is_ok() || size.is_ok() {
                    mouseEventsDirty.store(true, Ordering::Relaxed);
                }
                if position.is_ok() && size.is_ok() {
                    last = rect;
                }
            }
            overlayActive.store(true, Ordering::Relaxed);

            let order = (id, below, focused);
            let retry = !focused && needsOrder && orderAt.elapsed() >= Duration::from_millis(250);
            if !shown || lastOrder != Some(order) || retry {
                if window.run_on_main_thread(move || {
                    unsafe { orderWindow(nsWindow as *mut std::ffi::c_void, id, below, focused) }
                }).is_ok() {
                    lastOrder = Some(order);
                    orderAt = Instant::now();
                }
            }
            shown = true;
        }
    });
}

#[cfg(target_os = "macos")]
fn watchMouse(window: tauri::WebviewWindow) {
    std::thread::spawn(move || {
        let mut enabled = false;
        let mut lastPoint = None;
        let mut wasPressed = false;
        let mut lastShift = false;
        let mut lastCommand = false;
        loop {
            std::thread::sleep(Duration::from_millis(12));
            let Ok(nsWindow) = window.ns_window() else {
                continue;
            };
            let nsWindow = nsWindow as usize;
            let mut point = [0.0f64; 2];
            let active = overlayActive.load(Ordering::Relaxed) && !tray::overlayHidden.load(Ordering::Relaxed);
            let hasPoint = active && unsafe { mouseLocation(nsWindow as *mut std::ffi::c_void, &mut point[0], &mut point[1]) };
            let pointerMoved = hasPoint && lastPoint != Some(point);
            if pointerMoved {
                lastPoint = Some(point);
                if let Some(handle) = app.get() {
                    let _ = handle.emit("noxium-hover", point);
                }
            } else if !hasPoint && lastPoint.take().is_some() {
                if let Some(handle) = app.get() {
                    let _ = handle.emit("noxium-hover", [-1.0, -1.0]);
                }
            }

            let shift = active && unsafe { shiftHeld() };
            if shift != lastShift {
                lastShift = shift;
                if let Some(handle) = app.get() {
                    let _ = handle.emit("noxium-shift", shift);
                }
            }

            let command = active && unsafe { commandHeld() };
            if command != lastCommand {
                lastCommand = command;
                if let Some(handle) = app.get() {
                    let _ = handle.emit("noxium-command", command);
                }
            }

            let inside = hasPoint && hitTest(point[0], point[1]);
            let next = active && (mouseCapture.load(Ordering::Relaxed) || inside);
            let pressed = active && unsafe { mouseButtons() } & 0b11 != 0;
            let outsideClick = pressed && !wasPressed && !inside;
            wasPressed = pressed;
            if outsideClick {
                if let Some(handle) = app.get() {
                    let _ = handle.emit("noxium-outside-click", ());
                }
            }
            let dirty = mouseEventsDirty.swap(false, Ordering::Relaxed);
            let releaseTextInput = outsideClick && textInputWanted.load(Ordering::Relaxed);
            if next == enabled && !dirty && !releaseTextInput {
                continue;
            }

            let wasEnabled = enabled;
            enabled = next;
            let releaseTextInput = releaseTextInput && textInputWanted.swap(false, Ordering::Relaxed);
            let _ = window.run_on_main_thread(move || unsafe {
                setMouseEvents(nsWindow as *mut std::ffi::c_void, next);
                if releaseTextInput {
                    setTextInput(nsWindow as *mut std::ffi::c_void, false);
                }
            });
            if wasEnabled && !next {
                if let Some(handle) = app.get() {
                    let _ = handle.emit("noxium-outside-ui", ());
                }
            }
        }
    });
}

#[tauri::command]
fn set_text_input(window: tauri::WebviewWindow, active: bool) {
    textInputWanted.store(active, Ordering::Relaxed);
    mouseEventsDirty.store(true, Ordering::Relaxed);
    #[cfg(target_os = "macos")]
    if let Ok(nsWindow) = window.ns_window() {
        let nsWindow = nsWindow as usize;
        let _ = window.run_on_main_thread(move || unsafe {
            setTextInput(nsWindow as *mut std::ffi::c_void, active)
        });
    }
}

#[tauri::command]
fn set_hit_rects(rects: Vec<[f64; 4]>) {
    *hitRects.lock().unwrap() = rects;
}

#[tauri::command]
fn set_mouse_capture(active: bool) {
    mouseCapture.store(active, Ordering::Relaxed);
}

#[tauri::command]
fn set_pointer(app_handle: tauri::AppHandle, cursor: String) -> Result<(), String> {
    let mode = match cursor.as_str() {
        "pointer" => 1,
        "resize" => 2,
        "not-allowed" => 3,
        "grab" => 4,
        "grabbing" => 5,
        "ew-resize" => 6,
        _ => 0,
    };
    if pointerMode.swap(mode, Ordering::Relaxed) == mode {
        return Ok(());
    }

    #[cfg(target_os = "macos")]
    app_handle
        .run_on_main_thread(move || unsafe { setPointerCursor(mode) })
        .map_err(|error| error.to_string())?;

    Ok(())
}

fn httpRequest(port: u16, method: &str, path: &str, body: &str) -> Result<(u16, String), String> {
    let address = SocketAddr::from(([127, 0, 0, 1], port));
    let mut stream =
        TcpStream::connect_timeout(&address, Duration::from_millis(300)).map_err(|error| error.to_string())?;
    let _ = stream.set_read_timeout(Some(Duration::from_secs(8)));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(3)));
    let request = format!(
        "{method} /{path} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    stream.write_all(request.as_bytes()).map_err(|error| error.to_string())?;
    let mut raw = Vec::new();
    stream.read_to_end(&mut raw).map_err(|error| error.to_string())?;
    let text = String::from_utf8_lossy(&raw);
    let (head, content) = text.split_once("\r\n\r\n").ok_or("bad response")?;
    let status = head
        .lines()
        .next()
        .and_then(|line| line.split_whitespace().nth(1))
        .and_then(|code| code.parse::<u16>().ok())
        .ok_or("bad status")?;
    Ok((status, content.to_string()))
}

#[tauri::command]
async fn api_request(port: u16, method: String, path: String, body: Option<String>) -> Result<(u16, String), String> {
    tauri::async_runtime::spawn_blocking(move || httpRequest(port, &method, &path, body.as_deref().unwrap_or("")))
        .await
        .map_err(|error| error.to_string())?
}

fn nextBytes(reader: &mut BufReader<TcpStream>, chunked: bool) -> Option<Vec<u8>> {
    if !chunked {
        let mut buffer = [0u8; 4096];
        return match reader.read(&mut buffer) {
            Ok(0) | Err(_) => None,
            Ok(count) => Some(buffer[..count].to_vec()),
        };
    }
    let mut line = String::new();
    reader.read_line(&mut line).ok()?;
    let size = usize::from_str_radix(line.trim().split(';').next()?, 16).ok()?;
    if size == 0 {
        return None;
    }
    let mut data = vec![0u8; size + 2];
    reader.read_exact(&mut data).ok()?;
    data.truncate(size);
    Some(data)
}

fn streamEvents(handle: &tauri::AppHandle, port: u16, generation: u64) {
    let address = SocketAddr::from(([127, 0, 0, 1], port));
    let Ok(mut stream) = TcpStream::connect_timeout(&address, Duration::from_millis(300)) else {
        return;
    };
    let _ = stream.set_read_timeout(Some(Duration::from_secs(15)));
    let request = format!(
        "GET /events HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nAccept: text/event-stream\r\nConnection: keep-alive\r\n\r\n"
    );
    if stream.write_all(request.as_bytes()).is_err() {
        return;
    }

    let mut reader = BufReader::new(stream);
    let mut line = String::new();
    if reader.read_line(&mut line).is_err() || !line.contains(" 200") {
        return;
    }
    let mut chunked = false;
    loop {
        line.clear();
        match reader.read_line(&mut line) {
            Ok(0) | Err(_) => return,
            Ok(_) => {}
        }
        let header = line.trim_end().to_ascii_lowercase();
        if header.is_empty() {
            break;
        }
        if header.starts_with("transfer-encoding") && header.contains("chunked") {
            chunked = true;
        }
    }

    let mut pending = String::new();
    while let Some(bytes) = nextBytes(&mut reader, chunked) {
        if watchGeneration.load(Ordering::Relaxed) != generation {
            return;
        }
        pending.push_str(&String::from_utf8_lossy(&bytes));
        while let Some(end) = pending.find("\n\n") {
            let event: String = pending.drain(..end + 2).collect();
            let data = event
                .lines()
                .filter_map(|line| line.strip_prefix("data:"))
                .map(str::trim_start)
                .collect::<Vec<_>>()
                .join("\n");
            if data.is_empty() {
                continue;
            }
            if let Ok(value) = serde_json::from_str::<serde_json::Value>(&data) {
                let _ = handle.emit("noxium-config", value);
            }
        }
    }
}

#[tauri::command]
fn watch_backend(handle: tauri::AppHandle, port: u16) {
    let generation = watchGeneration.fetch_add(1, Ordering::Relaxed) + 1;
    std::thread::spawn(move || {
        streamEvents(&handle, port, generation);
        if watchGeneration.load(Ordering::Relaxed) == generation {
            let _ = handle.emit("noxium-backend-lost", port);
        }
    });
}

#[tauri::command]
fn read_external_config(app_handle: tauri::AppHandle) -> Result<String, String> {
    let path = external_config_path(&app_handle).map_err(|error| error.to_string())?;
    let contents = fs::read_to_string(path).map_err(|error| error.to_string())?;
    strip_jsonc_comments(&contents)
}

#[tauri::command]
fn external_config_directory(app_handle: tauri::AppHandle) -> Result<String, String> {
    let path = external_config_path(&app_handle).map_err(|error| error.to_string())?;
    let directory = path
        .parent()
        .ok_or_else(|| "config file has no parent directory".to_string())?;
    Ok(directory.to_string_lossy().into_owned())
}

#[tauri::command]
fn noxium_directory(app_handle: tauri::AppHandle) -> Result<String, String> {
    let path = app_handle
        .path()
        .document_dir()
        .map_err(|error| error.to_string())?
        .join("Noxium");
    fs::create_dir_all(&path).map_err(|error| error.to_string())?;
    Ok(path.to_string_lossy().into_owned())
}

#[tauri::command]
fn read_ui_config(app_handle: tauri::AppHandle) -> Result<String, String> {
    let path = ui_config_path(&app_handle).map_err(|error| error.to_string())?;
    match fs::read_to_string(path) {
        Ok(contents) => strip_jsonc_comments(&contents),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok("{}".into()),
        Err(error) => Err(error.to_string()),
    }
}

#[tauri::command]
fn write_ui_config(app_handle: tauri::AppHandle, contents: String) -> Result<(), String> {
    let path = ui_config_path(&app_handle).map_err(|error| error.to_string())?;
    write_config_file(&path, &contents).map_err(|error| error.to_string())
}

#[tauri::command]
fn request_permissions() -> serde_json::Value {
    #[cfg(target_os = "macos")]
    {
        let status = unsafe { requestPermissions() };
        return serde_json::json!({
            "accessibility": status & 1 != 0,
            "inputMonitoring": status & 2 != 0,
            "eventControl": status & 4 != 0
        });
    }

    #[cfg(not(target_os = "macos"))]
    serde_json::json!({ "supported": false })
}

fn saved_config_path(app_handle: &tauri::AppHandle, name: &str) -> Result<PathBuf, String> {
    if name.is_empty() || name.contains(['/', '\\']) || name.starts_with('.') {
        return Err("invalid config name".into());
    }
    Ok(external_config_path(app_handle)
        .map_err(|error| error.to_string())?
        .with_file_name("Saved")
        .join(format!("{name}.jsonc")))
}

#[tauri::command]
fn read_saved_config(app_handle: tauri::AppHandle, name: String) -> Result<String, String> {
    let path = saved_config_path(&app_handle, &name)?;
    fs::read_to_string(path).map_err(|error| error.to_string())
}

#[tauri::command]
fn overwrite_saved_config(app_handle: tauri::AppHandle, name: String, contents: String) -> Result<(), String> {
    validate_config_contents(&contents)?;
    let path = saved_config_path(&app_handle, &name)?;
    if !path.is_file() {
        return Err(format!("config '{name}' no longer exists"));
    }
    write_config_file(&path, &contents).map_err(|error| error.to_string())
}

#[tauri::command]
fn delete_saved_config(app_handle: tauri::AppHandle, name: String) -> Result<(), String> {
    let path = saved_config_path(&app_handle, &name)?;
    fs::remove_file(path).map_err(|error| error.to_string())
}

#[tauri::command]
fn saved_config_names(app_handle: tauri::AppHandle) -> Result<Vec<String>, String> {
    let folder = external_config_path(&app_handle)
        .map_err(|error| error.to_string())?
        .with_file_name("Saved");
    let Ok(entries) = fs::read_dir(folder) else {
        return Ok(Vec::new());
    };
    let mut names: Vec<String> = entries
        .filter_map(|entry| {
            let path = entry.ok()?.path();
            if path.extension()?.to_str()? != "jsonc" {
                return None;
            }
            path.file_stem()?.to_str().map(str::to_string)
        })
        .collect();
    names.sort();
    Ok(names)
}

fn validate_config_contents(contents: &str) -> Result<(), String> {
    let json = strip_jsonc_comments(contents)?;
    let value: serde_json::Value =
        serde_json::from_str(&json).map_err(|error| format!("invalid config: {error}"))?;
    if value.is_object() {
        Ok(())
    } else {
        Err("config must be a json object".into())
    }
}

#[tauri::command]
fn check_config(contents: String) -> Result<(), String> {
    validate_config_contents(&contents)
}

#[tauri::command]
fn save_config(app_handle: tauri::AppHandle, name: String, contents: String) -> Result<String, String> {
    validate_config_contents(&contents)?;
    let folder = external_config_path(&app_handle)
        .map_err(|error| error.to_string())?
        .with_file_name("Saved");
    fs::create_dir_all(&folder).map_err(|error| error.to_string())?;

    let cleaned: String = name
        .trim()
        .trim_end_matches(".jsonc")
        .chars()
        .map(|character| if character.is_alphanumeric() || " -_.()".contains(character) { character } else { '-' })
        .collect();
    let stem = match cleaned.trim().trim_matches('.') {
        "" => "config",
        text => text,
    };

    let mut file_name = format!("{stem}.jsonc");
    let mut number = 2;
    while folder.join(&file_name).exists() {
        file_name = format!("{stem} ({number}).jsonc");
        number += 1;
    }

    fs::write(folder.join(&file_name), contents).map_err(|error| error.to_string())?;
    Ok(file_name)
}

#[tauri::command]
fn create_theme(app_handle: tauri::AppHandle, name: String, author: String, theme_type: String) -> Result<String, String> {
    let type_folder = match theme_type.to_ascii_lowercase().as_str() {
        "light" => "Light",
        "misc"  => "Misc",
        _       => "Dark",
    };

    let slugify = |s: &str| -> String {
        s.trim()
            .chars()
            .map(|c| if c.is_alphanumeric() { c.to_ascii_lowercase() } else { '-' })
            .collect::<String>()
            .split('-')
            .filter(|part| !part.is_empty())
            .collect::<Vec<_>>()
            .join("-")
    };

    let author_slug = slugify(&author);
    let name_slug   = slugify(&name);

    let folder_name = if author_slug.is_empty() {
        name_slug.clone()
    } else {
        format!("{}.{}", author_slug, name_slug)
    };

    let folder = app_handle
        .path()
        .document_dir()
        .map_err(|e| e.to_string())?
        .join("Noxium")
        .join("External")
        .join("Themes")
        .join(type_folder)
        .join(&folder_name);

    fs::create_dir_all(&folder).map_err(|e| e.to_string())?;

    let theme_name  = name.trim().to_string();
    let theme_author = if author.trim().is_empty() { "unknown".to_string() } else { author.trim().to_string() };
    let identifier  = folder_name.clone();

    let file_path = folder.join("theme.jsonc");
    let name_json   = serde_json::to_string(&theme_name).map_err(|e| e.to_string())?;
    let author_json = serde_json::to_string(&theme_author).map_err(|e| e.to_string())?;
    let type_json   = serde_json::to_string(&theme_type).map_err(|e| e.to_string())?;
    let id_json     = serde_json::to_string(&identifier).map_err(|e| e.to_string())?;
    let contents = "{\n".to_string()
        + "    \"name\": " + &name_json + ",\n"
        + "    \"author\": " + &author_json + ",\n"
        + "    \"type\": " + &type_json + ",\n"
        + "    \"identifier\": " + &id_json + ",\n"
        + "    \"components\": {\n"
        + "    },\n"
        + "    \"colors\": {\n"
        + "        \"text-white\": \"#e2e2e2\",\n"
        + "        \"text-black\": \"#292929\",\n"
        + "        \"stroke\": \"#333333\",\n"
        + "        \"hover\": \"#3e3e3e52\",\n"
        + "        \"divider\": \"#b3b3b321\",\n"
        + "        \"accent\": \"#2349b8\",\n"
        + "        \"accent-stroke\": \"#5b86ff\",\n"
        + "        \"button-stroke\": \"#aaaaaa\"\n"
        + "    },\n"
        + "    \"gradients\": {\n"
        + "        \"toolbar\": \"linear-gradient(360deg, #0C0C0C 0%, #1F1F1F 100%)\",\n"
        + "        \"tb-button\": \"linear-gradient(180deg, #ffffff 0%, #cecece 100%)\",\n"
        + "        \"button\": \"linear-gradient(180deg, #f1f1f1 0%, #bcbcbc 100%)\"\n"
        + "    }\n"
        + "}\n";
    fs::write(&file_path, contents).map_err(|e| e.to_string())?;

    Ok(identifier)
}

fn bundled_theme_raw(identifier: &str) -> Option<&'static str> {
    BUNDLED_THEMES.get_file(format!("{}/theme.jsonc", identifier)).and_then(|f| f.contents_utf8())
}

fn bundled_theme_locked(identifier: &str) -> bool {
    bundled_theme_raw(identifier)
        .and_then(|raw| strip_jsonc_comments(raw).ok())
        .and_then(|json| serde_json::from_str::<serde_json::Value>(&json).ok())
        .and_then(|v| v.get("author").and_then(|a| a.as_str()).map(|s| s == "noxium"))
        .unwrap_or(false)
}

fn theme_file_path(app_handle: &tauri::AppHandle, identifier: &str) -> Result<PathBuf, String> {
    let base = app_handle
        .path()
        .document_dir()
        .map_err(|e| e.to_string())?
        .join("Noxium")
        .join("External")
        .join("Themes");
    for type_folder in ["Dark", "Light", "Misc"] {
        let candidate = base.join(type_folder).join(identifier).join("theme.jsonc");
        if candidate.exists() {
            return Ok(candidate);
        }
    }
    Err(format!("theme '{}' not found", identifier))
}

#[tauri::command]
fn delete_theme(app_handle: tauri::AppHandle, identifier: String) -> Result<(), String> {
    if bundled_theme_locked(&identifier) {
        return Err(format!("theme '{}' is locked and cannot be deleted", identifier));
    }
    let path = theme_file_path(&app_handle, &identifier)?;
    let dir = path.parent().ok_or("theme has no parent directory")?;
    fs::remove_dir_all(dir).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn rename_theme(app_handle: tauri::AppHandle, identifier: String, new_name: String, new_author: String) -> Result<String, String> {
    if bundled_theme_locked(&identifier) {
        return Err(format!("theme '{}' is locked and cannot be renamed", identifier));
    }
    
    let old_path = theme_file_path(&app_handle, &identifier)?;
    let old_dir = old_path.parent().ok_or("theme has no parent directory")?.to_path_buf();
    let type_dir = old_dir.parent().ok_or("theme type directory not found")?;
    
    let slugify = |s: &str| -> String {
        s.trim()
            .chars()
            .map(|c| if c.is_alphanumeric() { c.to_ascii_lowercase() } else { '-' })
            .collect::<String>()
            .split('-')
            .filter(|part| !part.is_empty())
            .collect::<Vec<_>>()
            .join("-")
    };
    
    let author_slug = slugify(&new_author);
    let name_slug = slugify(&new_name);
    
    let new_folder_name = if author_slug.is_empty() {
        name_slug.clone()
    } else {
        format!("{}.{}", author_slug, name_slug)
    };
    
    let new_identifier = new_folder_name.clone();
    let new_dir = type_dir.join(&new_folder_name);
    
    if new_dir.exists() && new_dir != old_dir {
        return Err(format!("theme '{}' already exists", new_identifier));
    }
    
    let theme_contents = fs::read_to_string(&old_path).map_err(|e| e.to_string())?;
    let stripped = strip_jsonc_comments(&theme_contents).map_err(|e| e.to_string())?;
    let mut theme: serde_json::Value = serde_json::from_str(&stripped).map_err(|e| e.to_string())?;
    
    if let Some(obj) = theme.as_object_mut() {
        obj.insert("name".to_string(), serde_json::Value::String(new_name.trim().to_string()));
        obj.insert("author".to_string(), serde_json::Value::String(new_author.trim().to_string()));
        obj.insert("identifier".to_string(), serde_json::Value::String(new_identifier.clone()));
    }
    
    let new_contents = serde_json::to_string_pretty(&theme).map_err(|e| e.to_string())?;
    
    if new_dir != old_dir {
        fs::create_dir_all(&new_dir).map_err(|e| e.to_string())?;
        let new_path = new_dir.join("theme.jsonc");
        fs::write(&new_path, new_contents).map_err(|e| e.to_string())?;
        fs::remove_dir_all(&old_dir).map_err(|e| e.to_string())?;
    } else {
        fs::write(&old_path, new_contents).map_err(|e| e.to_string())?;
    }
    
    let ui_config = ui_config_path(&app_handle).map_err(|e| e.to_string())?;
    if ui_config.exists() {
        if let Ok(raw) = fs::read_to_string(&ui_config) {
            if let Ok(stripped) = strip_jsonc_comments(&raw) {
                if let Ok(mut config) = serde_json::from_str::<serde_json::Value>(&stripped) {
                    if let Some(obj) = config.as_object_mut() {
                        if let Some(active_theme) = obj.get("activeTheme").and_then(|v| v.as_str()) {
                            if active_theme == identifier {
                                obj.insert("activeTheme".to_string(), serde_json::Value::String(new_identifier.clone()));
                                if let Ok(updated) = serde_json::to_string_pretty(&config) {
                                    let _ = fs::write(&ui_config, updated);
                                }
                            }
                        }
                    }
                }
            }
        }
    }
    
    Ok(new_identifier)
}

#[tauri::command]
fn save_theme(app_handle: tauri::AppHandle, identifier: String, contents: String) -> Result<(), String> {
    if bundled_theme_locked(&identifier) {
        return Err(format!("theme '{}' is locked and cannot be edited", identifier));
    }
    let path = theme_file_path(&app_handle, &identifier)?;
    fs::write(&path, contents).map_err(|e| e.to_string())?;
    Ok(())
}

const safeCssFunctions: &[&str] = &[
    "linear-gradient",
    "radial-gradient",
    "conic-gradient",
    "repeating-linear-gradient",
    "repeating-radial-gradient",
    "repeating-conic-gradient",
    "rgb",
    "rgba",
    "hsl",
    "hsla",
    "hwb",
    "lab",
    "lch",
    "oklab",
    "oklch",
    "color",
    "color-mix",
    "calc",
    "cubic-bezier",
    "var",
];

fn safe_css_key(key: &str) -> bool {
    !key.is_empty()
        && key.len() <= 64
        && key.chars().all(|character| character.is_ascii_alphanumeric() || character == '-' || character == '_')
}

fn safe_css_value(value: &str) -> bool {
    if value.len() > 1024 || !value.is_ascii() {
        return false;
    }
    if value.chars().any(|character| {
        (character.is_ascii_control() && !character.is_ascii_whitespace()) || ";{}\\\"'<>@`".contains(character)
    }) {
        return false;
    }
    let lower = value.to_ascii_lowercase();
    if lower.contains("//") || lower.contains("/*") || lower.contains("*/") {
        return false;
    }
    let mut from = 0;
    while let Some(offset) = lower[from..].find('(') {
        let open = from + offset;
        let start = lower[..open]
            .rfind(|character: char| !(character.is_ascii_alphanumeric() || character == '-'))
            .map_or(0, |index| index + 1);
        let name = &lower[start..open];
        if !safeCssFunctions.iter().any(|allowed| *allowed == name) {
            return false;
        }
        from = open + 1;
    }
    true
}

fn validate_theme_table(value: Option<&serde_json::Value>, path: &str) -> Result<(), String> {
    let Some(value) = value else {
        return Ok(());
    };
    let table = value.as_object().ok_or_else(|| format!("{path} must be an object"))?;
    for (key, entry) in table {
        if !safe_css_key(key) || !entry.as_str().is_some_and(safe_css_value) {
            return Err(format!("{path}.{key} has a value that is not allowed"));
        }
    }
    Ok(())
}

fn validate_theme_components(value: &serde_json::Value, path: &str) -> Result<(), String> {
    match value {
        serde_json::Value::String(text) if safe_css_value(text) => Ok(()),
        serde_json::Value::Object(table) => {
            for (key, entry) in table {
                if path == "components" && key == "styles" {
                    validate_component_styles(entry)?;
                } else {
                    validate_theme_components(entry, &format!("{path}.{key}"))?;
                }
            }
            Ok(())
        }
        serde_json::Value::Number(_) | serde_json::Value::Bool(_) | serde_json::Value::Null => Ok(()),
        _ => Err(format!("{path} has a value that is not allowed")),
    }
}

fn safe_class_name(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 200
        && name.is_ascii()
        && !name.chars().any(|character| {
            character.is_ascii_control() || character.is_whitespace() || ";{}\\\"'<>`".contains(character)
        })
}

fn validate_style_scalars(value: &serde_json::Value, path: &str) -> Result<(), String> {
    let table = value.as_object().ok_or_else(|| format!("{path} must be an object"))?;
    for (key, entry) in table {
        let allowed = safe_css_key(key)
            && match entry {
                serde_json::Value::String(text) => safe_css_value(text),
                serde_json::Value::Number(_) => true,
                _ => false,
            };
        if !allowed {
            return Err(format!("{path}.{key} has a value that is not allowed"));
        }
    }
    Ok(())
}

fn validate_component_styles(value: &serde_json::Value) -> Result<(), String> {
    let list = value.as_array().ok_or("components.styles must be an array")?;
    if list.len() > 512 {
        return Err("components.styles has too many entries".into());
    }
    for (index, item) in list.iter().enumerate() {
        let path = format!("components.styles[{index}]");
        let item = item.as_object().ok_or_else(|| format!("{path} must be an object"))?;
        let tag_ok = item
            .get("tag")
            .and_then(|tag| tag.as_str())
            .is_some_and(|tag| safe_css_key(tag) && tag.starts_with(|character: char| character.is_ascii_lowercase()));
        if !tag_ok {
            return Err(format!("{path}.tag has a value that is not allowed"));
        }
        let classes_ok = item
            .get("classes")
            .and_then(|classes| classes.as_array())
            .is_some_and(|classes| {
                !classes.is_empty() && classes.len() <= 64 && classes.iter().all(|name| name.as_str().is_some_and(safe_class_name))
            });
        if !classes_ok {
            return Err(format!("{path}.classes has a value that is not allowed"));
        }
        validate_theme_table(item.get("props"), &format!("{path}.props"))?;
        if let Some(states) = item.get("states") {
            let states = states.as_object().ok_or_else(|| format!("{path}.states must be an object"))?;
            for (kind, state) in states {
                if !safe_css_key(kind) {
                    return Err(format!("{path}.states.{kind} has a value that is not allowed"));
                }
                validate_style_scalars(state, &format!("{path}.states.{kind}"))?;
            }
        }
        if let Some(base) = item.get("base") {
            validate_style_scalars(base, &format!("{path}.base"))?;
        }
    }
    Ok(())
}

fn validate_theme_values(theme: &serde_json::Value) -> Result<(), String> {
    let root = theme.as_object().ok_or("theme must be a json object")?;
    validate_theme_table(root.get("colors"), "colors")?;
    validate_theme_table(root.get("gradients"), "gradients")?;
    if let Some(overrides) = root.get("overrides") {
        validate_theme_table(overrides.get("colors"), "overrides.colors")?;
        validate_theme_table(overrides.get("gradients"), "overrides.gradients")?;
    }
    if let Some(components) = root.get("components") {
        validate_theme_components(components, "components")?;
    }
    Ok(())
}

#[tauri::command]
fn load_theme(app_handle: tauri::AppHandle, identifier: String) -> Result<String, String> {
    if let Some(raw) = bundled_theme_raw(&identifier) {
        return Ok(raw.to_string());
    }
    let path = theme_file_path(&app_handle, &identifier)?;
    let raw = fs::read_to_string(&path).map_err(|e| e.to_string())?;
    let json = strip_jsonc_comments(&raw)?;
    let theme: serde_json::Value = serde_json::from_str(&json).map_err(|e| format!("invalid theme: {e}"))?;
    validate_theme_values(&theme).map_err(|reason| format!("theme '{identifier}' was blocked: {reason}"))?;
    Ok(raw)
}

#[tauri::command]
fn list_themes(app_handle: tauri::AppHandle) -> Result<Vec<serde_json::Value>, String> {
    let base = app_handle
        .path()
        .document_dir()
        .map_err(|e| e.to_string())?
        .join("Noxium")
        .join("External")
        .join("Themes");
    fs::create_dir_all(&base).map_err(|e| e.to_string())?;
    let mut themes: Vec<serde_json::Value> = Vec::new();
    let mut seen: std::collections::HashSet<String> = std::collections::HashSet::new();

    for dir in BUNDLED_THEMES.dirs() {
        let Some(identifier) = dir.path().file_name().and_then(|n| n.to_str()) else { continue };
        let raw = match dir.get_file(format!("{}/theme.jsonc", identifier)).and_then(|f| f.contents_utf8()) {
            Some(r) => r,
            None => continue,
        };
        let parsed: Option<serde_json::Value> = strip_jsonc_comments(raw).ok()
            .and_then(|json| serde_json::from_str(&json).ok());
        let display_name = parsed.as_ref()
            .and_then(|v| v.get("name").and_then(|n| n.as_str()).map(|s| s.to_string()))
            .unwrap_or_else(|| identifier.to_string());
        let locked = parsed.as_ref()
            .and_then(|v| v.get("author").and_then(|a| a.as_str()))
            .map(|a| a == "noxium")
            .unwrap_or(false);
        let theme_type = parsed.as_ref()
            .and_then(|v| v.get("type").and_then(|t| t.as_str()).map(|s| match s { "light" => "light", "misc" => "misc", _ => "dark" }.to_string()))
            .unwrap_or_else(|| "dark".to_string());
        seen.insert(identifier.to_string());
        themes.push(serde_json::json!({
            "identifier": identifier,
            "name": display_name,
            "type": theme_type,
            "locked": locked
        }));
    }

    let bundled_identifiers = seen.clone();

    for type_folder in ["Dark", "Light", "Misc"] {
        let dir = base.join(type_folder);
        let Ok(entries) = fs::read_dir(&dir) else { continue };
        for entry in entries.flatten() {
            let path = entry.path();
            let theme_file = path.join("theme.jsonc");
            if !path.is_dir() || !theme_file.exists() { continue; }
            let Some(folder_identifier) = path.file_name().and_then(|n| n.to_str()).map(|s| s.to_string()) else { continue };
            if bundled_identifiers.contains(&folder_identifier) { continue; }
            let raw_contents = fs::read_to_string(&theme_file).ok();
            let parsed: Option<serde_json::Value> = raw_contents.as_deref()
                .and_then(|raw| strip_jsonc_comments(raw).ok())
                .and_then(|json| serde_json::from_str(&json).ok());
            let display_name = parsed.as_ref()
                .and_then(|v| v.get("name").and_then(|n| n.as_str()).map(|s| s.to_string()))
                .unwrap_or_else(|| folder_identifier.clone());
            let identifier = if seen.contains(&folder_identifier) {
                let mut n = 2u32;
                loop {
                    let candidate = format!("{}-{}", folder_identifier, n);
                    if !seen.contains(&candidate) { break candidate; }
                    n += 1;
                }
            } else {
                folder_identifier.clone()
            };
            seen.insert(identifier.clone());
            themes.push(serde_json::json!({
                "identifier": identifier,
                "name": display_name,
                "type": type_folder.to_ascii_lowercase(),
                "locked": false
            }));
        }
    }
    themes.sort_by(|a, b| {
        a.get("name").and_then(|v| v.as_str()).unwrap_or("")
            .cmp(b.get("name").and_then(|v| v.as_str()).unwrap_or(""))
    });
    Ok(themes)
}

#[tauri::command]
fn write_external_config(app_handle: tauri::AppHandle, contents: String) -> Result<(), String> {
    let path = external_config_path(&app_handle).map_err(|error| error.to_string())?;
    write_config_file(&path, &contents).map_err(|error| error.to_string())
}

fn write_config_file(path: &std::path::Path, contents: &str) -> std::io::Result<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let temporary_path = path.with_extension("jsonc.tmp");
    fs::write(&temporary_path, contents)?;
    fs::rename(temporary_path, path)
}

fn strip_jsonc_comments(contents: &str) -> Result<String, String> {
    let mut chars = contents.chars().peekable();
    let mut output = String::with_capacity(contents.len());
    let mut in_string = false;
    let mut escaped = false;

    while let Some(character) = chars.next() {
        if in_string {
            output.push(character);
            if escaped {
                escaped = false;
            } else if character == '\\' {
                escaped = true;
            } else if character == '"' {
                in_string = false;
            }
            continue;
        }

        if character == '"' {
            in_string = true;
            output.push(character);
        } else if character == '/' && chars.peek() == Some(&'/') {
            chars.next();
            for comment_character in chars.by_ref() {
                if comment_character == '\n' {
                    output.push('\n');
                    break;
                }
            }
        } else if character == '/' && chars.peek() == Some(&'*') {
            chars.next();
            let mut closed = false;
            while let Some(comment_character) = chars.next() {
                if comment_character == '*' && chars.peek() == Some(&'/') {
                    chars.next();
                    closed = true;
                    break;
                }
                if comment_character == '\n' {
                    output.push('\n');
                }
            }
            if !closed {
                return Err("unterminated config comment".into());
            }
        } else {
            output.push(character);
        }
    }

    let mut chars = output.chars().peekable();
    let mut clean = String::with_capacity(output.len());
    let mut in_string = false;
    let mut escaped = false;
    while let Some(character) = chars.next() {
        if in_string {
            clean.push(character);
            if escaped {
                escaped = false;
            } else if character == '\\' {
                escaped = true;
            } else if character == '"' {
                in_string = false;
            }
        } else if character == '"' {
            in_string = true;
            clean.push(character);
        } else if character == ',' {
            let next = chars.clone().find(|character| !character.is_whitespace());
            if next != Some('}') && next != Some(']') {
                clean.push(character);
            }
        } else {
            clean.push(character);
        }
    }

    Ok(clean)
}

#[tauri::command]
fn update_external_config(
    app_handle: tauri::AppHandle,
    group: String,
    field: String,
    value: serde_json::Value,
) -> Result<(), String> {
    let path = external_config_path(&app_handle).map_err(|error| error.to_string())?;
    let contents = fs::read_to_string(&path).map_err(|error| error.to_string())?;
    let updated = update_config_contents(&contents, &group, &field, value)?;
    write_config_file(&path, &updated).map_err(|error| error.to_string())
}

fn update_config_contents(
    contents: &str,
    group: &str,
    field: &str,
    value: serde_json::Value,
) -> Result<String, String> {
    let json = strip_jsonc_comments(contents)?;
    let mut config: serde_json::Value = serde_json::from_str(&json).map_err(|error| error.to_string())?;
    let section = config
        .get_mut(group)
        .and_then(serde_json::Value::as_object_mut)
        .ok_or_else(|| "unknown config group".to_string())?;
    if !section.contains_key(field) {
        const defaultConfig: &str = include_str!("../../../backend/config.jsonc");
        let defaults = strip_jsonc_comments(defaultConfig)?;
        let defaults: serde_json::Value = serde_json::from_str(&defaults).map_err(|error| error.to_string())?;
        if defaults.get(group).and_then(|group| group.get(field)).is_none() {
            return Err("unknown config field".into());
        }
    }
    section.insert(field.to_string(), value);

    serde_json::to_string_pretty(&config).map_err(|error| error.to_string())
}

fn repaired(saved: &serde_json::Value, default: &serde_json::Value) -> Option<serde_json::Value> {
    match default {
        serde_json::Value::Bool(_) if !saved.is_boolean() => Some(
            match saved.as_str().map(|text| text.trim().to_ascii_lowercase()).as_deref() {
                Some("true") => serde_json::Value::Bool(true),
                Some("false") => serde_json::Value::Bool(false),
                _ => default.clone(),
            },
        ),
        serde_json::Value::Number(_) if !saved.is_number() => Some(default.clone()),
        _ => None,
    }
}

fn fill_defaults(saved: &mut serde_json::Value, defaults: &serde_json::Value) -> bool {
    let (Some(saved), Some(defaults)) = (saved.as_object_mut(), defaults.as_object()) else {
        return false;
    };
    let mut changed = false;
    for (name, value) in defaults {
        if let Some(current) = saved.get_mut(name) {
            if value.is_object() {
                changed |= fill_defaults(current, value);
            } else if let Some(fixed) = repaired(current, value) {
                *current = fixed;
                changed = true;
            }
        } else {
            saved.insert(name.clone(), value.clone());
            changed = true;
        }
    }
    changed
}

fn ensure_external_configs(
    app_handle: &tauri::AppHandle,
) -> Result<(), Box<dyn std::error::Error>> {
    const defaultConfig: &str = include_str!("../../../backend/config.jsonc");

    let config_path = external_config_path(app_handle)?;
    let directory = config_path
        .parent()
        .ok_or("config file has no parent directory")?;

    fs::create_dir_all(&directory)?;
    fs::create_dir_all(directory.join("Saved"))?;

    let themes = app_handle.path().document_dir()?.join("Noxium").join("External").join("Themes");
    for folder in ["Dark", "Light", "Misc"] {
        fs::create_dir_all(themes.join(folder))?;
    }

    for dir in BUNDLED_THEMES.dirs() {
        let Some(identifier) = dir.path().file_name().and_then(|n| n.to_str()) else { continue };
        let Some(raw) = dir.get_file(format!("{}/theme.jsonc", identifier)).and_then(|f| f.contents_utf8()) else { continue };
        let type_folder = strip_jsonc_comments(raw).ok()
            .and_then(|json| serde_json::from_str::<serde_json::Value>(&json).ok())
            .and_then(|v| v.get("type").and_then(|t| t.as_str()).map(|s| match s { "light" => "Light", "misc" => "Misc", _ => "Dark" }.to_string()))
            .unwrap_or_else(|| "Dark".to_string());
        let dest = themes.join(&type_folder).join(identifier);
        if !dest.exists() {
            let _ = fs::create_dir_all(&dest);
            let _ = fs::write(dest.join("theme.jsonc"), raw.as_bytes());
        }
    }

    let default_path = directory.join("defaultConfig.jsonc");

    fs::write(&default_path, defaultConfig)?;
    if !config_path.exists() {
        fs::write(&config_path, defaultConfig)?;
    } else {
        let saved = fs::read_to_string(&config_path)?;
        let saved = strip_jsonc_comments(&saved).map_err(std::io::Error::other)?;
        let mut saved: serde_json::Value = serde_json::from_str(&saved)?;
        let defaults = strip_jsonc_comments(defaultConfig).map_err(std::io::Error::other)?;
        let defaults: serde_json::Value = serde_json::from_str(&defaults)?;
        let mut changed = false;
        if let Some(chams) = saved.get_mut("chams").and_then(serde_json::Value::as_object_mut) {
            if let Some(old) = chams.remove("color_index") {
                let colors = ["Red", "Green", "Yellow", "Blue", "Pink", "Cyan", "Normal"];
                if let Some(color) = old.as_u64().and_then(|index| colors.get(index as usize)) {
                    chams.entry("color").or_insert_with(|| (*color).into());
                }
                changed = true;
            }
        }
        if let Some(esp) = saved.get_mut("esp").and_then(serde_json::Value::as_object_mut) {
            if let Some(limit) = esp.remove("distance_limit") {
                esp.entry("distance_limit_max").or_insert(limit);
                changed = true;
            }
        }
        changed |= fill_defaults(&mut saved, &defaults);
        if changed {
            write_config_file(&config_path, &serde_json::to_string_pretty(&saved)?)?;
        }
    }

    let layout_config_path = directory.join("layoutConfig.jsonc");
    if layout_config_path.exists() {
        let ui_config_path = directory.join("uiConfig.jsonc");
        let migrated: Option<serde_json::Value> = fs::read_to_string(&layout_config_path).ok()
            .and_then(|raw| strip_jsonc_comments(&raw).ok())
            .and_then(|json| serde_json::from_str::<serde_json::Value>(&json).ok());
        if let Some(mut src) = migrated {
            if let Some(obj) = src.as_object_mut() {
                obj.remove("theme");
            }
            let existing: serde_json::Value = fs::read_to_string(&ui_config_path).ok()
                .and_then(|raw| strip_jsonc_comments(&raw).ok())
                .and_then(|json| serde_json::from_str(&json).ok())
                .unwrap_or_else(|| serde_json::json!({}));
            let mut merged = existing;
            if let (Some(dst), Some(additions)) = (merged.as_object_mut(), src.as_object()) {
                for (k, v) in additions {
                    dst.entry(k).or_insert_with(|| v.clone());
                }
            }
            let _ = write_config_file(&ui_config_path, &serde_json::to_string_pretty(&merged).unwrap_or_default());
        }
        let _ = fs::remove_file(&layout_config_path);
    }

    let ui_config_path = directory.join("uiConfig.jsonc");
    if !ui_config_path.exists() {
        let default_ui = serde_json::json!({ "__settings": { "activeTheme": "noxium-dark" } });
        let _ = write_config_file(&ui_config_path, &serde_json::to_string_pretty(&default_ui).unwrap_or_default());
    }

    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            set_hit_rects,
            set_mouse_capture,
            set_pointer,
            set_text_input,
            api_request,
            watch_backend,
            read_external_config,
            external_config_directory,
            noxium_directory,
            request_permissions,
            write_external_config,
            save_config,
            check_config,
            saved_config_names,
            read_saved_config,
            overwrite_saved_config,
            delete_saved_config,
            update_external_config,
            read_ui_config,
            write_ui_config,
            save_theme,
            load_theme,
            list_themes,
            create_theme,
            delete_theme,
            rename_theme
        ])
        .setup(|setupApp| {
            ensure_external_configs(setupApp.handle())?;
            #[cfg(target_os = "macos")]
            if let Err(error) = start_backend() {
                eprintln!("backend launch failed: {error}");
            }
            let window = setupApp.get_webview_window("main").unwrap();
            let _ = app.set(setupApp.handle().clone());
            tray::setup(setupApp)?;
            #[cfg(target_os = "macos")]
            {
                setupApp.set_activation_policy(tauri::ActivationPolicy::Accessory);
                if let Ok(nsWindow) = window.ns_window() {
                    unsafe { makeOverlay(nsWindow) };
                }
                unsafe {
                    requestPermissions();
                    startAltTap(onLeftAlt);
                }
                followRoblox(window.clone());
                watchMouse(window.clone());
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|_, event| {
            #[cfg(target_os = "macos")]
            if matches!(event, tauri::RunEvent::Exit) {
                stop_backend();
            }
        });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn updates_jsonc_feature_setting() {
        let defaults = include_str!("../../../backend/config.jsonc");
        let updated =
            update_config_contents(defaults, "walkspeed", "enabled", true.into()).unwrap();
        let parsed = serde_json::from_str::<serde_json::Value>(&updated).unwrap();

        assert_eq!(parsed["walkspeed"]["enabled"], true);
    }

    #[test]
    fn repairs_wrongly_typed_saved_values() {
        let defaults = serde_json::json!({ "triggerbot": { "wallcheck": true, "delay": 1, "toggle": "F3" } });
        let mut saved = serde_json::json!({ "triggerbot": { "wallcheck": "false", "delay": "fast", "toggle": -1 } });

        assert!(fill_defaults(&mut saved, &defaults));
        assert_eq!(saved["triggerbot"]["wallcheck"], false);
        assert_eq!(saved["triggerbot"]["delay"], 1);
        assert_eq!(saved["triggerbot"]["toggle"], -1);
        assert!(!fill_defaults(&mut saved, &defaults));
    }

    #[test]
    fn rejects_configs_that_are_not_json_objects() {
        assert!(validate_config_contents("{ \"esp\": { \"enabled\": true, } }").is_ok());
        assert!(validate_config_contents("[1, 2]").is_err());
        assert!(validate_config_contents("not json").is_err());
    }

    #[test]
    fn blocks_external_and_injected_css_in_themes() {
        assert!(safe_css_value("linear-gradient(360deg, #0C0C0C 0%, #1F1F1F 100%)"));
        assert!(safe_css_value("rgb(0 0 0 / 50%)"));
        assert!(safe_css_value("#3e3e3e52"));
        assert!(!safe_css_value("url(https://example.com/a.png)"));
        assert!(!safe_css_value("linear-gradient(red, blue), url(x)"));
        assert!(!safe_css_value("red; } @import url(x)"));
        assert!(!safe_css_value("image-set(\"a.png\" 1x)"));
        assert!(!safe_css_value("red /* x */"));
        let theme = serde_json::json!({ "colors": { "accent": "url(https://example.com)" } });
        assert!(validate_theme_values(&theme).is_err());
        let theme = serde_json::json!({ "colors": { "accent": "#2349b8" }, "components": { "background": { "border": "linear-gradient(red, blue)" } } });
        assert!(validate_theme_values(&theme).is_ok());
    }

    #[test]
    fn accepts_component_styles_and_blocks_injected_ones() {
        let good = serde_json::json!({ "components": { "styles": [{
            "tag": "span",
            "classes": ["text-xs", "text-text-white/60", "w-[calc(100%-2px)]"],
            "props": { "color": "#ff0000", "transition": "all 300ms cubic-bezier(0.25, 0.1, 0.25, 1) 0ms" },
            "states": { "hover": { "bg": "linear-gradient(180deg, #fff 0%, #000 100%)", "scale": 1.05 } },
            "base": { "fill": "rgba(0, 0, 0, 0)", "borderWidth": 2 }
        }] } });
        assert!(validate_theme_values(&good).is_ok());
        let bad_prop = serde_json::json!({ "components": { "styles": [{ "tag": "span", "classes": ["a"], "props": { "color": "url(x)" } }] } });
        assert!(validate_theme_values(&bad_prop).is_err());
        let bad_class = serde_json::json!({ "components": { "styles": [{ "tag": "span", "classes": ["a{}"], "props": { "color": "red" } }] } });
        assert!(validate_theme_values(&bad_class).is_err());
        let bad_tag = serde_json::json!({ "components": { "styles": [{ "tag": "span}", "classes": ["a"], "props": { "color": "red" } }] } });
        assert!(validate_theme_values(&bad_tag).is_err());
    }

    #[test]
    fn writes_config_when_parent_directory_is_missing() {
        let unique = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let directory = std::env::temp_dir().join(format!("noxium-config-test-{unique}"));
        let path = directory.join("Noxium/External/Configs/config.jsonc");

        write_config_file(&path, "first").unwrap();
        assert_eq!(fs::read_to_string(&path).unwrap(), "first");
        write_config_file(&path, "second").unwrap();
        assert_eq!(fs::read_to_string(&path).unwrap(), "second");

        fs::remove_dir_all(directory).unwrap();
    }
}
