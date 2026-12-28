use encoding_rs::{Encoding, BIG5, GB18030, GBK, WINDOWS_1252};
use serde::{Deserialize, Serialize};

#[derive(Default, Deserialize, Serialize)]
pub struct Settings {
    pub encoding: Option<String>,
    pub bom: Option<bool>,
    pub eol: Option<String>,
    pub mixed: Option<Vec<String>>,
}

const MARKS: [(&str, &[u8]); 3] = [
    ("UTF-8", b"\xef\xbb\xbf"),
    ("UTF-16LE", b"\xff\xfe"),
    ("UTF-16BE", b"\xfe\xff"),
];
const BINARY: &str = "疑似二进制文件，无法作为文本打开";

// 限制可用编码，避免不认识的标签退回默认编码。
fn legacy(name: &str) -> Option<&'static Encoding> {
    match name {
        "GBK" => Some(GBK),
        "GB18030" => Some(GB18030),
        "Big5" => Some(BIG5),
        "Windows-1252" => Some(WINDOWS_1252),
        _ => None,
    }
}

// 单独处理 UTF-16，避免编码库将其输出为 UTF-8。
fn bytes(text: &str, name: &str) -> Option<Vec<u8>> {
    match name {
        "UTF-8" => Some(text.as_bytes().to_vec()),
        "UTF-16LE" => Some(text.encode_utf16().flat_map(u16::to_le_bytes).collect()),
        "UTF-16BE" => Some(text.encode_utf16().flat_map(u16::to_be_bytes).collect()),
        _ => {
            let (data, _, errors) = legacy(name)?.encode(text);
            (!errors).then(|| data.into_owned())
        }
    }
}

// 只接受没有替换字符且可还原为原始字节的解码结果。
fn candidate(data: &[u8], name: &str) -> Option<String> {
    match name {
        "UTF-8" => String::from_utf8(data.to_vec()).ok(),
        "UTF-16LE" | "UTF-16BE" if data.len() % 2 == 0 => {
            let units = data.chunks_exact(2).map(|p| {
                if name == "UTF-16LE" {
                    u16::from_le_bytes([p[0], p[1]])
                } else {
                    u16::from_be_bytes([p[0], p[1]])
                }
            });
            char::decode_utf16(units).collect::<Result<_, _>>().ok()
        }
        _ => {
            let text = legacy(name)?.decode_without_bom_handling_and_without_replacement(data)?;
            (bytes(&text, name)? == data).then(|| text.into_owned())
        }
    }
}

// 简繁编码均有效时，优先选择常用汉字较多的结果。
fn score(text: &str) -> i32 {
    let common = "的一是不了在人有我他这這个個们們中来來上大为為和国國地到以说說时時要就出会會可也你对對生能而子那得于於着著下自之年过過发發后後作里裡用道行所然家种種事成方多去法学學经經好小心前面天日文字符简簡繁体體测试測試注释註釋编码編碼档檔案件数据數據配设設置输入輸開开关關名称稱值目录錄，。；、：！？";
    text.chars()
        .take(32768)
        .map(|c| {
            if common.contains(c) {
                1
            } else if matches!(c as u32, 0x3040..=0x30ff | 0xe000..=0xf8ff) {
                -1
            } else {
                0
            }
        })
        .sum()
}

// 根据零字节位置检测无标记 UTF-16，再尝试 UTF-8 和旧编码。
fn detect(data: &[u8]) -> Result<&'static str, String> {
    if data.contains(&0) {
        let mut zeros = [0usize; 2];
        for (i, b) in data.iter().take(8192).enumerate() {
            if *b == 0 {
                zeros[i % 2] += 1;
            }
        }
        let high = zeros[0].max(zeros[1]);
        if data.len() % 2 == 0
            && high * 10 >= data.len().min(8192)
            && zeros[0].min(zeros[1]) * 5 <= high
        {
            return Ok(if zeros[1] > zeros[0] {
                "UTF-16LE"
            } else {
                "UTF-16BE"
            });
        }
        return Err(BINARY.into());
    }
    if std::str::from_utf8(data).is_ok() {
        return Ok("UTF-8");
    }
    let big = candidate(data, "Big5");
    if let Some(gb) = candidate(data, "GBK") {
        if big.is_some_and(|b| score(&b) > score(&gb)) {
            return Ok("Big5");
        }
        return Ok("GBK");
    }
    if candidate(data, "GB18030").is_some() {
        return Ok("GB18030");
    }
    Ok(if big.is_some() {
        "Big5"
    } else {
        "Windows-1252"
    })
}

