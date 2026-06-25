# SkybridgeFlightMonitorCpp 干净版覆盖补丁

这版会直接覆盖 C++ 监控端源码，避免继续在旧的损坏文件上修。

## SimConnect 文件位置

请保持：

```text
desktop-client/SkybridgeFlightMonitorCpp/external/SimConnect/include/SimConnect.h
desktop-client/SkybridgeFlightMonitorCpp/external/SimConnect/lib/SimConnect.lib
desktop-client/SkybridgeFlightMonitorCpp/external/SimConnect/bin/SimConnect.dll
```

## 构建

```powershell
cd desktop-client\SkybridgeFlightMonitorCpp
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass -Force
.\scripts\build.ps1
```

## 运行

```powershell
.\scripts\run.ps1
```

运行前请先启动 MSFS 2024 并进入飞机座舱。

## 这版修复的点

1. `SimConnectClient.h` 中强制先包含 `Windows.h`。
2. 在包含 `SimConnect.h` 前防御性定义 `SIMCONNECTAPI`，解决 `SimConnect_MenuAddSubItem` 等函数前缺少返回类型的问题。
3. 所有源码以 UTF-8 保存，并在 CMake 中加入 `/utf-8`。
4. 修复 `main.cpp` 中可能出现的字符串换行损坏问题。
5. `build.ps1` 每次删除旧 build，避免 CMake 缓存旧路径。
