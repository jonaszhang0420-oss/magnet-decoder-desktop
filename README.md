# 磁力链接解码器 · 桌面版

从磁力链接中读取文件名、大小、BitTorrent v1/v2 哈希、追踪器与网页种子。在 Windows、macOS 和 Linux 上独立运行，解析、复制和历史记录都在本机完成。

[下载桌面版](https://github.com/jonaszhang0420-oss/magnet-decoder-desktop/releases/latest)

| 系统 | 选择与启动 |
| --- | --- |
| Windows 10/11，64 位 Intel 或 AMD | 下载 Windows-x64 ZIP，完整解压，双击 MagnetDecoder.exe。 |
| macOS，Apple 芯片 | 下载 macOS-arm64 ZIP，解压后将 Magnet Decoder.app 拖进「应用程序」并打开。 |
| macOS，Intel 芯片 | 下载 macOS-x64 ZIP，打开方法相同。 |
| Linux，64 位 Intel 或 AMD 图形桌面 | 下载 Linux-x64.tar.gz，解压后运行 MagnetDecoder/MagnetDecoder。需要桌面系统提供 GTK、NSS 等 Electron 系统库，并支持 Chromium 沙箱。 |

macOS 构建采用本地签名。首次打开若被 Gatekeeper 拦截，可在确认下载来源后，进入「系统设置 → 隐私与安全性」允许打开。Windows 便携版未使用商业代码签名证书。

## 使用

将完整的磁力链接、40 位十六进制 v1 哈希或 32 位 Base32 v1 哈希粘贴到输入框。默认自动解码，也可手动点击「解码」。每个字段都可单独复制。最近 30 条记录按哈希去重，关闭后仍可载入，也可清空。

v2 使用以 1220 开头的 SHA-256 multihash。文件名、大小和追踪器取自链接自带参数，应用支持离线使用。

## 开发与验证

安装 Node.js 24 和 Python 3.13，在项目目录运行：

```sh
npm ci
npm test
npm run package
python tools/archive.py
```

打包工具下载指定版本的 Electron。打包产物位于 build，分发归档位于 dist。最后一步解压分发包、启动实际应用，并验证解析、剪贴板、偏好和历史记录。图形测试需要桌面会话，Linux 在 CI 中使用 xvfb-run。测试会操作系统剪贴板，本机可运行 `python tools/archive.py --skip-system-clipboard` 跳过剪贴板写入。

制作发行版时，GitHub Actions 会在各自的原生系统上执行上述步骤。所有平台通过后才会创建 Release 并发布每个包的 SHA-256 校验值。
