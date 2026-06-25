# Skybridge MSFS

![License: GPL v3](https://img.shields.io/badge/License-GPLv3-blue.svg)

Skybridge MSFS 是一个面向模拟飞行社区的开源运行平台，目标是把网页端排班/签派、机队管理、实时监控、Windows SimConnect 采集客户端、飞行评分和管理员复核连成一套完整流程。项目主要围绕 Microsoft Flight Simulator 2024 开发，同时按 SimConnect 思路尽量兼容 Microsoft Flight Simulator 2020。

> 当前状态：**MVP / Stage 8 代码整理版**。适合二次开发、内测和小规模社区试运行；正式公开服务前请务必完成安全配置、QQ 登录审核、备份策略、权限收敛和部署复查。

## 许可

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

## 已有能力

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

## 已知缺陷与限制

- **MSFS 2020 尚未完成测试**：当前监控客户端按 MSFS 2024 SDK/SimConnect 进行主要验证；MSFS 2020 可能需要检查 SDK 文件路径、Facilities API 行为和个别数据字段。
- **QQ 登录还没有完善到生产级**：代码中有 QQ Connect OAuth 入口和本地开发登录，但真实上线仍需要 QQ 互联网站应用审核、回调域名配置、错误页和账号绑定流程完善。
- **权限模型仍偏 MVP**：已有管理员二次登录和准入审核，但还没有细粒度 RBAC、多租户隔离和完整审计后台。
- **生产部署安全需要二次加固**：默认 `.env.example` 只给示例值；公开部署必须更换数据库密码、管理员密码、API Key、Session 策略和 CORS 白名单。
- **Windows 监控客户端只覆盖 Windows + SimConnect**：暂不支持 macOS/Linux 客户端，也不包含 MSFS SDK 文件；SDK 文件需由开发者或部署者自行复制。
- **构建产物未随仓库提交**：本开源包删除了 `node_modules`、`dist`、运行数据和本地构建目录，部署时需要重新安装依赖并构建。
- **历史运行数据被清空**：为了开源安全，`server/data` 只保留 `.gitkeep`，不会包含原来的测试日志、成员、签派或飞行记录。

## 项目结构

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

## 本地开发实装

### 1. 准备环境

需要：

- Node.js 18.18+
- npm
- PostgreSQL，或使用仓库中的 Docker Compose 启动开发数据库
- Windows 监控客户端另需 Visual Studio 2022 / Build Tools、CMake、MSFS SDK 的 SimConnect 文件

### 2. 安装依赖

在项目根目录执行：

```bash
npm install --workspaces --include-workspace-root
```

也可以使用锁文件：

```bash
npm ci
```

### 3. 启动数据库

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

### 4. 配置服务端 `.env`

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

### 5. 配置网页端 `.env`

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

### 6. 初始化数据库

```bash
npm run db:generate
npm run db:push
npm run db:seed
```

### 7. 启动开发服务

```bash
npm run dev
```

默认地址：

```text
Web: http://localhost:5173
API: http://localhost:8787
```

## 服务器部署实装

### 方案 A：同域部署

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

### 方案 B：前后端分离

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

## Windows 监控客户端：SimConnect 文件放置位置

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

### 构建并运行监控客户端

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

## 开源前复查

```bash
python scripts/sanitization_scan.py
```

再手动检查：

```bash
find . -iname "*.env" -o -path "*/node_modules/*" -o -path "*/dist/*" -o -path "*/build/*"
```

确认：

- 仓库中没有 `server/.env`、`web/.env` 或任何真实 `.env`。
- `server/data` 不含 JSON / JSONL / 临时运行数据。
- `web/public` 中只有通用占位 Logo。
- `docs` 中没有历史私有文档。
- 构建产物和依赖目录未进入仓库。
- Prisma seed 中没有真实成员、真实邮箱或个人 QQ / OpenID。
- `desktop-client/SkybridgeFlightMonitorCpp/external/SimConnect/` 下只提交 `.gitkeep` 和说明文件，不提交 `SimConnect.h`、`SimConnect.lib`、`SimConnect.dll`。

## 文档

- [用户使用手册](docs/USER_MANUAL.md)
- [管理员使用手册](docs/ADMIN_MANUAL.md)
- [脱敏检查清单](docs/OPEN_SOURCE_SANITIZATION_CHECKLIST.md)

## 贡献

欢迎提交 Issue 和 Pull Request。

如果你向本仓库贡献代码，即表示你同意你的贡献按照 GNU General Public License v3.0 授权。

建议优先处理：

- MSFS 2020 兼容性测试
- QQ 登录生产流程完善
- 更细粒度的管理员权限模型
- 部署文档和 Docker 生产配置
- 自动化测试
- 监控客户端错误处理和 UI 改进

## 免责声明

本项目不隶属于 Microsoft、Asobo Studio、Xbox Game Studios 或 Microsoft Flight Simulator 团队。Microsoft Flight Simulator、MSFS、SimConnect 等名称属于其各自权利人。

本项目仅用于模拟飞行社区运行管理和技术学习。部署者需要自行负责服务安全、数据合规、备份、账号管理和实际运营风险。
