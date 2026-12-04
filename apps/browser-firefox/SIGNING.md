# AMO 签名步骤

当前扩展 ID `ds-harness-remote@dsh.r2049.cn` 在 AMO 上**未被占用**，可首次提交。
Firefox 161 正式版拒绝未签名 XPI，签名是唯一的正式安装途径。

## 1. 注册 AMO 账号并取 API 凭据

1. 打开 <https://addons.mozilla.org/developers/>，用 Mozilla 账号登录（没有就注册）
2. 首次登录要同意开发者协议
3. 进入 <https://addons.mozilla.org/developers/addon/api/key/>
4. 点「生成新的凭据」，页面会给两项：
   - **JWT issuer** → 这是 `WEB_EXT_API_KEY`（形如 `user:123456:xxx`）
   - **JWT secret** → 这是 `WEB_EXT_API_SECRET`

> ⚠️ secret 等同密码。不要写进源码、不要提交 Git、不要贴进聊天。

## 2. 签名（unlisted，不上架商店）

在 `apps/browser-firefox` 目录下：

```bash
export WEB_EXT_API_KEY='user:123456:xxx'
export WEB_EXT_API_SECRET='你的 secret'

npm run package
npm run sign
```

`unlisted` 渠道走自动审核，通常几分钟内就返回已签名的 `.xpi`，输出到 `artifacts/`。

## 3. 安装签名后的 XPI

`about:addons` → 右上角齿轮 → 「从文件安装附加组件」→ 选 `artifacts/` 里的 `.xpi`。

装完重启 Firefox 插件仍然在，这才算真的成功。

---

## 关键约束

| 约束 | 说明 |
|---|---|
| **版本号永久消耗** | 每次签名都会吃掉一个版本号。想重新签名必须先改 `manifest.json` 的 `version`（比如 `0.5.22`），否则 AMO 报版本冲突 |
| **ID 必须固定** | 首次提交后 ID 就锁定了，之后每次上传都得一致 |
| **压缩产物要附源码** | `dist/background.js` 是 esbuild 压缩过的，AMO 可能要求提供源码。已备好 `artifacts/source.zip`（`git archive` 导出，29 个文件） |
| **构建可复现** | 审核员会按你的说明重建并比对产物。在 README 里写清 `npm ci && npm run package` |

### 如果被要求上传源码

```bash
npx web-ext sign \
  --source-dir build/firefox \
  --artifacts-dir artifacts \
  --channel unlisted \
  --upload-source-code artifacts/source.zip
```

### 如果要上架商店（listed）

```bash
npx web-ext sign \
  --source-dir build/firefox \
  --artifacts-dir artifacts \
  --channel listed \
  --upload-source-code artifacts/source.zip \
  --approval-timeout 0
```

`--approval-timeout 0` = 提交后立刻返回，不等审核（人工审核要数小时到数天）。
