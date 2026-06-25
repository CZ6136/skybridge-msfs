# Skybridge MSFS

![License: GPL v3](https://img.shields.io/badge/License-GPLv3-blue.svg)

This project is licensed under the GNU General Public License v3.0.

Skybridge MSFS 是一个面向模拟飞行社区的开源运行平台，目标是把网页端排班/签派、机队管理、实时监控、Windows SimConnect 采集客户端、飞行评分和管理员复核连成一套完整流程。项目主要围绕 Microsoft Flight Simulator 2024 开发，同时按 SimConnect 思路尽量兼容 MSFS 2020。

> 当前状态：MVP / Stage 7 级别代码整理版。适合二次开发、内测和小规模社区试运行；正式公开服务前请务必完成安全配置、QQ 登录审核、备份和权限收敛。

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
- **Windows 监控客户端只覆盖 Windows + SimConnect**：暂不支持 macOS/Linux 客户端，也不包含 MSFS SDK 文件；SDK 文件需由部署者自行复制。
- **构建产物未随仓库提交**：本开源包删除了 `node_modules`、`dist`、运行数据和本地构建目录，部署时需要重新安装依赖并构建。
- **历史运行数据被清空**：为了开源安全，`server/data` 只保留 `.gitkeep`，不会包含原来的测试日志、成员、签派或飞行记录。

## 项目结构

```text
.
├─ server/                         # Express / TypeScript / Prisma 服务端
├─ web/                            # React + Vite 网页端
├─ desktop-client/SkybridgeFlightMonitorCpp/   # Windows C++ SimConnect 监控客户端
├─ docs/USER_MANUAL.md             # 用户使用手册
├─ docs/ADMIN_MANUAL.md            # 管理员使用手册
├─ scripts/sanitization_scan.py    # 开源脱敏复查脚本
├─ docker-compose.yml
└─ README.md
```

## 本地开发实装

### 1. 准备环境

需要 Node.js 18.18+、npm、PostgreSQL。Windows 监控客户端另需 Visual Studio 2022/Build Tools、CMake 和 MSFS SDK 的 SimConnect 文件。

### 2. 安装依赖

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

默认数据库配置：`localhost:5432 / skybridge_msfs / skybridge / skybridge_dev_password`。生产环境请换成强密码和独立数据库。

### 4. 配置服务端 `.env`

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
| `ACARS_API_KEY` | ACARS 位置上报密钥 | 换成随机长字符串 |
| `ENABLE_PRISMA` | 是否启用 Prisma/PostgreSQL | `true` |
| `DATABASE_URL` | PostgreSQL 连接串 | `postgresql://skybridge:skybridge_dev_password@localhost:5432/skybridge_msfs?schema=public` |
| `QQ_CONNECT_APP_ID` / `QQ_CONNECT_APP_KEY` | QQ 互联凭据 | 本地可留空 |
| `QQ_CONNECT_REDIRECT_URI` | QQ 回调地址，必须与 QQ 后台一致 | `http://localhost:8787/api/v1/auth/qq/callback` |
| `DEV_QQ_LOGIN_ENABLED` | 本地模拟 QQ 登录 | 本地 `true`，生产 `false` |
| `STAGE3_ADMIN_USERNAME` / `STAGE3_ADMIN_PASSWORD` | 管理员二次登录 | 生产必须修改 |
| `STAGE3_ADMIN_QQ_OPENID` | 可选：seed 时绑定管理员 QQ OpenID | 按需填写 |

### 5. 初始化数据库

```bash
npm run db:generate
npm run db:push
npm run db:seed
```

### 6. 启动开发服务

```bash
npm run dev
```

默认地址：Web `http://localhost:5173`，API `http://localhost:8787`。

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

用 systemd/PM2 常驻服务端进程，并用 Nginx/Caddy 做 HTTPS 和反向代理。生产建议：`DEV_QQ_LOGIN_ENABLED=false`、`CORS_ORIGIN=https://你的域名`、`WEB_ORIGIN=https://你的域名`、`QQ_CONNECT_REDIRECT_URI=https://你的域名/api/v1/auth/qq/callback`，同时更换数据库密码、`ACARS_API_KEY` 和管理员密码。

### 方案 B：前后端分离

在 `web/.env.local` 中填写：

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

## Windows 监控客户端

从 MSFS SDK 复制 SimConnect 文件到：

```text
desktop-client/SkybridgeFlightMonitorCpp/vendor/SimConnect/
  include/SimConnect.h
  lib/SimConnect.lib
  bin/SimConnect.dll
```

构建运行：

```powershell
cd desktop-client\SkybridgeFlightMonitorCpp
.\scriptsuild.ps1
.\scripts
un.ps1
```

网页“我的签派”中复制监控登录信息，在客户端点击 Import Clipboard，然后连接 SimConnect、Start Flight、End & Upload。

## 开源前复查

```bash
python scripts/sanitization_scan.py
find . -iname "*.env" -o -path "*/node_modules/*" -o -path "*/dist/*" -o -path "*/build/*"
```

确认：仓库中没有 `server/.env`；`server/data` 不含 JSON/JSONL；`web/public` 中只有通用占位 Logo；`docs` 中没有历史私有文档；构建产物和依赖目录未进入仓库；Prisma seed 中没有真实成员、真实邮箱或个人 QQ/OpenID。

## 文档

- [用户使用手册](docs/USER_MANUAL.md)
- [管理员使用手册](docs/ADMIN_MANUAL.md)
- [脱敏检查清单](docs/OPEN_SOURCE_SANITIZATION_CHECKLIST.md)

## 许可

本整理包未替你指定许可证。开源前请根据你的意愿添加 `LICENSE`，例如 MIT、Apache-2.0、GPL-3.0 或 AGPL-3.0。
