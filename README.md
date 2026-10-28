# Skybridge MSFS

![License: GPL v3](https://img.shields.io/badge/License-GPLv3-blue.svg)

[简体中文](#简体中文) · [English](#english)

## 简体中文

Skybridge MSFS 是一个面向模拟飞行社区的开源运行平台，目标是把网页端排班/签派、机队管理、实时监控、Windows SimConnect 采集客户端、飞行评分和管理员复核连成一套完整流程。项目主要围绕 Microsoft Flight Simulator 2024 开发，同时按 SimConnect 思路尽量兼容 Microsoft Flight Simulator 2020。

> 当前状态：**MVP / Stage 8 代码整理版**。适合二次开发、内测和小规模社区试运行；正式公开服务前请务必完成安全配置、QQ 登录审核、备份策略、权限收敛和部署复查。

### AI 使用声明与开发分工

本项目的**源代码、构建脚本及构建配置**均由 **OpenAI ChatGPT 5.5 Thinking（GPT-5.5 Thinking）** 于 **2026 年 6 月**根据项目负责人的需求与反馈生成。

项目负责人负责**顶层设计和质量把关**，包括：描述项目需求及系统预期运行方式；搜寻、阅读和整理相关技术文档与 API；发现和定位错误、分析问题并思考解决方案；对生成结果进行检查、测试和验收。

因此，本项目采用**人工主导设计与验收、AI 负责具体代码实现和构建工作的开发方式**。上述声明用于如实披露开发过程，不代表项目已经通过独立安全审计或具备生产级可靠性。

### 许可

本项目使用 **GNU General Public License v3.0（GPLv3）** 开源。

完整许可证文本见：

```text
LICENSE
```

简要说明：

- 你可以使用、研究、修改和分发本项目。
- 如果你分发修改版或基于本项目的衍生作品，通常也需要继续使用 GPLv3，并提供相应源码。
- 请保留原始版权和许可证声明。
- 本 README 只是说明，正式法律条款以 `LICENSE` 文件为准。

### 已有能力

- 账号与准入：QQ Connect 登录入口、本地开发登录、邀请码、成员申请、管理员审核、管理员二次登录。
- 用户资料：昵称、头像、QQ 号、部门/小组、简介、呼号、成员状态、职级、积分、飞行时长和机型资质。
- 排班与签派：管理员发布单次/周计划排班，成员按机型领取，系统校验资质、当前位置、出发地可用飞机与飞机占用状态。
- 签派开放规则：排班签派在计划起飞时间前 **3 小时** 开放领取；过早领取会被服务端拒绝。过期逻辑由排班的 `cancelAfterMinutes` 控制。
- 航路与 SimBrief：支持公司航路、签派包、本地 OFP、SimBrief OFP 导入和简报刷新；导入时校验起降机场、机型和计划时间误差。
- 机队：机型库、单机注册号、机型别名、MSFS ATC 类型/模型识别规则、机队位置、飞机占用与释放。
- 监控：网页实时地图、Socket.IO 推送、ACARS/SimConnect 位置上报、飞行阶段、End & Upload 上传完整记录。
- Windows 客户端：C++17 + Win32 + SimConnect，支持从网页复制监控登录信息，采样并上传飞行记录。
- 跑道与落地：利用 SimConnect Facilities API 上传机场/跑道几何，并以 `ON ANY RUNWAY` 作为最后保底；支持触地复飞/多次接地记录。
- 评分与复核：自动评分、事故/异常标记、有效时长与积分更新、成员提交异常报告、管理员复核和调整。
- 管理工具：成员管理、成员资质/职级调整、机队 Jumpseat、管理员删除/隐藏飞行记录、排班取消/删除、公司航路调整。

### 已知缺陷与限制

- **MSFS 2020 尚未完成测试**：当前监控客户端按 MSFS 2024 SDK/SimConnect 进行主要验证；MSFS 2020 可能需要检查 SDK 文件路径、Facilities API 行为和个别数据字段。
- **QQ 登录还没有完善到生产级**：代码中有 QQ Connect OAuth 入口和本地开发登录，但真实上线仍需要 QQ 互联网站应用审核、回调域名配置、错误页和账号绑定流程完善。
- **权限模型仍偏 MVP**：已有管理员二次登录和准入审核，但还没有细粒度 RBAC、多租户隔离和完整审计后台。
- **生产部署安全需要二次加固**：默认 `.env.example` 只给示例值；公开部署必须更换数据库密码、管理员密码、API Key、Session 策略和 CORS 白名单。
- **Windows 监控客户端只覆盖 Windows + SimConnect**：暂不支持 macOS/Linux 客户端，也不包含 MSFS SDK 文件；SDK 文件需由开发者或部署者自行复制。
- **构建产物未随仓库提交**：本开源包删除了 `node_modules`、`dist`、运行数据和本地构建目录，部署时需要重新安装依赖并构建。
- **历史运行数据被清空**：为了开源安全，`server/data` 只保留 `.gitkeep`，不会包含原来的测试日志、成员、签派或飞行记录。

### 项目结构

```text
.
├─ server/                                      # Express / TypeScript / Prisma 服务端
├─ web/                                         # React + Vite 网页端
├─ desktop-client/SkybridgeFlightMonitorCpp/    # Windows C++ SimConnect 监控客户端
├─ docs/USER_MANUAL.md                          # 用户使用手册
├─ docs/ADMIN_MANUAL.md                         # 管理员使用手册
├─ docs/OPEN_SOURCE_SANITIZATION_CHECKLIST.md   # 开源脱敏复查清单
├─ scripts/sanitization_scan.py                 # 开源脱敏复查脚本
├─ docker-compose.yml
├─ LICENSE
└─ README.md
```

### 本地开发实装

#### 1. 准备环境

需要：

- Node.js 18.18+
- npm
- PostgreSQL，或使用仓库中的 Docker Compose 启动开发数据库
- Windows 监控客户端另需 Visual Studio 2022 / Build Tools、CMake、MSFS SDK 的 SimConnect 文件

#### 2. 安装依赖

在项目根目录执行：

```bash
npm install --workspaces --include-workspace-root
```

也可以使用锁文件：

```bash
npm ci
```

#### 3. 启动数据库

```bash
npm run db:up
```

默认开发数据库配置通常为：

```text
Host: localhost
Port: 5432
Database: skybridge_msfs
User: skybridge
Password: skybridge_dev_password
```

生产环境必须更换数据库用户名、密码和数据库名。

#### 4. 配置服务端 `.env`

Linux / macOS / Git Bash：

```bash
cp server/.env.example server/.env
```

Windows PowerShell：

```powershell
Copy-Item server\.env.example server\.env
```

重点字段：

| 变量 | 用途 | 示例 |
|---|---|---|
| `PORT` / `HOST` | 服务端监听端口和地址 | `8787` / `0.0.0.0` |
| `CORS_ORIGIN` | 允许访问 API 的前端源 | `http://localhost:5173` |
| `WEB_ORIGIN` | QQ 回调后跳回的网页地址 | `http://localhost:5173` |
| `ACARS_API_KEY` | ACARS / 监控客户端上报密钥 | 生产必须换成随机长字符串 |
| `ENABLE_PRISMA` | 是否启用 Prisma / PostgreSQL | `true` |
| `DATABASE_URL` | PostgreSQL 连接串 | `postgresql://skybridge:skybridge_dev_password@localhost:5432/skybridge_msfs?schema=public` |
| `QQ_CONNECT_APP_ID` / `QQ_CONNECT_APP_KEY` | QQ 互联凭据 | 本地可留空 |
| `QQ_CONNECT_REDIRECT_URI` | QQ 回调地址，必须与 QQ 后台一致 | `http://localhost:8787/api/v1/auth/qq/callback` |
| `DEV_QQ_LOGIN_ENABLED` | 本地模拟 QQ 登录 | 本地 `true`，生产 `false` |
| `STAGE3_ADMIN_USERNAME` / `STAGE3_ADMIN_PASSWORD` | 管理员二次登录 | 生产必须修改 |
| `STAGE3_ADMIN_QQ_OPENID` | 可选：seed 时绑定管理员 QQ OpenID | 按需填写 |

#### 5. 配置网页端 `.env`

Linux / macOS / Git Bash：

```bash
cp web/.env.example web/.env
```

Windows PowerShell：

```powershell
Copy-Item web\.env.example web\.env
```

常用字段：

```env
VITE_API_ORIGIN=http://localhost:8787
VITE_API_BASE_URL=http://localhost:8787
VITE_SOCKET_URL=http://localhost:8787
```

#### 6. 初始化数据库

```bash
npm run db:generate
npm run db:push
npm run db:seed
```

#### 7. 启动开发服务

```bash
npm run dev
```

默认地址：

```text
Web: http://localhost:5173
API: http://localhost:8787
```

### 服务器部署实装

#### 方案 A：同域部署

```bash
npm ci
cp server/.env.example server/.env
# 编辑 server/.env
npm run db:generate
npm run db:push
npm run db:seed
npm run build
npm run start
```

建议使用 systemd、PM2、Docker 或其他进程管理器常驻服务端进程，并用 Nginx / Caddy 做 HTTPS 和反向代理。

生产建议：

```env
NODE_ENV=production
DEV_QQ_LOGIN_ENABLED=false
CORS_ORIGIN=https://your-domain.example
WEB_ORIGIN=https://your-domain.example
QQ_CONNECT_REDIRECT_URI=https://your-domain.example/api/v1/auth/qq/callback
```

同时必须更换：

- 数据库密码
- `ACARS_API_KEY`
- 管理员二次登录密码
- Session / JWT 相关密钥
- CORS 白名单
- QQ Connect 生产应用信息

#### 方案 B：前后端分离

在 `web/.env` 或 `web/.env.local` 中填写：

```env
VITE_API_ORIGIN=https://api.example.com
VITE_API_BASE_URL=https://api.example.com
VITE_SOCKET_URL=https://api.example.com
```

然后执行：

```bash
npm run build --workspace web
```

将 `web/dist` 部署到静态托管平台，并确保服务端 CORS 允许该前端域名。

### Windows 监控客户端：SimConnect 文件放置位置

本仓库不分发 Microsoft Flight Simulator SDK 的 SimConnect 文件。你需要从自己本机安装的 MSFS SDK 中复制 3 个文件到项目指定目录。

**目标目录必须是 `external/SimConnect`。**

请放成下面这个结构：

```text
desktop-client/SkybridgeFlightMonitorCpp/external/SimConnect/
├─ include/
│  └─ SimConnect.h
├─ lib/
│  └─ SimConnect.lib
└─ bin/
   └─ SimConnect.dll
```

对应关系必须是：

| SDK 文件 | 放入项目中的位置 |
|---|---|
| `SimConnect.h` | `desktop-client/SkybridgeFlightMonitorCpp/external/SimConnect/include/SimConnect.h` |
| `SimConnect.lib` | `desktop-client/SkybridgeFlightMonitorCpp/external/SimConnect/lib/SimConnect.lib` |
| `SimConnect.dll` | `desktop-client/SkybridgeFlightMonitorCpp/external/SimConnect/bin/SimConnect.dll` |

放置后可以检查：

```powershell
cd desktop-client\SkybridgeFlightMonitorCpp
.\check-simconnect-files.ps1
```

也可以直接检查文件是否存在：

```powershell
Test-Path .\external\SimConnect\include\SimConnect.h
Test-Path .\external\SimConnect\lib\SimConnect.lib
Test-Path .\external\SimConnect\bin\SimConnect.dll
```

三个命令都应返回 `True`。

#### 构建并运行监控客户端

```powershell
cd desktop-client\SkybridgeFlightMonitorCpp
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass -Force
.\scripts\build.ps1
.\scripts\run.ps1
```

构建脚本会读取：

```text
external/SimConnect/include/SimConnect.h
external/SimConnect/lib/SimConnect.lib
external/SimConnect/bin/SimConnect.dll
```

其中：

- `SimConnect.h` 用于 C++ 编译时包含头文件。
- `SimConnect.lib` 用于链接。
- `SimConnect.dll` 会在构建后复制到 `build/Debug/`，运行时需要它在 exe 旁边。

使用流程：

1. 先启动 MSFS 2024，进入飞机座舱或飞行场景。
2. 在网页“我的签派”中复制监控登录信息。
3. 启动客户端。
4. 点击 Import Clipboard。
5. 点击 Connect SimConnect。
6. 点击 Start Flight。
7. 飞行结束后点击 End & Upload。

### 文档

- [用户使用手册](docs/USER_MANUAL.md)
- [管理员使用手册](docs/ADMIN_MANUAL.md)
- [脱敏检查清单](docs/OPEN_SOURCE_SANITIZATION_CHECKLIST.md)

### 贡献

欢迎提交 Issue 和 Pull Request。

如果你向本仓库贡献代码，即表示你同意你的贡献按照 GNU General Public License v3.0 授权。

建议优先处理：

- MSFS 2020 兼容性测试
- QQ 登录生产流程完善
- 更细粒度的管理员权限模型
- 部署文档和 Docker 生产配置
- 自动化测试
- 监控客户端错误处理和 UI 改进

### 免责声明

本项目不隶属于 Microsoft、Asobo Studio、Xbox Game Studios 或 Microsoft Flight Simulator 团队。Microsoft Flight Simulator、MSFS、SimConnect 等名称属于其各自权利人。

本项目仅用于模拟飞行社区运行管理和技术学习。部署者需要自行负责服务安全、数据合规、备份、账号管理和实际运营风险。

---

## English

Skybridge MSFS is an open-source operations platform for flight simulation communities. It aims to connect web-based scheduling and dispatch, fleet management, real-time monitoring, a Windows SimConnect telemetry client, flight scoring, and administrator review into one end-to-end workflow. The project is primarily developed around Microsoft Flight Simulator 2024, while seeking to remain compatible with Microsoft Flight Simulator 2020 where SimConnect allows.

> Current status: **MVP / Stage 8 code cleanup edition**. Suitable for further development, internal testing, and small community trials. Before providing a public production service, complete security configuration, QQ login approval, backup planning, access-control hardening, and deployment review.

### AI Usage Disclosure and Development Responsibilities

All **source code, build scripts, and build configurations** for this project were generated by **OpenAI ChatGPT 5.5 Thinking (GPT-5.5 Thinking)** during **June 2026**, based on the human project lead's requirements and feedback.

The human project lead was responsible for **high-level design and quality assurance**, including: defining the requirements and intended system behavior; locating, reading, and reviewing technical documentation and APIs; identifying and diagnosing errors, analyzing problems, and considering potential solutions; and inspecting, testing, and accepting generated deliverables.

Accordingly, this project followed a **human-directed design and validation, AI-implemented coding and build workflow**. This disclosure describes the development process; it does not imply an independent security audit or production-grade reliability.

### License

This project is open source under the **GNU General Public License v3.0 (GPLv3)**.

For the complete license text, see:

```text
LICENSE
```

In brief:

- You may use, study, modify, and redistribute this project.
- If you distribute a modified version or a derivative work, GPLv3 generally requires you to continue using GPLv3 and provide the corresponding source code.
- Preserve existing copyright and license notices.
- This README is only a summary; the `LICENSE` file contains the legally binding terms.

### Existing Capabilities

- **Accounts and access:** QQ Connect login entry point, local development login, invitation codes, membership applications, administrator approval, and administrator secondary login.
- **User profiles:** Nicknames, avatars, QQ IDs, departments/groups, biographies, callsigns, membership status, ranks, points, flight hours, and aircraft-type qualifications.
- **Scheduling and dispatch:** Administrators publish one-off or weekly schedules. Members claim assignments by aircraft type, while the system checks qualifications, current location, available aircraft at the departure airport, and aircraft occupancy.
- **Dispatch claim window:** Claims open **3 hours** before the scheduled departure. The server rejects claims submitted too early. Expiration is controlled by the schedule's `cancelAfterMinutes` field.
- **Routes and SimBrief:** Company routes, dispatch packages, local OFPs, SimBrief OFP imports, and briefing refreshes. Imports validate departure/arrival airports, aircraft type, and tolerance around the scheduled time.
- **Fleet:** Aircraft-type catalog, individual registration numbers, aircraft-type aliases, MSFS ATC type/model matching rules, fleet location, and aircraft occupancy/release.
- **Monitoring:** Real-time web map, Socket.IO updates, ACARS/SimConnect position reports, flight phases, and End & Upload submission of complete flight records.
- **Windows client:** C++17 + Win32 + SimConnect client. Supports copying monitor login information from the website and sampling/uploading flight records.
- **Runways and landings:** Runway and airport geometry uploaded via the SimConnect Facilities API, using `ON ANY RUNWAY` only as a last resort; support for touch-and-go flights and multiple touchdown records.
- **Scoring and review:** Automatic scoring, accident/anomaly markers, valid flight-hour and point updates, member anomaly reports, and administrator review/adjustment.
- **Administration:** Member management, qualifications/rank adjustments, fleet Jumpseat, deletion/hiding of flight records by administrators, schedule cancellation/deletion, and company-route adjustment.

### Known Issues and Limitations

- **MSFS 2020 remains untested:** The monitoring client has primarily been verified against the MSFS 2024 SDK/SimConnect. MSFS 2020 may require checking SDK file paths, Facilities API behavior, and individual data fields.
- **QQ login is not production-ready:** QQ Connect OAuth entry points and a local development login exist, but public deployment still requires QQ Connect website-app approval, callback-domain configuration, improved error pages, and account-linking workflows.
- **Access control is still MVP-level:** Administrator secondary login and membership approval are implemented, but fine-grained RBAC, multi-tenant isolation, and a complete audit console are not.
- **Production deployment requires further hardening:** `.env.example` only provides sample values. Public deployment requires replacing database passwords, administrator passwords, API keys, session settings, and CORS allowlists.
- **Windows monitoring client supports Windows + SimConnect only:** There is no macOS/Linux client, and MSFS SDK files are not included. Developers/deployers must supply those files themselves.
- **Build outputs are not committed:** The open-source package excludes `node_modules`, `dist`, runtime data, and local build directories. You must reinstall dependencies and rebuild for deployment.
- **Historical runtime data has been cleared:** For open-source safety, `server/data` retains only `.gitkeep`, with none of the old test logs, members, dispatches, or flight records.

### Project Structure

```text
.
├─ server/                                      # Express / TypeScript / Prisma backend
├─ web/                                         # React + Vite frontend
├─ desktop-client/SkybridgeFlightMonitorCpp/    # Windows C++ SimConnect monitoring client
├─ docs/USER_MANUAL.md                          # User manual
├─ docs/ADMIN_MANUAL.md                         # Administrator manual
├─ docs/OPEN_SOURCE_SANITIZATION_CHECKLIST.md   # Open-source sanitization checklist
├─ scripts/sanitization_scan.py                 # Open-source sanitization verification script
├─ docker-compose.yml
├─ LICENSE
└─ README.md
```

### Local Development Setup

#### 1. Prerequisites

You will need:

- Node.js 18.18+
- npm
- PostgreSQL, or the repository's Docker Compose configuration for a development database
- For the Windows monitoring client: Visual Studio 2022 / Build Tools, CMake, and SimConnect files from the MSFS SDK

#### 2. Install dependencies

Run this from the project root:

```bash
npm install --workspaces --include-workspace-root
```

You can also install from the lockfile:

```bash
npm ci
```

#### 3. Start the database

```bash
npm run db:up
```

Typical default development database settings:

```text
Host: localhost
Port: 5432
Database: skybridge_msfs
User: skybridge
Password: skybridge_dev_password
```

Always change the database username, password, and database name for production.

#### 4. Configure the server `.env`

Linux / macOS / Git Bash:

```bash
cp server/.env.example server/.env
```

Windows PowerShell:

```powershell
Copy-Item server\.env.example server\.env
```

Important variables:

| Variable | Purpose | Example |
|---|---|---|
| `PORT` / `HOST` | Server listening port and host | `8787` / `0.0.0.0` |
| `CORS_ORIGIN` | Allowed frontend origin for API requests | `http://localhost:5173` |
| `WEB_ORIGIN` | Web URL to return to after QQ callback | `http://localhost:5173` |
| `ACARS_API_KEY` | API key for ACARS / monitoring client reports | Replace with a long random value in production |
| `ENABLE_PRISMA` | Enable Prisma / PostgreSQL | `true` |
| `DATABASE_URL` | PostgreSQL connection string | `postgresql://skybridge:skybridge_dev_password@localhost:5432/skybridge_msfs?schema=public` |
| `QQ_CONNECT_APP_ID` / `QQ_CONNECT_APP_KEY` | QQ Connect credentials | May remain empty for local development |
| `QQ_CONNECT_REDIRECT_URI` | QQ callback URL; must match the QQ developer console | `http://localhost:8787/api/v1/auth/qq/callback` |
| `DEV_QQ_LOGIN_ENABLED` | Local simulated QQ login | `true` locally; `false` in production |
| `STAGE3_ADMIN_USERNAME` / `STAGE3_ADMIN_PASSWORD` | Administrator secondary login | Must be changed in production |
| `STAGE3_ADMIN_QQ_OPENID` | Optional: bind the admin's QQ OpenID during seeding | Set as needed |

#### 5. Configure the web `.env`

Linux / macOS / Git Bash:

```bash
cp web/.env.example web/.env
```

Windows PowerShell:

```powershell
Copy-Item web\.env.example web\.env
```

Common variables:

```env
VITE_API_ORIGIN=http://localhost:8787
VITE_API_BASE_URL=http://localhost:8787
VITE_SOCKET_URL=http://localhost:8787
```

#### 6. Initialize the database

```bash
npm run db:generate
npm run db:push
npm run db:seed
```

#### 7. Start development services

```bash
npm run dev
```

Default addresses:

```text
Web: http://localhost:5173
API: http://localhost:8787
```

### Server Deployment

#### Option A: Same-domain deployment

```bash
npm ci
cp server/.env.example server/.env
# Edit server/.env
npm run db:generate
npm run db:push
npm run db:seed
npm run build
npm run start
```

Use systemd, PM2, Docker, or another process manager to keep the server running, and use Nginx / Caddy for HTTPS and reverse proxying.

Suggested production settings:

```env
NODE_ENV=production
DEV_QQ_LOGIN_ENABLED=false
CORS_ORIGIN=https://your-domain.example
WEB_ORIGIN=https://your-domain.example
QQ_CONNECT_REDIRECT_URI=https://your-domain.example/api/v1/auth/qq/callback
```

You must also change:

- Database password
- `ACARS_API_KEY`
- Administrator secondary-login password
- Session / JWT-related secrets
- CORS allowlist
- Production QQ Connect application credentials

#### Option B: Separate frontend and backend

Set the following in `web/.env` or `web/.env.local`:

```env
VITE_API_ORIGIN=https://api.example.com
VITE_API_BASE_URL=https://api.example.com
VITE_SOCKET_URL=https://api.example.com
```

Then run:

```bash
npm run build --workspace web
```

Deploy `web/dist` to a static hosting platform and ensure the server's CORS configuration allows the frontend domain.

### Windows Monitoring Client: SimConnect File Locations

This repository does not redistribute Microsoft Flight Simulator SDK SimConnect files. You must copy three files from your locally installed MSFS SDK to the specified project directory.

**The target directory must be `external/SimConnect`.**

Use this structure:

```text
desktop-client/SkybridgeFlightMonitorCpp/external/SimConnect/
├─ include/
│  └─ SimConnect.h
├─ lib/
│  └─ SimConnect.lib
└─ bin/
   └─ SimConnect.dll
```

Required mapping:

| SDK file | Destination in the project |
|---|---|
| `SimConnect.h` | `desktop-client/SkybridgeFlightMonitorCpp/external/SimConnect/include/SimConnect.h` |
| `SimConnect.lib` | `desktop-client/SkybridgeFlightMonitorCpp/external/SimConnect/lib/SimConnect.lib` |
| `SimConnect.dll` | `desktop-client/SkybridgeFlightMonitorCpp/external/SimConnect/bin/SimConnect.dll` |

After copying, verify the files:

```powershell
cd desktop-client\SkybridgeFlightMonitorCpp
.\check-simconnect-files.ps1
```

Or check each file directly:

```powershell
Test-Path .\external\SimConnect\include\SimConnect.h
Test-Path .\external\SimConnect\lib\SimConnect.lib
Test-Path .\external\SimConnect\bin\SimConnect.dll
```

All three commands should return `True`.

#### Build and run the monitoring client

```powershell
cd desktop-client\SkybridgeFlightMonitorCpp
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass -Force
.\scripts\build.ps1
.\scripts\run.ps1
```

The build script reads:

```text
external/SimConnect/include/SimConnect.h
external/SimConnect/lib/SimConnect.lib
external/SimConnect/bin/SimConnect.dll
```

Specifically:

- `SimConnect.h` provides the C++ header during compilation.
- `SimConnect.lib` is used for linking.
- `SimConnect.dll` is copied to `build/Debug/` after building; it must be next to the executable at runtime.

Usage workflow:

1. Start MSFS 2024 and enter an aircraft cockpit or flight scene.
2. Copy the monitoring login information from "My Dispatches" on the website.
3. Launch the client.
4. Click Import Clipboard.
5. Click Connect SimConnect.
6. Click Start Flight.
7. When the flight is over, click End & Upload.

### Documentation

- [User Manual](docs/USER_MANUAL.md)
- [Administrator Manual](docs/ADMIN_MANUAL.md)
- [Open-source Sanitization Checklist](docs/OPEN_SOURCE_SANITIZATION_CHECKLIST.md)

### Contributing

Issues and pull requests are welcome.

By contributing code to this repository, you agree that your contribution will be licensed under the GNU General Public License v3.0.

Suggested priority areas:

- MSFS 2020 compatibility testing
- Production-ready QQ login workflow
- More fine-grained administrator permissions
- Deployment documentation and production Docker configuration
- Automated testing
- Monitoring-client error handling and UI improvements

### Disclaimer

This project is not affiliated with Microsoft, Asobo Studio, Xbox Game Studios, or the Microsoft Flight Simulator team. Microsoft Flight Simulator, MSFS, SimConnect, and related names belong to their respective rights holders.

This project is intended solely for flight simulation community operations and technical learning. Deployers are responsible for service security, data compliance, backups, account administration, and operational risks.
