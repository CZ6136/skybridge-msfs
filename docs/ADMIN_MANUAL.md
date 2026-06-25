# Skybridge MSFS 管理员使用手册

本手册面向部署者和管理员，说明如何安装、配置、上线、管理成员、维护机队、发布排班、处理飞行记录与复核。

## 1. 管理员职责

管理员负责部署服务端、网页端和数据库，配置 `.env`、QQ Connect、CORS、域名和反向代理，初始化数据库和管理员账号，审核成员申请，维护邀请码、机型库、机队、位置、机型资质，发布和取消排班，处理异常报告、事故航班和人工复核，并定期备份数据。

## 2. 安装与初始化

需要 Node.js 18.18+、npm、PostgreSQL。服务端可运行在 Linux/Windows/macOS；Windows 监控客户端构建需要 Visual Studio 2022/Build Tools、CMake 和 MSFS SDK。

本地数据库可运行：

```bash
npm run db:up
```

复制服务端配置：

```bash
cp server/.env.example server/.env
```

生产环境必须修改 `DATABASE_URL`、`ACARS_API_KEY`、`STAGE3_ADMIN_PASSWORD`、`CORS_ORIGIN`、`WEB_ORIGIN`、`QQ_CONNECT_REDIRECT_URI`，并设置 `DEV_QQ_LOGIN_ENABLED=false`。

初始化数据库：

```bash
npm run db:generate
npm run db:push
npm run db:seed
```

开发启动：

```bash
npm run dev
```

生产构建：

```bash
npm run build
npm run start
```

建议用 systemd 或 PM2 常驻进程，并用 Nginx/Caddy 处理 HTTPS、静态文件和反向代理。

## 3. QQ Connect 与本地登录

本地调试可设置 `DEV_QQ_LOGIN_ENABLED=true`，使用模拟 QQ 登录创建测试用户。公开部署时必须关闭模拟登录，配置 QQ 互联网站应用、App ID、App Key 和完全一致的回调地址。当前 QQ 登录流程仍属 MVP，真实上线前建议补充错误页、账号绑定/解绑、账号合并和风控策略。

## 4. 管理员二次登录

用户普通登录后，如需进入管理员模式，需要使用 `.env` 中的管理员二次登录凭据。建议使用强密码，定期轮换，避免在共享设备保存管理员会话。

## 5. 成员与准入管理

管理员可创建邀请码、审核 `PENDING` 申请、批准或拒绝成员。批准后成员才能领取排班。成员管理中可维护显示名、QQ 号、部门/小组、简介、呼号、账号状态、职级、积分、有效时长和机型资质。机型资质会直接影响排班领取。

## 6. 机型库与机队管理

机型记录包括机型代码、制造商、名称、分类、ICAO Type、发动机数量、是否允许排班、MSFS ATC Type/Model、标题别名和匹配规则。服务端会用这些规则校验监控客户端上传的飞机身份。

单机记录包括注册号、机型代码、备注和当前位置。成员领取签派时，系统会从起飞机场寻找未占用且机型匹配的飞机。飞行上传后，飞机位置会更新到实际到达机场并释放占用。

管理员可使用 Jumpseat 手动移动成员位置或飞机位置，用于修正异常、测试或调机。位置会影响后续领取校验，请谨慎操作。

## 7. 排班与签派管理

创建排班时填写航班号、起降机场、允许机型、计划起飞/到达时间、取消/过期窗口、公司航路和备注。支持单次排班和周计划 occurrence。每个 occurrence 有独立签派和状态，避免旧航班号污染新签派。

服务端强制执行：签派在计划起飞时间前 **3 小时** 开放领取。取消排班会保留记录但禁止领取；删除排班适合误发布且未被使用的数据。如果排班已领取、导入 SimBrief、绑定飞机或产生飞行记录，服务端可能拒绝删除。

## 8. SimBrief 管理

导入 SimBrief OFP 时会校验起飞机场、到达机场、机型和计划时间。管理员应要求成员生成正确 OFP，并在导入失败时检查 SimBrief username/userid、机场、机型和时间。没有可靠 SimBrief 数据时，系统可保留本地简报兜底，但正式运行建议以正确 OFP 为准。

## 9. 飞行监控与客户端发放

管理员或开发者复制 MSFS SDK 文件到：

```text
desktop-client/SkybridgeFlightMonitorCpp/external/SimConnect/
  include/SimConnect.h
  lib/SimConnect.lib
  bin/SimConnect.dll
```

构建：

```powershell
cd desktop-client\SkybridgeFlightMonitorCpp
.\scriptsuild.ps1
```

可将生成的 exe 和必要 DLL 发给成员。不要把 MSFS SDK 文件提交到公开仓库。

标准流程是成员领取签派，网页生成监控登录信息，客户端导入剪贴板，连接 SimConnect，Start Flight 开始采样，End & Upload 上传记录，服务端评分、更新位置并释放占用。

## 10. 评分、异常报告与复核

系统根据飞行完整性、发动机、襟翼、时长、接地质量、跑道识别和事故条件自动评分。管理员可查看飞行详情、轨迹、接地点、评分、成员异常报告和原始记录，并提交复核结果：通过并计入积分/时长、不计入积分/时长、事故作废、调整分数或有效时长、写入复核备注。

成员可以隐藏自己的记录；管理员可以删除飞行记录。删除会影响统计和排查，建议只在测试或明显错误数据时使用。

## 11. 备份与维护

建议备份 PostgreSQL、必要的 `server/data` 运行缓存、反向代理配置和加密保存的 `.env`。不要把 `.env`、数据库 dump、运行日志、用户个人信息导出、MSFS SDK 文件放进公开 Git 仓库。

## 12. 上线前安全检查

运行：

```bash
python scripts/sanitization_scan.py
find . -iname "*.env" -o -path "*/node_modules/*" -o -path "*/dist/*" -o -path "*/build/*"
```

确认没有私有组织标识、实名成员信息、个人 QQ/OpenID、真实邮箱、真实数据库密码、旧 Logo、历史 PDF、运行日志和构建产物。
