# SkybridgeFlightMonitorCpp：VS Code + C++ + SimConnect 真实监控端

这是替代之前 WPF/dotnet/Mock 方案的 C++ SimConnect 客户端。  
它不依赖 dotnet，不包含 Mock 模式，直接通过 SimConnect 连接 MSFS 2024。

## 1. 你需要准备什么

### 必须安装

1. Visual Studio Build Tools 2022 或 Visual Studio 2022  
   安装时必须勾选：
   - 使用 C++ 的桌面开发 / Desktop development with C++
   - MSVC v143 x64/x86 build tools
   - Windows 10/11 SDK
   - CMake tools for Windows

2. VS Code 扩展：
   - C/C++
   - CMake Tools，推荐但不是必须

3. MSFS 2024 已安装并能启动。

## 2. SimConnect 库文件放置位置

请把你从 SDK 复制出来的文件放成下面这个结构：

```text
desktop-client/SkybridgeFlightMonitorCpp/
  vendor/
    SimConnect/
      include/
        SimConnect.h
      lib/
        SimConnect.lib
      bin/
        SimConnect.dll
```

如果你的 SDK 里还有其他 DLL，也可以一起放进：

```text
vendor/SimConnect/bin/
```

CMake 构建后会自动把 `SimConnect.dll` 复制到 exe 输出目录旁边。

## 3. 在 VS Code 中构建运行

从项目根目录打开 VS Code 后，打开终端：

```powershell
cd desktop-client\SkybridgeFlightMonitorCpp
.\scripts\build.ps1
.\scripts\run.ps1
```

如果你用 VS Code 的按钮：

1. `Ctrl + Shift + P`
2. 输入 `Tasks: Run Task`
3. 选择 `Skybridge C++ SimConnect: Build`
4. 再选择 `Skybridge C++ SimConnect: Run`

## 4. 第一次运行时要注意

1. 先启动 MSFS 2024。
2. 进入飞机座舱或至少加载到飞行场景。
3. 再运行本程序。
4. 如果连接成功，窗口/终端会打印：
   - MSFS TITLE
   - ATC TYPE
   - ATC MODEL
   - 经纬度、高度、地速、襟翼、发动机状态等
5. 飞行记录写入：
   ```text
   desktop-client/SkybridgeFlightMonitorCpp/flight-records/<sessionId>/
   ```

## 5. 常见错误

### 找不到 cl.exe

说明没有安装 Visual Studio Build Tools，或没有进入开发者环境。  
先安装 Build Tools 2022，并勾选“使用 C++ 的桌面开发”。

### 找不到 SimConnect.h

检查：

```text
vendor/SimConnect/include/SimConnect.h
```

是否存在。

### 找不到 SimConnect.lib

检查：

```text
vendor/SimConnect/lib/SimConnect.lib
```

是否存在。

### 运行时报 SimConnect.dll 缺失

检查：

```text
vendor/SimConnect/bin/SimConnect.dll
```

是否存在。  
也可以手动复制到：

```text
build\Debug\SimConnect.dll
build\Release\SimConnect.dll
```

### 连接失败

确认：

1. MSFS 2024 已启动。
2. 已经加载进飞行场景。
3. 程序和 MSFS 在同一台 Windows 电脑上运行。
4. SimConnect.dll 版本来自 MSFS 2024 SDK。

## 6. 后续接服务器

当前版本先保证“真实 SimConnect 能跑通”。  
下一步再把：

```text
src/LocalRecorder.cpp
```

里生成的本地 `samples.jsonl/events.jsonl/summary.json` 上传到你现有 Node/Express 后端。
