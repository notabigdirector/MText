@echo off
setlocal
chcp 65001 >nul
pushd "%~dp0" || goto failed
set "entered=1"

if not defined MTEXT_RUST_ROOT set "MTEXT_RUST_ROOT=D:\Rust"
if not exist "%MTEXT_RUST_ROOT%\cargo\bin\cargo.exe" (
    echo 找不到 "%MTEXT_RUST_ROOT%\cargo\bin\cargo.exe"，请检查 Rust 安装目录或设置 MTEXT_RUST_ROOT。
    goto failed
)
if not exist "node_modules\" (
    echo 正在安装前端依赖...
    call npm.cmd ci
    if errorlevel 1 goto failed
)

echo 正在编译 MText 发布版，请先关闭正在运行的发布版。
call npm.cmd run pack
if errorlevel 1 goto failed
echo.
echo 编译成功，程序已生成到 "%CD%\release\MText-Rust\MText.exe"
set "result=0"
goto finish

:failed
echo.
echo 编译失败，请查看上方的错误信息。
set "result=1"

:finish
if defined entered popd
echo 按任意键结束...
pause >nul
exit /b %result%
