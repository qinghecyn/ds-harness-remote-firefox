# DeepSeek Harness Remote — Firefox Nightly 扩展

> **面向桌面 Firefox Nightly，清单要求 Firefox 140 或以上。**
> 清单使用 Firefox MV3 的事件页后台（`background.scripts`），没有 `background.service_worker`，Chrome 系浏览器无法加载本扩展。

`ds-harness-remote` 浏览器启动器的 Firefox 版本：登录 Remote Web 授权插件、查看在线机器并打开指定机器。

代码移植自 [liguobao/ds-harness-remote](https://github.com/liguobao/ds-harness-remote) 的 `apps/browser`（原为 Chrome MV3 扩展，commit `582b8718`），本目录是自包含的独立工程，不依赖原仓库的 pnpm workspace。

## 浏览器兼容性

| 浏览器 | 是否可用 | 说明 |
| --- | --- | --- |
| Firefox 140+（桌面） | ✅ 支持 | 目标平台 |
| Firefox 128–139 | ❌ 不支持 | 缺少 AMO 要求的 `data_collection_permissions` 支持 |
| Firefox for Android | ❌ 不支持 | 未做适配与测试 |
| Chrome / Edge / Chromium / Brave 等 Chrome 系 | ❌ 不支持 | 清单无 `background.service_worker`，Chrome 系会拒绝加载 MV3 扩展 |
| Safari | ❌ 不支持 | 未做适配 |

需要 Chrome 版请使用上游仓库的 `apps/browser`。

## 相对上游 Chrome 版做了哪些改动

| 项目 | 上游 Chrome 版 | 本目录（Firefox） |
| --- | --- | --- |
| 后台脚本 | `background.service_worker` | `background.scripts`（Firefox 事件页），**去掉** `service_worker` |
| API 命名空间 | `chrome.*` | `src/ext.ts` 统一取 `browser ?? chrome`，全部调用保持 Promise 风格 |
| 主机权限 | 安装即授予 | Firefox MV3 中 `host_permissions` 默认不授予，新增 `permissions.contains/request` 检查与「授予访问权限」按钮 |
| 后台生命周期 | Service Worker | 事件页会被卸载重建，所有消息先 `await ready` 再读取状态，监听器仍在顶层同步注册 |
| 设备名 | `Browser on <platform>` | 识别浏览器：`Firefox on <platform>` |
| AMO 必需字段 | 无 | `browser_specific_settings.gecko.id`、`strict_min_version`、`data_collection_permissions` |

其它改动：`@dsh-remote/crypto` 与 `@dsh-remote/protocol` 中本扩展实际用到的部分（`generateKeyPair`、两个响应 schema）内联到 `src/crypto.ts`、`src/protocol.ts`，校验规则与上游逐字一致。

## 安装（临时加载）

1. 从 [Firefox Release](https://github.com/qinghecyn/ds-harness-remote/releases/latest) 下载 `dsh-remote-browser-firefox-*.zip`。如从源码构建，在本目录运行 `npm install && npm run package`，生成 `build/firefox/`。
2. 打开 `about:debugging#/runtime/this-firefox` → **临时载入附加组件** → 选择下载的 ZIP 或 `build/firefox/manifest.json`。
3. 点击工具栏图标 → 「使用 Web 登录」。首次点击会弹出授权框，**必须允许 `dsh.r2049.cn` 的访问权限**，否则插件无法读取 Web 登录态和设备列表。
   - 若误拒：`about:addons` → 本扩展 → 权限 → 打开 `dsh.r2049.cn` 开关。
4. 已登录 Remote Web 时，插件会读取页面里的账号令牌换取自己的设备凭据，然后列出机器。

> 临时加载的扩展在重启 Firefox 后会消失；正式使用请签名安装（见下）。

## 开发命令

```bash
npm install        # 安装依赖
npm run check      # tsc 类型检查
npm test           # vitest 单元测试
npm run build      # 开发构建（含 sourcemap，输出 dist/）
npm run package    # 发布构建（压缩、无 sourcemap，输出 build/firefox/）
```

## 提交到 addons.mozilla.org

- 可使用 GitHub Release 中的 Firefox ZIP，或运行 `npx web-ext build --source-dir build/firefox` 重新打包。
- 不要用 PowerShell 的 `Compress-Archive` 打包：它写入的 zip 条目使用反斜杠路径，AMO 校验可能不通过。
- 扩展 ID 固定为 `ds-harness-remote@dsh.r2049.cn`，**首次提交前请改成你自己的 ID**，否则会与他人冲突。
- `data_collection_permissions.required` 声明为 `authenticationInfo`：插件会把从 Web 页面读取的账号令牌换取并保存自己的设备凭据，属于必须传输的认证信息。若你 fork 后改变了数据行为，请同步修改该声明。
- `npx web-ext lint --source-dir build/firefox` 结果见下方「校验结果」。

## 目录结构

```
manifest.json        Firefox MV3 清单（事件页后台，无 service_worker）
popup.html/styles.css 弹窗
src/ext.ts           命名空间 shim + 主机权限申请
src/background.ts    事件页后台（授权、刷新、打开主机）
src/ui.ts            弹窗渲染与交互
src/server-api.ts    服务端接口
src/protocol.ts      响应校验 schema（内联自 @dsh-remote/protocol）
src/crypto.ts        设备身份密钥对（内联自 @dsh-remote/crypto）
scripts/package.mjs  发布打包
tests/               vitest 单测
```

## License

MIT（与上游一致）。
