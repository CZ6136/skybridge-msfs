# 开源脱敏检查清单

## 已处理

- 删除真实 `.env`，只保留示例配置。
- 删除运行 JSON/JSONL 数据，只保留 `server/data/.gitkeep`。
- 删除依赖目录、构建产物、历史阶段报告、patch、旧计划 PDF 和旧文档。
- 删除/替换原 Logo，生成通用占位图。
- 将包名、服务名、数据库名、默认呼号前缀、桌面客户端名替换为通用命名。
- 删除备份文件、本地编译产物和 SDK 二进制文件。

## 发布前再确认

```bash
python scripts/sanitization_scan.py
find . -iname "*.env" -o -path "*/node_modules/*" -o -path "*/dist/*" -o -path "*/build/*"
```

重点看：`server/.env` 不存在；`docs/` 没有历史私有文档；`web/public/` 只有通用占位图；`server/prisma/seed.ts` 不含真实成员、真实邮箱、个人 QQ/OpenID；`docker-compose.yml` 只有示例数据库密码；`desktop-client/**/external/SimConnect/` 没有 SDK SimConnect.h、SimConnect.lib 或 SimConnect.dll。
