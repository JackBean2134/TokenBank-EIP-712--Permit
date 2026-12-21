# DGY Vault — AI 页面设计稿

![DGY Vault dashboard concept](./dgy-vault-dashboard.png)

本设计稿由 AI 图像生成工具（Seedream 5.5）根据以下产品 brief 生成，并作为 `frontend/` 的视觉与布局依据：

- **产品定位**：面向 DGY 持有者的链上资产台，把 Token Bank 与 NFT 白名单市场放在同一屏。
- **视觉语言**：暖象牙白底色、墨黑正文、森林绿主色、青柠绿强调色；大圆角白色卡片、细描边、底部有机波浪收尾。
- **信息架构**：
  - 顶部：品牌 `DGY VAULT`、锚点导航、`ANVIL · 31337` 网络胶囊、`连接 MetaMask` 主按钮。
  - 左侧：大标题「你的 DGY，一站管理」+ 钱包余额 / 银行存款两张带迷你趋势线的 KPI 卡。
  - 中上：`Token Bank` 主卡，金额输入框 + 授权、存款、Permit 签名存款、取款四个动作。
  - 右上：`DGY Genesis Pass` NFT 卡片，三张翡翠青柠几何封面、白名单徽章与 Permit 购买按钮。
  - 底部：通栏「链上转账记录」，带索引器 LIVE 状态、类型胶囊、地址、金额、交易哈希与时间。

## 设计到实现的映射

| 设计稿元素 | 前端实现 |
| --- | --- |
| 象牙白背景 / 波浪底纹 | `frontend/src/styles.css` 背景渐变 + `.footer-waves` 装饰 |
| KPI 卡与迷你趋势图 | `Hero` 组件内的两张 KPI 卡（`frontend/src/components/Hero.tsx`），数据来自链上 `balanceOf` 与 `TokenBank.balances` |
| Token Bank 四动作 | `TokenBankPanel`：`approve`、`deposit`、EIP-712 签名 + `permitDeposit`、`withdraw` |
| NFT 封面与白名单购买 | `NftGallery` + `frontend/public/nft/*.svg`，调用后端签名服务后执行 `permitBuy` |
| 链上转账记录表 | `ActivityTable`，轮询 `GET /api/activity`，索引器自动写入 SQLite |
| 网络胶囊 / 钱包按钮 | `Header`，wagmi `useConnect` / `useSwitchChain` |

实现后的页面截图（连接态）见 [`../docs/screenshots/02-connected.png`](../docs/screenshots/02-connected.png)。