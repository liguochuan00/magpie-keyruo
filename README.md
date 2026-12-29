# Keyruo Native + AIHub for Magpie

一个插件提供两家供应商。Magpie 管理密钥、账户和模型选择，Orca / Codex 管理上下文和工具。插件按请求压缩传输数据，每轮保留完整消息和工具结果。

| 供应商 | 模型示例 | 上游接口 |
| --- | --- | --- |
| Keyruo Native | `keyruo-native/gpt-6.3-astra`、`keyruo-native/gpt-6.1-sol` | `https://api.keyruo.com/v1/responses` |
| AIHub | `aihub/gpt-6.3-astra` | `https://aihub.dog/v1/responses` |
| AIHub | `aihub/deepseek-v4.1-flash-1214` | `https://aihub.dog/v1/chat/completions` |

## 安装与升级

在 Magpie 插件页粘贴 `github:liguochuan00/magpie-keyruo` 安装。已有 Keyruo Native 用户直接更新原插件。在供应商页选择需要的供应商，输入对应 API Key 并刷新模型。也可按需使用命令行登录。

```sh
magpie plugin add github:liguochuan00/magpie-keyruo
magpie plugin login keyruo-native
magpie plugin login aihub
magpie provider refresh aihub
```

如果已有同名自定义供应商，请先保存密钥与模型分配，确认插件供应商的实际 ID。插件登录与手动配置分别管理。AIHub 的 GPT 和 DeepSeek 若使用不同密钥，分别登录两次，再刷新一次。按每个账户的授权范围勾选模型，避免把 GPT 请求发给 DeepSeek 账户。可用 `magpie provider account-models aihub` 核对。

在 Orca 新建 Codex 会话，选择带供应商前缀的模型，发送消息并核对 Magpie 用量记录里的供应商、协议和完成状态。Keyruo 会检查客户端类型。

## 传输设置

Windows 检测到本机 HTTP 代理时，按请求调用系统目录的 curl.exe（8.3+），请求体走标准输入，凭据通过子进程环境传递。其他平台或没有可用代理配置时使用 Bun 直连。插件校验供应商域名，拒绝重定向，保留 TLS 证书校验和流式响应。

启动 Magpie 前设置环境变量。下表以 Keyruo 为例，AIHub 将前缀换为 `AIHUB_`，例如 `AIHUB_COMPRESSION=zstd`。两家配置独立。

| 变量 | 行为 |
| --- | --- |
| `KEYRUO_PROXY` | 可填 `http://127.0.0.1:7897`、本机 localhost HTTP 代理或 `direct`。省略时依次读取 MAGPIE_HTTPS_PROXY、HTTPS_PROXY、https_proxy |
| `KEYRUO_COMPRESSION` | 默认 gzip，可选 zstd，off 关闭请求体和图片优化 |
| `KEYRUO_WEBP` | off 保留 PNG，仅压缩请求体 |
| `KEYRUO_DEBUG` | 1 在插件日志中记录原始、图片处理后、最终请求体的字节数及编码 |

插件只压缩至少 16 KiB 且尚未编码的 Responses 和 Chat Completions POST 请求。符合条件的内嵌 PNG 仅在无损 WebP 更小时转换，保留分辨率。动画、高位深、带 ICC 或 EXIF 的图片以及超过 1600 万像素的图片保留原图。Magpie 用量记录可能显示优化前大小。压缩能减少上传量，实际耗时取决于代理线路和上游服务。

## 开发

在 Magpie 0.1.7905 和内置 Bun 1.5.0 上验证。使用 Node.js 22+ 执行 `node --test` 运行离线测试。可在 Magpie 插件安装框选择本地仓库目录调试。

[Magpie 插件开发文档](https://usemagpie.ai/docs/plugins) · [MIT 许可证](LICENSE)
