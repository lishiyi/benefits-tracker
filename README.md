# CardPerk — 信用卡周期福利与卡券有效期雷达

CardPerk 是一款**纯前端、本地优先（Local-First）、零后端**的信用卡福利与卡券追踪应用，部署在 GitHub Pages，支持作为 PWA 安装到手机主屏幕，并通过私有 GitHub Gist 实现跨设备双向同步。

## 核心特性

- **到期雷达（Dashboard）**：按剩余天数自动聚合待用福利与未过期卡券，分为紧急（≤7 天）、提醒（8–30 天）、常规（>30 天）三档，支持一键全额核销、部分核销与本周期跳过。
- **卡片与回本追踪（Cards）**：内置主流高年费信用卡预设模板，支持自定义年费、持卡周年日（含 `02-29` 闰年边界处理）、单卡年度回本进度与归档管理。
- **卡券包（Vouchers）**：集中管理房券（FNC）、航司 Credit、礼品卡与优惠券，自动识别并归档已过期卡券。
- **隐私与数据安全**：所有财务数据仅保存在浏览器 `localStorage` 中，无任何第三方统计或遥测；支持本地 JSON 导入导出（严格 Schema 校验）及私有 GitHub Gist 双向同步。
- **增量 PWA 更新**：基于 `vite-plugin-pwa` 与三层增量 Service Worker（`shell` / `chunks` / `media`）及 `version.json` 哈希校验，发布新版本时仅拉取变更的增量资源。

---

## 本地开发与验证

需要 **Node.js 22+** 与 npm：

```bash
# 1. 安装依赖
npm install

# 2. 启动本地开发服务器
npm run dev

# 3. 运行类型检查、单元测试与生产构建
npm run typecheck && npm run test && npm run build

# 4. 本地预览生产构建产物
npm run preview
```

### 自定义部署路径

默认构建使用相对路径 `base: './'`，可直接部署到 GitHub Pages 子路径（如 `/benefits-tracker/`）或任意静态托管目录。如需显式指定根路径，可通过环境变量覆盖：

```bash
VITE_BASE_PATH=/benefits-tracker/ npm run build
```

---

## GitHub Pages 自动部署配置

仓库已内置 `.github/workflows/deploy.yml`：
- 向 `main` 分支提交 PR 或推送代码时，自动执行 `npm run typecheck && npm run test && npm run build`。
- 仅当 `main` 分支所有检查全部通过后，自动打包 `dist/` 并部署至 GitHub Pages。

首次启用 GitHub Pages 的步骤：
1. 打开 GitHub 仓库的 **Settings** → **Pages**。
2. 在 **Build and deployment** → **Source** 下拉菜单中选择 **GitHub Actions**。
3. 推送任意提交至 `main` 分支（或在 **Actions** 页面手动触发 `Deploy to GitHub Pages` workflow），等待构建完成即可访问线上站点。

---

## 手机添加至主屏幕（PWA）

CardPerk 已配置 Web App Manifest（`display: standalone`）、SVG 应用图标与 iOS 底部安全区适配（`env(safe-area-inset-bottom)`）：

- **iOS（Safari）**：
  1. 使用 Safari 打开部署后的站点链接。
  2. 点击底部工具栏的 **分享** 按钮（方框向上箭头）。
  3. 向下滑动选择 **添加到主屏幕**，确认名称 `CardPerk` 后点击 **添加**。
- **Android（Chrome）**：
  1. 使用 Chrome 打开部署后的站点链接。
  2. 点击右上角菜单，选择 **安装应用** 或 **添加到主屏幕**。

---

## GitHub Private Gist 跨设备同步

如需在手机与电脑之间同步数据，可在应用的 **设置 → 云端同步（GitHub Private Gist）** 中配置：

1. **创建最小权限 Token**：
   - 前往 GitHub **Settings → Developer settings → Personal access tokens → Tokens (classic)**（或 Fine-grained token 中仅授权 Gists）。
   - 仅勾选 **`gist`** 权限，生成 Personal Access Token（PAT）。
2. **首次绑定**：
   - 在 CardPerk 设置页粘贴 PAT。
   - 若尚未创建同步文件，点击 **新建私有 Gist 并上传**，系统会创建仅自己可见的 Private Gist（文件名 `cardperk-data.json`）并自动填入 `Gist ID`。
   - 在另一台设备上输入相同的 PAT 和 `Gist ID`，点击 **从云端拉取** 即可同步。
3. **安全与冲突保护**：
   - PAT 与 `Gist ID` 仅保存在本地隔离键 `cardperk:gist-sync-config` 中，**永远不会**被写入导出的 JSON 备份或上传到 Gist。
   - 推送或拉取前会自动对比本地与云端的 `lastModified` 时间戳与内容摘要，检测到冲突时会弹出对比确认框，避免误覆盖数据。
