# FTP、FTPS 和 Hyperdrive MariaDB

## 使用 FTP 或 FTPS 存放文件

可在 Workers、Pages 或 Docker 设置以下变量。地址中的路径是远端 FTP 账号可见的文件根目录。

| 变量 | 示例 |
| --- | --- |
| `FTP_BASE_URL` | `ftps://ftp.example.com:21/imgbed` |
| `FTP_USERNAME` | `imgbed` |
| `FTP_PASSWORD` | FTP 账号密码，在 Cloudflare 中设为 Secret |
| `FTP_TLS_MODE` | `explicit` 使用 `AUTH TLS`，`implicit` 建立连接即协商 TLS，`none` 使用明文 FTP。省略时 `ftps://` 默认为 `explicit`，`ftp://` 默认为 `none`。隐式 FTPS 的默认端口为 `990`，其他模式为 `21` |
| `FTP_CREATE_DIRECTORY` | 默认为 `true`，设置为 `false` 时要求目标目录已存在 |

服务端需提供被动数据端口以及二进制传输、`SIZE` 和 `REST`。应用对控制和数据连接使用同一主机。Cloudflare 必须能够访问该主机和被动端口，FTPS 证书需通过校验。Cloudflare 的原生 TCP 接口无法传递 TLS 会话票据，使用 Workers 或 Pages 时，服务器应允许数据连接单独协商 TLS。

环境变量创建的渠道名为 `FTP_env`。上传后使用返回的 `/file/...` 链接访问，文件访问规则和有效期仍由图床管理。FTP 渠道支持普通上传、读取、移动、重命名和删除。单次上传上限取决于部署平台的请求体限制。

```sh
curl -H "Authorization: Bearer $IMGBED_TOKEN" \
  -F 'file=@photo.jpg' \
  'https://imgbed.example.com/upload?uploadChannel=ftps&channelName=FTP_env'
```

`uploadChannel=ftp` 接受任意配置的 FTP 或 FTPS 渠道，`uploadChannel=ftps` 仅接受使用 TLS 的渠道。可在系统设置的页面配置中把 **默认上传渠道** 设为 `FTP / FTPS`。随附的前端未加入专用 FTP 渠道编辑表单，批量配置可通过管理员接口完成。先 GET `/api/manage/sysConfig/upload` 读取设置，在完整对象中设置 `ftp.channels`，再 POST 到同一个地址。数据库中的渠道需要唯一的 `name`，并接受 `baseUrl`、`username`、`password`、`secure`、`enabled` 和 `createDirectory` 字段。已有渠道应保留原名，以便历史文件继续找到对应的远端。

## 通过 Hyperdrive 连接 MariaDB

1. 创建专用 MariaDB 数据库。在 Cloudflare 绑定生效前，把 [`database/mariadb.sql`](../database/mariadb.sql) 导入目标库。运行账号需能对该库中的图床表执行 `SELECT`、`INSERT`、`UPDATE` 和 `DELETE`。
2. 创建 MySQL 类型的 Hyperdrive 配置，使用 MariaDB 的连接信息和 Cloudflare 支持的 TLS 配置。关闭 Hyperdrive 查询缓存，确保会话、权限和文件设置的读取能立即看到写入。 [Cloudflare 查询缓存](https://developers.cloudflare.com/hyperdrive/concepts/query-caching/#disable-caching)
3. 在 Workers 或 Pages 添加名为 `img_hyperdrive` 的绑定，使用兼容日期 `2024-09-23` 或更新的日期，并启用 `nodejs_compat`。使用本仓库的 Workers GitHub Actions 时，设置仓库 Secret `HYPERDRIVE_ID` 即可生成绑定，手动部署时可在 [`deploy/worker/wrangler.toml`](../deploy/worker/wrangler.toml) 中填写配置 ID。 [Cloudflare MySQL 配置](https://developers.cloudflare.com/hyperdrive/examples/connect-to-mysql/)

配置了 `img_hyperdrive` 时，Cloudflare 环境优先读取 MariaDB。这个绑定只保存文件元数据、索引和站点设置。切换前请备份旧数据库。已有 SQLite、D1 或 KV 记录需要单独迁移，直接绑定空库会从空站点开始。Docker 继续使用本地 SQLite。

## 部署 `custom/ftp`

- **Workers**：在该分支运行 `npm ci`，按需填写 `deploy/worker/wrangler.toml` 中的绑定，再运行 `npm run deploy:worker`。FTP 密码可用 `npx wrangler secret put FTP_PASSWORD --config deploy/worker/wrangler.toml` 设置。使用 GitHub Actions 时，可通过 `workflow_dispatch` 选择 `custom/ftp` 运行部署工作流。
- **Pages**：使用 `custom/ftp` 作为要部署的生产或预览分支，构建输出目录填 `frontend-dist`。Git 构建安装依赖时会调用项目锁定的 Wrangler，生成 `_worker.js` 和 `_routes.json`。本地运行 `npm run build:pages` 可在 `data/pages-build` 复现打包。部署环境的数据库绑定和 FTP 变量仍在 Cloudflare 面板配置。在对应环境的 **设置 → 运行时** 启用 `nodejs_compat`，兼容日期应为 `2024-09-23` 或更新。
- **Docker**：从该分支运行 `docker build -t cf-imgbed:custom-ftp .`。在 Compose 中使用 `cf-imgbed:custom-ftp` 镜像，并从宿主机环境传入 FTP 配置。`/app/data` 卷保存 SQLite 和本地存储的数据。
