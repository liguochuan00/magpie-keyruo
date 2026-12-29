# Keyruo Native for Magpie

在 Magpie 里管理 Keyruo API Key，供 Orca 的 Codex 原生聊天使用。Magpie 按需启动插件宿主。无需 Python、本地转发端口或开机任务。

## 安装

1. 打开 Magpie 的插件页，在底部安装框粘贴 `github:liguochuan00/magpie-keyruo`，点击安装。
2. 在供应商中找到 **Keyruo Native**，使用 API Key 登录并刷新模型。密钥由 Magpie 保存。
3. 将 Codex 接入 Magpie，在 Orca 新建 Codex 聊天，选择 `keyruo-native/gpt-6.3-astra` 或 `keyruo-native/gpt-6.1-sol`。实际可用模型取决于账号权限。

也可在终端完成安装和登录。按提示输入密钥。

```sh
magpie plugin add github:liguochuan00/magpie-keyruo
magpie plugin login keyruo-native
magpie provider refresh keyruo-native
```

## 上传优化

v1.2.0 默认对至少 16 KiB 的 Responses POST 请求启用 Gzip。插件先尝试把消息和工具输出中的内嵌 PNG 转成同分辨率的无损 WebP，仅在体积变小时替换。动画、高位深、带 ICC 或 EXIF 的图片以及超过 1600 万像素的图片保留原图。每轮仍发送完整上下文。

可在启动 Magpie 前设置下列环境变量，修改后重新启动 Magpie。

| 环境变量 | 设置 |
| --- | --- |
| `KEYRUO_COMPRESSION` | 默认 `gzip`，可选 `zstd`，`off` 关闭全部上传优化 |
| `KEYRUO_WEBP` | `off` 保留 PNG，仅压缩请求体 |
| `KEYRUO_DEBUG` | `1` 在插件日志中输出 `keyruo-size`，依次记录原始字节数、图片处理后字节数、最终字节数和编码 |

Magpie 用量记录中的请求大小可能是优化前的字节数。实际上传量请参考插件日志的第三个数字。已设置 Content-Encoding 的请求直接透传。如上游拒绝压缩，可设为 `KEYRUO_COMPRESSION=off`。

## 连接方式

- v1.1.0 在 Windows 上检测到本机 HTTP 代理时，按请求启动系统目录中的 `curl.exe`（需要 8.3 或更高版本）。请求体走标准输入，凭据通过子进程环境传递，响应按流返回。请保持代理运行，连接失败时插件会返回错误，避免重复提交请求。
- 插件按顺序读取 `KEYRUO_PROXY`、`MAGPIE_HTTPS_PROXY`、`HTTPS_PROXY` 和 `https_proxy`。支持 `http://127.0.0.1:端口` 或 `http://localhost:端口`，例如 `http://127.0.0.1:7897`。需要指定代理时，在启动 Magpie 前设置 `KEYRUO_PROXY` 并重启 Magpie。设为 `direct` 可强制直连。
- 其他平台或未识别到本机 HTTP 代理时使用 Bun 直连。仅访问 `https://api.keyruo.com/v1/`，拒绝 HTTP 重定向，保留 TLS 证书校验。
- 通过 `GET /v1/models` 读取当前账户的 GPT 模型。支持流式响应，由 Magpie 记录用量。插件没有独立的凭据文件或请求日志。
- 服务端会检查客户端类型。验证时在 Orca 原生聊天发消息，并查看 Magpie 用量记录中的供应商和完成状态。模型列表或探测结果只能说明相应接口可访问。
- 旧的自定义供应商 `keyruo` 与插件 `keyruo-native` 使用不同标识。已有会话需切换到带新前缀的模型。

## 开发

使用 Magpie 0.1.7905 和内置 Bun 1.5.0 开发。无第三方运行时依赖。用 Node.js 22+ 执行 `node --test` 运行离线测试。可在 Magpie 插件安装框选择本地仓库目录调试。

[Magpie 插件开发文档](https://usemagpie.ai/docs/plugins) · [MIT 许可证](LICENSE)
