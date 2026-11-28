# FTP 和 FTPS

## 使用 FTP 或 FTPS 存放文件

在 **后台 → 系统设置 → 上传设置 → 添加渠道** 中选择 **FTP / FTPS**。填写渠道名称、服务器地址、加密模式和账号密码，保存后即可在该页面启用、编辑或删除渠道。地址中的路径是远端 FTP 账号可见的文件根目录。上传页也可在 **上传设置 → 上传渠道** 中选择 **FTP**，加密方式由所选渠道的配置决定。

如需通过部署配置定义固定渠道，可在 Workers、Pages 或 Docker 设置以下变量。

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

`uploadChannel=ftp` 接受任意配置的 FTP 或 FTPS 渠道，`uploadChannel=ftps` 仅接受使用 TLS 的渠道。可在系统设置的页面配置中把 **默认上传渠道** 设为 `FTP / FTPS`。批量配置可通过管理员接口完成。先 GET `/api/manage/sysConfig/upload` 读取设置，在完整对象中设置 `ftp.channels`，再 POST 到同一个地址。数据库中的渠道需要唯一的 `name`，并接受 `baseUrl`、`username`、`password`、`secure`、`enabled` 和 `createDirectory` 字段。已有渠道应保留原名，以便历史文件继续找到对应的远端。

## 配置数据库

Cloudflare 部署时配置 `img_d1`（D1）或 `img_url`（KV）来保存文件元数据和站点设置。新建的 D1 库需先执行 [`database/init.sql`](../database/init.sql)，已初始化的图床库可直接绑定。Pages 的 Production 和 Preview 分别配置绑定，FTP 文件内容保存在远端。Docker 使用本地 SQLite。

## 部署 `custom/ftp`

- **Workers**：在该分支运行 `npm ci`，按需填写 `deploy/worker/wrangler.toml` 中的绑定，再运行 `npm run deploy:worker`。FTP 密码可用 `npx wrangler secret put FTP_PASSWORD --config deploy/worker/wrangler.toml` 设置。使用 GitHub Actions 时，可通过 `workflow_dispatch` 选择 `custom/ftp` 运行部署工作流。
- **Pages**：使用 `custom/ftp` 作为要部署的生产或预览分支，构建输出目录填 `frontend-dist`。Git 构建安装依赖时会调用项目锁定的 Wrangler，生成 `_worker.js` 和 `_routes.json`。本地运行 `npm run build:pages` 可在 `data/pages-build` 复现打包。部署环境的数据库绑定和 FTP 变量仍在 Cloudflare 面板配置。在对应环境的 **设置 → 运行时** 启用 `nodejs_compat`，兼容日期应为 `2024-09-23` 或更新。
- **Docker**：从该分支运行 `docker build -t cf-imgbed:custom-ftp .`。在 Compose 中使用 `cf-imgbed:custom-ftp` 镜像，并从宿主机环境传入 FTP 配置。`/app/data` 卷保存 SQLite 和本地存储的数据。
