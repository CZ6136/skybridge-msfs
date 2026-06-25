# SkybridgeFlightMonitorCpp：Windows C++ SimConnect 监控客户端

这是 Skybridge MSFS 的 Windows 原生 C++ SimConnect 监控客户端。它用于连接 Microsoft Flight Simulator，采集飞行遥测数据，并配合网页端签派信息上传飞行记录。

## 1. 依赖

需要：

- Windows
- Microsoft Flight Simulator 2024；MSFS 2020 尚未完成完整测试
- Visual Studio 2022 或 Build Tools 2022
- CMake
- MSFS SDK 中的 SimConnect 文件

## 2. SimConnect 文件必须放哪里

本项目使用的路径是：

```text
desktop-client/SkybridgeFlightMonitorCpp/external/SimConnect/
```

请把 3 个 SDK 文件分别放入：

```text
desktop-client/SkybridgeFlightMonitorCpp/external/SimConnect/include/SimConnect.h
desktop-client/SkybridgeFlightMonitorCpp/external/SimConnect/lib/SimConnect.lib
desktop-client/SkybridgeFlightMonitorCpp/external/SimConnect/bin/SimConnect.dll
```

对应关系：

| 文件 | 目标目录 |
|---|---|
| `SimConnect.h` | `external/SimConnect/include/` |
| `SimConnect.lib` | `external/SimConnect/lib/` |
| `SimConnect.dll` | `external/SimConnect/bin/` |

请以 `external/SimConnect` 为准。

这些文件属于 Microsoft Flight Simulator SDK，本开源仓库不分发。

## 3. 检查文件

```powershell
cd desktop-client\SkybridgeFlightMonitorCpp
.\check-simconnect-files.ps1
```

或者：

```powershell
Test-Path .\external\SimConnect\include\SimConnect.h
Test-Path .\external\SimConnect\lib\SimConnect.lib
Test-Path .\external\SimConnect\bin\SimConnect.dll
```

三个结果都应该是 `True`。

## 4. 构建

```powershell
cd desktop-client\SkybridgeFlightMonitorCpp
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass -Force
.\scripts\build.ps1
```

构建脚本会使用：

```text
external/SimConnect/include/SimConnect.h
external/SimConnect/lib/SimConnect.lib
external/SimConnect/bin/SimConnect.dll
```

其中 `SimConnect.dll` 会在构建后复制到 `build\Debug\SimConnect.dll`。

## 5. 运行

```powershell
.\scripts\run.ps1
```

运行前请先启动 MSFS 并进入飞机座舱或飞行场景。

## 6. 使用流程

1. 在网页端领取签派。
2. 在“我的签派”中复制监控登录信息。
3. 打开客户端。
4. 点击 Import Clipboard。
5. 点击 Connect SimConnect。
6. 点击 Start Flight。
7. 飞行结束后点击 End & Upload。