// 编辑器统一使用 LF，另存原文中每处换行的实际形式。
pub fn decode(input: &[u8], requested: Option<&str>) -> Result<(String, Settings), String> {
    if input.len() >= 4
        && matches!(
            u32::from_be_bytes(input[..4].try_into().unwrap()),
            0x89504e47
                | 0x504b0304
                | 0x7f454c46
                | 0x25504446
                | 0xffd8ffdb
                | 0xffd8ffe0
                | 0xffd8ffe1
                | 0x47494638
                | 0xd0cf11e0
        )
    {
        return Err(BINARY.into());
    }
    let mark = MARKS.into_iter().find(|(_, m)| input.starts_with(m));
    let (data, name) = match mark {
        Some((n, m)) if requested.is_none_or(|r| r == n) => (&input[m.len()..], n),
        Some(_) => return Err("编码与文件标记不符".into()),
        None => (
            input,
            match requested {
                Some(n) => n,
                None => detect(input)?,
            },
        ),
    };
    let text = candidate(data, name).ok_or("无法按所选编码无损读取")?;
    if text.contains('\0')
        || text
            .bytes()
            .filter(|b| matches!(b,1..=6|14..=26|28..=31))
            .count()
            * 50
            > text.chars().count()
    {
        return Err(BINARY.into());
    }
    let mut ends = Vec::new();
    let mut iter = text.bytes().peekable();
    while let Some(b) = iter.next() {
        match b {
            b'\r' if iter.next_if_eq(&b'\n').is_some() => ends.push("\r\n"),
            b'\r' => ends.push("\r"),
            b'\n' => ends.push("\n"),
            _ => {}
        }
    }
    let first = ends.first().copied().unwrap_or("\r\n");
    let mixed = ends
        .iter()
        .any(|&e| e != first)
        .then(|| ends.into_iter().map(String::from).collect());
    Ok((
        text.replace("\r\n", "\n").replace('\r', "\n"),
        Settings {
            encoding: Some(name.into()),
            bom: Some(mark.is_some()),
            eol: Some(first.into()),
            mixed,
        },
    ))
}

// 按行复原换行并反向校验，旧编码无法表示新增字符时中止保存。
pub fn encode(md: &str, settings: &Settings) -> Result<Vec<u8>, String> {
    let name = settings.encoding.as_deref().unwrap_or("UTF-8");
    let eol = settings.eol.as_deref().unwrap_or("\n");
    let mut text = String::new();
    for (i, line) in md
        .replace("\r\n", "\n")
        .replace('\r', "\n")
        .split('\n')
        .enumerate()
    {
        if i > 0 {
            text.push_str(
                settings
                    .mixed
                    .as_ref()
                    .and_then(|m| m.get(i - 1))
                    .map_or(eol, String::as_str),
            );
        }
        text.push_str(line);
    }
    let error = "当前编码无法保存部分字符，请另存为 UTF-8";
    let mut data = bytes(&text, name).ok_or(error)?;
    if candidate(&data, name).as_deref() != Some(&text) {
        return Err(error.into());
    }
    if settings.bom == Some(true) {
        if let Some((_, mark)) = MARKS.into_iter().find(|(n, _)| *n == name) {
            data.splice(..0, mark.iter().copied());
        }
    }
    Ok(data)
}

#[cfg(test)]
mod tests {
    use super::*;

    // 检查自动检测、原始字节、混合换行及不可表示字符。
    #[test]
    fn round_trip() {
        for (name, sample) in [
            ("GBK", "中文注释"),
            ("Big5", "繁體中文測試"),
            ("GB18030", "中文𠀀"),
            ("UTF-8", "你好"),
            ("UTF-16BE", "中文"),
            ("UTF-16LE", "中文"),
            ("Windows-1252", "café"),
        ] {
            let input = format!("{sample}\r\nline\nend\r");
            let raw = bytes(&input, name).unwrap();
            let (md, settings) = decode(&raw, None).unwrap();
            assert_eq!(settings.encoding.as_deref(), Some(name));
            assert_eq!(encode(&md, &settings).unwrap(), raw);
        }
        for (name, mark) in MARKS {
            let raw = [mark, &bytes("测试", name).unwrap()].concat();
            let (md, settings) = decode(&raw, None).unwrap();
            assert_eq!(encode(&md, &settings).unwrap(), raw);
        }
        assert!(bytes("😀", "GBK").is_none());
        assert!(decode(&[0; 6], None).is_err());
        assert!(decode(b"%PDF", None).is_err());
    }
}
