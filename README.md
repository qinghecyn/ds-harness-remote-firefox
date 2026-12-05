# DeepSeek Harness Remote for Firefox Nightly

[中文说明](#中文说明) · [Download Firefox ZIP](https://github.com/qinghecyn/ds-harness-remote/releases/download/firefox-v0.5.22/dsh-remote-browser-firefox-v0.5.22.zip) · [Firefox source](https://github.com/qinghecyn/ds-harness-remote/tree/firefox/apps/browser-firefox)

This fork provides a browser extension for **desktop Firefox Nightly**. Use your Remote Web sign-in to authorize the extension, see which remote hosts are online, and open a host from the toolbar. Remote Web handles the connection, workspaces, and sessions. The extension manifest requires Firefox **140.0 or later**.

## Install in Firefox Nightly

1. Download `dsh-remote-browser-firefox-v0.5.22.zip` from the [Firefox release](https://github.com/qinghecyn/ds-harness-remote/releases/tag/firefox-v0.5.22).
2. Open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on**, and select the ZIP. If you extract it first, select `manifest.json` in the extracted folder.
3. Click the extension icon and choose **Use Web sign-in**. Allow access to `dsh.r2049.cn` when prompted. If Remote Web asks you to sign in, finish signing in there, then return to the extension and choose **Use Web sign-in** again.
4. Select an online device. Its Remote Host must be enabled and linked to the same Remote Web account.

Load the extension again after restarting Nightly. For regular installation, use a Mozilla-signed `.xpi`. [Mozilla's temporary installation guide](https://extensionworkshop.com/documentation/develop/temporary-installation-in-firefox/)

## Changes from upstream

The Firefox port is built from the Chromium launcher in [liguobao/ds-harness-remote](https://github.com/liguobao/ds-harness-remote). It lives in `apps/browser-firefox` on the `firefox` branch. [Compare the Firefox source with the fork baseline](https://github.com/qinghecyn/ds-harness-remote/compare/b2a28c5fe9f7aa7b141c1f21d46c5dbfd3abaabd...firefox)

| Area | Firefox changes |
| --- | --- |
| Manifest and background | Uses a Firefox Manifest V3 event page via `background.scripts`. The Gecko settings declare the extension ID, minimum version, and use of authentication information. |
| Background and popup | Uses a shared WebExtension API adapter that prefers `browser`. Message listeners register at startup and wait for saved state after Firefox wakes the event page. |
| Site permissions | The popup can request access to `dsh.r2049.cn` from a user click. The background checks that permission before authorization and device refresh. |
| Device credentials | Registers a Firefox-labeled device. The refactored code includes the X25519 key generation and two credential response schemas used by the launcher, keeping the upstream server contract. |
| Build and packaging | Builds the Firefox extension with its own package script, which assembles the manifest, popup, styles, icons, translations, and compiled scripts in `build/firefox/`. |

The **release ZIP contains only the Firefox extension**. It omits the Remote Web and server packages, DeepSeek Harness desktop/Host plugin, TUI bundle, and Android, iOS, and HarmonyOS clients. Those components are documented in the [upstream repository](https://github.com/liguobao/ds-harness-remote).

## 中文说明

这是给桌面版 **Firefox Nightly（火狐每夜版）** 使用的 DeepSeek Harness Remote 浏览器扩展，清单要求 Firefox **140.0 或更新版本**。在工具栏弹窗里使用 Remote Web 登录状态授权，即可查看远程设备并打开在线设备。连接、工作区和会话由 Remote Web 处理。

### 安装与使用

1. 从 [Firefox 发布页](https://github.com/qinghecyn/ds-harness-remote/releases/tag/firefox-v0.5.22)下载 `dsh-remote-browser-firefox-v0.5.22.zip`。
2. 在 Nightly 地址栏打开 `about:debugging#/runtime/this-firefox`，点击「临时载入附加组件」，选择 ZIP。也可以先解压，再选择解压目录中的 `manifest.json`。
3. 点扩展图标，再点「使用 Web 登录」。Firefox 提示访问权限时，允许访问 `dsh.r2049.cn`。如果网页要求登录，登录后回到扩展再点一次「使用 Web 登录」。如果之前拒绝了访问权限，可在 `about:addons` 中打开该扩展的「权限」页重新授予。
4. 选择在线设备。远程电脑需要启用 Remote Host，并关联同一个 Remote Web 账号。

临时载入的扩展在重启浏览器后需要重新加载。常规长期安装使用 Mozilla 签名的 `.xpi`。[Mozilla 临时载入说明](https://extensionworkshop.com/documentation/develop/temporary-installation-in-firefox/)

### 和主仓库相比改了什么

Firefox 版从上游 `apps/browser` 的 Chromium 启动器移植，重构后的源码在本仓库 `firefox` 分支的 `apps/browser-firefox`。[查看 Firefox 源码](https://github.com/qinghecyn/ds-harness-remote/tree/firefox/apps/browser-firefox)

- **后台生命周期。** 清单改用 `background.scripts` 事件页并增加 Gecko 配置。监听器在脚本顶层注册，Firefox 唤醒后台后，先恢复本地状态，再响应弹窗请求。
- **浏览器 API 与权限。** `src/ext.ts` 统一后台和弹窗的 WebExtension API 调用。弹窗通过用户点击请求站点权限，后台在授权和刷新列表前复查权限。
- **设备身份与接口。** 注册的设备名会标明 Firefox。扩展内只保留生成设备身份用到的 X25519 密钥逻辑和两种凭据响应的校验规则，继续使用上游的服务端接口格式。
- **Firefox 构建。** 独立打包脚本把清单、弹窗、样式、图标、语言资源及编译后的脚本放入 `build/firefox/`。

**发布的 ZIP 只打包了 Firefox 浏览器扩展。** 上游的 Remote Web、服务器、DeepSeek Harness 桌面和 Host 插件、TUI，以及 Android、iOS、鸿蒙客户端都没有随 ZIP 打包。[上游仓库](https://github.com/liguobao/ds-harness-remote)

## Build from source / 从源码构建

```bash
git clone --branch firefox --single-branch https://github.com/qinghecyn/ds-harness-remote.git
cd ds-harness-remote/apps/browser-firefox
npm install
npm run package
```

Load `build/firefox/manifest.json` in `about:debugging`, or see the [signing guide](https://github.com/qinghecyn/ds-harness-remote/blob/firefox/apps/browser-firefox/SIGNING.md) for a signed package.

## License / 许可证

[MIT](LICENSE)
