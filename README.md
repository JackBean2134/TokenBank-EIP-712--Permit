# DGY Vault — EIP-2612 Permit · TokenBank · NFT Market

> 基于 Foundry + OpenZeppelin 的 **Dgy Token（ERC-20 + EIP-2612 Permit）**、**TokenBank（`permitDeposit` 离线签名存款）**、**DgyNFT** 与 **NFTMarket（EIP-712 白名单 `permitBuy`）** 本地全栈项目：合约、测试、事件索引器（SQLite + REST API + 白名单签名服务）、wagmi 前端与 E2E 演示脚本。

参考项目：[lbc-team/TokenBank · tokenbank-eip712 分支](https://github.com/lbc-team/TokenBank/tree/tokenbank-eip712)（仅参考其 EIP-712 思路，本仓库合约、索引器、前端均为独立实现）。

---

## 1. 功能总览

| 模块 | 位置 | 说明 |
| --- | --- | --- |
| `Dgy` Token | `contracts/src/Dgy.sol` | ERC-20，基于 OpenZeppelin `ERC20Permit` 实现 **EIP-2612**：离线签名 `permit(owner, spender, value, nonce, deadline)` 即可授权，无需单独的 `approve` 交易。初始供应 1,000,000 DGY，Owner 可继续铸造（上限 10,000,000）。 |
| `TokenBank` | `contracts/src/TokenBank.sol` | 支持三种操作：**授权存款** `approve` + `deposit`、**离线签名存款** `permitDeposit(amount, deadline, v, r, s)`（一笔交易完成 Permit 授权 + 划转，无需先 approve）、**取款** `withdraw`。 |
| `DgyNFT` | `contracts/src/DgyNFT.sol` | 项目方发行的 ERC-721 系列 **DGY Genesis Pass**，部署脚本铸造 #1、#2、#3，Token URI 指向索引器元数据 API。 |
| `NFTMarket` | `contracts/src/NFTMarket.sol` | 以 DGY 计价的固定价格 NFT 市场：`list` / `cancelListing` / 公开购买 `buyNFT` / **白名单离线签名购买 `permitBuy`**（EIP-712）。 |
| 事件索引器 + API | `indexer/` | Node.js（ESM）轮询 Anvil 事件 → SQLite（`node:sqlite`）→ Express REST API；同时提供 **EIP-712 白名单签名服务**（`POST /api/whitelist/sign`）与 NFT 元数据 API。 |
| wagmi 前端 | `frontend/` | React 19 + Vite + wagmi 2 + viem 2 + TanStack Query：连接 MetaMask、授权存款、普通存款、**Permit 签名存款**、取款、**白名单 Permit 购买 NFT**、上架/下架 NFT、展示索引器中的链上转账记录。 |
| 页面设计 | `design/` | AI 生成的设计稿 `design/dgy-vault-dashboard.png` + 设计说明 `design/README.md`，前端按设计稿实现。 |
| 测试与日志 | `contracts/test/`、`docs/` | Foundry 44 个测试；`docs/test-output.log`（合约测试日志）、`docs/e2e-demo.log`（真实 Anvil + 索引器 E2E 日志）、`docs/screenshots/`（页面截图）。 |

---

## 2. 核心流程

### 2.1 Dgy Token：EIP-2612 Permit（`Dgy.sol`）

- EIP-712 domain：`{ name: "Dgy Token", version: "1", chainId: 31337, verifyingContract: <Dgy> }`
- 类型：`Permit(address owner, address spender, uint256 value, uint256 nonce, uint256 deadline)`
- 用户离线签出 `(v, r, s)` 后，任何人都可以代调 `permit(...)` 写入 allowance，或直接由合约在业务函数里调用 `IERC20Permit(token).permit(...)`（见 `TokenBank.permitDeposit`）。
- 安全约束：nonce 自动递增防重放、deadline 过期 revert、`owner` 必须与签名者一致（由 OpenZeppelin `ERC20Permit` 校验）。

### 2.2 TokenBank：`deposit` / `permitDeposit` / `withdraw`

| 函数 | 需要先 approve？ | 链上交易数 | 说明 |
| --- | --- | --- | --- |
| `deposit(amount)` | 是（`approve(tokenBank, amount)`） | 2 笔 | 经典路径，`safeTransferFrom` 拉取 DGY。 |
| `permitDeposit(amount, deadline, v, r, s)` | **否** | **1 笔** | 先 `permit(msg.sender, address(this), amount, deadline, v, r, s)`，再 `safeTransferFrom`；`permit` 失败统一 revert `PermitFailed()`。 |
| `withdraw(amount)` | — | 1 笔 | 扣减 `balances[msg.sender]` 与 `totalDeposits` 后转回 DGY（受 `nonReentrant` 保护）。 |

事件：`Deposit(user, amount)`、`PermitDeposit(user, amount, deadline)`、`Withdraw(user, amount)`，由索引器写入 SQLite `activities` 表。

### 2.3 NFTMarket：白名单 `permitBuy` 流程

白名单的实现方式是 **项目方离线签名授权**：链上不存白名单列表，只有白名单买家能从签名服务拿到项目方签名；合约用 ECDSA 恢复签名者并与 `whitelistSigner` 比对，伪造或非白名单地址的签名会 revert。

```text
项目方签名服务（indexer，默认 Anvil #0，与 NFTMarket.whitelistSigner 一致）
        │  ① POST /api/whitelist/sign { buyer, tokenId }
        │     - buyer 不在 WHITELISTED_BUYERS → 403 BUYER_NOT_WHITELISTED
        │     - NFT 未上架 → 409 LISTING_NOT_ACTIVE
        │     - 读取链上 listing.price 与 whitelistNonces[buyer]
        ▼
白名单买家拿到 EIP-712 WhitelistPermit 签名（domain: DgyNFTMarket / 1）
WhitelistPermit(address buyer, uint256 tokenId, uint256 price, uint256 deadline, uint256 nonce)
        │  ② 买家 `approve(NFTMarket, price)`（DGY）
        │  ③ 买家调用 `permitBuy(tokenId, deadline, signature)`，msg.value = price
        ▼
NFTMarket.permitBuy：
  - listing 必须 active；deadline 未过期；msg.value == listing.price
  - 用 (buyer=msg.sender, tokenId, listing.price, deadline, whitelistNonces[msg.sender])
    计算 EIP-712 digest 并 tryRecover(signature)
  - 恢复失败 → InvalidSignature；恢复地址 != whitelistSigner → NotWhitelisted
  - 消耗 nonce（+1）→ 支付 DGY 给卖家 → NFT 从托管转给买家 → 关闭 listing
```

> 说明：`permitBuy` 的链上校验点是"**签名必须来自项目方 `whitelistSigner`**"，而"谁有资格拿签名"由签名服务的 `WHITELISTED_BUYERS` 白名单控制；两处共同构成完整白名单机制。公开购买入口 `buyNFT(tokenId)` 仍然对所有人开放，与白名单购买形成对比。

---

## 3. 快速开始（WSL / Ubuntu + Foundry）

### 3.1 环境要求

- Foundry（`forge` / `anvil` / `cast`，本仓库在 Foundry 1.10 / 1.11 验证）
- Node.js ≥ 22（索引器使用内置 `node:sqlite`；`.env` 中可调整其余配置）
- npm、MetaMask 浏览器扩展

```bash
git clone https://github.com/JackBean2134/TokenBank-EIP-712--Permit.git
cd TokenBank-EIP-712--Permit

# 如工具不在 PATH 中（按本机安装位置调整）
export PATH="$HOME/.local/node/bin:$HOME/.foundry/bin:$PATH"
```

### 3.2 运行合约测试

```bash
cd contracts
forge test -vv
```

当前结果：**4 个测试套件、44 个测试全部通过**（`Dgy` 10、`TokenBank` 11、`DgyNFT` 5、`NFTMarket` 18）。完整日志见 [`docs/test-output.log`](./docs/test-output.log)，其中包含 Token 存款 / `permitDeposit` / 取款、Dgy `permit` 后转账、`buyNFT` 与 `permitBuy` 的 `Token transfer` / `NFT transfer` 断言日志。

### 3.3 启动本地链并部署

```bash
# 终端 A：本地 Anvil（chainId 31337）
anvil --host 127.0.0.1 --port 8545 --chain-id 31337

# 终端 B：部署 + 写入演示数据（同时生成 deployments/local.json）
cd contracts
forge script script/DeployLocal.s.sol:DeployLocal \
  --rpc-url http://127.0.0.1:8545 --broadcast --offline
```

`DeployLocal.s.sol` 会：部署 4 个合约 → 给 deployer 铸造 NFT #1/#2/#3 → 上架 #1（100 DGY）与 #2（250 DGY），#3 留作 UI 上架演示 → 给 Anvil #1 转 5,000 DGY（白名单买家）、Anvil #2 转 1,500 DGY（非白名单买家）。

### 3.4 启动索引器 / API / 签名服务

```bash
# 终端 C
cd indexer
npm install
npm start        # http://127.0.0.1:8787
```

默认配置见 `indexer/.env.example`：RPC `http://127.0.0.1:8545`、SQLite `indexer/data/indexer.db`、轮询 1500ms、签名者 Anvil #0、白名单默认仅 Anvil #1、签名有效期 1800s。

### 3.5 启动前端

```bash
# 终端 D
cd frontend
npm install
npm run dev      # http://127.0.0.1:5173
```

前端默认使用与 `DeployLocal.s.sol` 一致的 Anvil(31337) 确定性部署地址；如需覆盖，复制 `frontend/.env.example` 为 `frontend/.env` 修改 `VITE_*` 变量。

### 3.6 MetaMask 连接本地节点

1. 在 MetaMask 中新建网络 **Anvil Local**：RPC `http://127.0.0.1:8545`，Chain ID `31337`，货币符号 `ETH`。
2. 导入 Anvil 默认助记词 `test test test test test test test test test test test junk`（或单独导入下面的演示私钥），切换到 **Anvil #1** 账户。
3. 打开 `http://127.0.0.1:5173`，点击右上角 **连接 MetaMask**，在 MetaMask 中确认连接与网络切换。
4. 在 **Token Bank** 卡片输入金额（或点快捷金额）：
   - **授权** → MetaMask 确认 `DGY.approve(TokenBank, amount)`；随后 **存款** → 确认 `TokenBank.deposit(amount)`。
   - **Permit 签名存款** → 先签 `eth_signTypedData_v4`（EIP-712 `Permit`，离线、不消耗 Gas、不弹交易），再确认一笔 `TokenBank.permitDeposit(amount, deadline, v, r, s)`。
   - **取款** → 确认 `TokenBank.withdraw(amount)`。
5. 在 **DGY Genesis Pass** 卡片：
   - 白名单账户（Anvil #1）点击 **Permit 购买**：前端先向 `POST /api/whitelist/sign` 申请项目方离线签名（页面会展示 voucher 的 buyer / tokenId / nonce / deadline / signature / signer），再自动检查 DGY allowance（不足则先 `approve`），最后发送 `permitBuy(tokenId, deadline, signature)`，`msg.value = price`。
   - **公开购买** 走 `buyNFT(tokenId)`；**上架出售 / 下架** 走 `approve(ERC721)` + `list` / `cancelListing`。
6. 底部 **链上转账记录** 自动轮询索引器 API，展示 `存款 / Permit 存款 / 取款 / NFT 购买` 四类记录，支持「仅看我」与类型筛选。

### 3.7 一键 E2E 演示脚本（可选）

在 Anvil + 部署 + 索引器均已启动的前提下：

```bash
cd indexer
npm run e2e          # 等价于 node scripts/e2e-demo.mjs
# 生成/更新日志：
npm run e2e | tee ../docs/e2e-demo.log
```

脚本使用 `viem` 直接驱动真实本地链，完成并断言：

1. Anvil #1 `approve` + `deposit` 120 DGY；
2. Anvil #1 离线签名 EIP-2612 Permit 后调用 `permitDeposit` 存入 80 DGY（此前 allowance 为 0，证明无需 approve）；
3. Anvil #1 `withdraw` 50 DGY；
4. Anvil #1 签 Permit 授权 Anvil #2，Anvil #2 调 `permit` + `transferFrom` 转走 20 DGY；
5. API 为白名单 Anvil #1 签发 EIP-712 凭证 → `permitBuy` 以 100 DGY 购买 NFT #1；
6. 非白名单 Anvil #2：API 返回 `403 BUYER_NOT_WHITELISTED`；用自己伪造的凭证调 `permitBuy` 模拟执行 revert `NotWhitelisted`；
7. deployer 上架 NFT #3（180 DGY）后取消，NFT 退回钱包；
8. 轮询 `/api/health` 等待索引器同步，校验 `/api/activity`（4 条）、`/api/token-transfers`（8 笔）、`/api/nft-transfers`（8 笔）与 `/api/stats` 汇总。

完整输出见 [`docs/e2e-demo.log`](./docs/e2e-demo.log)，末行 `ALL E2E CHECKS PASSED ✔`。

---

## 4. 本地演示账号

> 以下全部是 Anvil 公开测试私钥，**仅用于本地演示，切勿用于真实资产**。

| 角色 | 地址 | 私钥 |
| --- | --- | --- |
| Anvil #0 · deployer / NFT 白名单签名者 | `0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266` | `0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80` |
| Anvil #1 · 白名单买家（E2E 主角） | `0x70997970C51812dc3A010C7d01b50e0d17dc79C8` | `0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d` |
| Anvil #2 · 非白名单买家 | `0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC` | `0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a` |

确定性部署地址（chainId 31337）：

| 合约 | 地址 |
| --- | --- |
| `Dgy` Token | `0x5FbDB2315678afecb367f032d93F642f64180aa3` |
| `TokenBank` | `0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512` |
| `DgyNFT` | `0x9fE46736679d2D9a65F0992F2272dE9f3c7fa6e0` |
| `NFTMarket` | `0xCf7Ed3AccA5a467e9e704C703E8D87F634fB0Fc9` |

---

## 5. 索引器与 API

目录：`indexer/src/`

- `indexer.js`：按区块区间拉取 `TokenBank.Deposit / PermitDeposit / Withdraw`、`NFTMarket.Purchased`、`Dgy.Transfer`、`DgyNFT.Transfer`，在 SQLite 事务中写入 `activities`、`token_transfers`、`nft_transfers`；带链重置检测（区块哈希变化自动清库重扫）。
- `db.js`：`node:sqlite` 建表与行映射。
- `server.js`：Express REST API 与 EIP-712 白名单签名服务。

| 方法与路径 | 说明 |
| --- | --- |
| `GET /api/health` | 索引器状态、最新/已索引区块、数据库行数、签名者配置 |
| `GET /api/stats` | 各类业务量汇总（存款、Permit 存款、取款、NFT 购买） |
| `GET /api/activity?limit=&offset=&type=&user=` | 前端转账记录表数据源；`type` 支持 `deposit,permit_deposit,withdraw,nft_purchase` |
| `GET /api/token-transfers?limit=&offset=&context=&address=` | DGY `Transfer` 明细（`context`：`mint/seed/bank/market/nft_payment/wallet`） |
| `GET /api/nft-transfers?limit=&offset=&context=&address=` | ERC-721 `Transfer` 明细（`context`：`mint/escrow/purchase/cancel_return`） |
| `GET /api/whitelist/status?buyer=0x...` | 查询地址是否在白名单、签名者是否一致、链上 `whitelistNonces` |
| `POST /api/whitelist/sign` | 入参 `{ buyer, tokenId }`；白名单买家返回 EIP-712 `WhitelistPermit` 签名凭证；非白名单 `403 BUYER_NOT_WHITELISTED`；未上架 `409 LISTING_NOT_ACTIVE` |
| `GET /api/nft/metadata/:id` | DGY Genesis Pass 元数据（含 `image`、`Tier` 属性） |

---

## 6. 前端（`frontend/`）

- 技术栈：React 19、Vite 7、TypeScript、wagmi 2、viem 2、TanStack Query 5、lucide-react；无额外 UI 框架，样式集中在 `src/styles.css`。
- 设计稿：[`design/dgy-vault-dashboard.png`](./design/dgy-vault-dashboard.png)，设计到实现的映射见 [`design/README.md`](./design/README.md)。
- 钱包：`injected` 连接器（优先 MetaMask）+ 自定义 `Anvil Local (31337)` 链；错误链时顶部显示切换横幅，并在连接后自动尝试切换。
- 读链上数据：`useVaultData`（DGY 余额、银行存款、allowance、Permit nonce、ETH 余额、`totalDeposits`）、`useNfts`（`totalSupply` / `ownerOf` / `listings` / `tokenURI` + 元数据 API）。
- 读索引器：`useHealth`、`useActivity`、`useWhitelistStatus`；写操作统一经 `ToastProvider` 展示 pending → success / error 及交易哈希。
- 主要文件：

```text
frontend/src/
├── abis/            # 最小可用 ABI（as const）
├── config/          # contracts.ts（地址/链/API 默认值）、wagmi.ts（wagmi config）
├── lib/             # format.ts、api.ts（REST 封装 + 错误类型）、errors.ts（错误中文化）
├── hooks/           # useWalletActions、useVaultData、useNfts、useIndexer
├── components/      # Header、Hero、TokenBankPanel、NftGallery、ActivityTable、ToastProvider、LogoMark
├── App.tsx          # 页面编排 + 错链横幅 + 页脚
├── main.tsx         # WagmiProvider + QueryClientProvider + ToastProvider
└── styles.css
frontend/public/nft/{1,2,3}.svg   # 三张 DGY Genesis Pass 封面（Emerald / Aurora / Verdant）
```

### 页面截图（本机 Anvil 31337 + 索引器真实数据）

断连态（NFT 区域为预览卡；底部记录已由索引器 API 返回）：

![disconnected](./docs/screenshots/01-disconnected.png)

连接态（账户 Anvil #1：钱包 4,730 DGY、银行存款 150 DGY、持有 NFT #1、NFT #2 在售、白名单状态为绿、4 条链上记录）：

![connected](./docs/screenshots/02-connected.png)

真实 MetaMask 扩展连接本地节点（MetaMask 13.61 + Chrome for Testing，隔离 profile 导入 Anvil 助记词、添加 `Anvil Local` 网络并选中 Anvil #1 后，由 wagmi 前端发起连接；右下角 toast 显示 `MetaMask 已连接 · 0x7099…79C8 · Anvil Local`。此图截自本地早期构建，NFT 卡片标题省略号截断问题已在最终版修复）：

![metamask connected](./docs/screenshots/06-metamask-connected.png)

NFT 市场局部：

![nft market](./docs/screenshots/04-nft-market.png)

链上转账记录局部：

![activity](./docs/screenshots/05-activity-records.png)

> 截图说明：`02 / 04 / 05` 连接态截图是在无 MetaMask 扩展的 Linux 截图环境中，通过注入只读 EIP-1193 provider（固定返回 Anvil #1 账户）由 wagmi 正常连接后渲染的；页面上的余额、NFT 归属、白名单状态与转账记录均来自真实运行的本地 Anvil 与索引器 SQLite。`06-metamask-connected.png` 则是真实 MetaMask 扩展（导入 Anvil 助记词、添加 `Anvil Local` 网络）与本地 Anvil 节点连接后的前端实拍。受限环境未能自动点击 MetaMask 13 侧边栏中的交易确认按钮，签名/发交易请按 3.6 节在浏览器中手动确认；链上交易逻辑已由 `docs/e2e-demo.log` 与 `docs/test-output.log` 验证。

---

## 7. 测试与验收对照

| 要求 | 对应内容 |
| --- | --- |
| Dgy Token 使用 EIP-2612（可基于 OpenZeppelin） | `contracts/src/Dgy.sol` 继承 `ERC20Permit`；`test/Dgy.t.sol` 覆盖离线签名转账、过期、重放、错误签名者、fuzz 金额 |
| TokenBank 授权存款 / `permitDeposit` / 取款 | `contracts/src/TokenBank.sol`；`test/TokenBank.t.sol`（11 项） |
| NFT 合约 | `contracts/src/DgyNFT.sol`；`test/DgyNFT.t.sol`（5 项） |
| NFTMarket + 白名单 `permitBuy`（项目方签名 → 合约验签 → 非白名单 revert） | `contracts/src/NFTMarket.sol`；`test/NFTMarket.t.sol`（18 项，含 `NotWhitelisted`、`InvalidSignature`、`SignatureExpired`、nonce 重放等） |
| wagmi 前端：连接钱包、授权存款、取款、展示转账记录 | `frontend/src/components/Header.tsx`、`TokenBankPanel.tsx`、`ActivityTable.tsx` |
| 前端离线签名授权存款（Permit） | `TokenBankPanel.handlePermitDeposit`：`signTypedDataAsync` → `permitDeposit` |
| 前端白名单 `permitBuy` | `NftGallery.handlePermitBuy`：`POST /api/whitelist/sign` → `approve`（按需）→ `permitBuy` |
| AI 设计稿并据此开发 | `design/dgy-vault-dashboard.png`、`design/README.md`、`docs/screenshots/` |
| 索引器自动监听事件更新数据库，前端通过 API 查询 | `indexer/src/*`，`docs/e2e-demo.log` PART 8 |
| Token 存款与 NFT 购买成功测试用例 | `contracts/test/TokenBank.t.sol`、`contracts/test/NFTMarket.t.sol`；`docs/test-output.log` |
| 可看到 Token 及 NFT 转移的测试日志/截图 | `docs/test-output.log`（`Token transfer` / `NFT transfer` 行）、`docs/e2e-demo.log`、`docs/screenshots/05-activity-records.png` |

重新生成 `docs/test-output.log`：

```bash
cd contracts
forge test -vv 2>&1 | tee ../docs/test-output.log
```

---

## 8. 常见问题

- **`VITE_*` 地址与部署不一致**：重新运行部署后 `deployments/local.json` 会更新；Anvil 默认确定性地址不变。如自定义了 `PRIVATE_KEY` 或更换链，请同步修改 `frontend/.env`。
- **索引器启动报 `Deployment file not found`**：先执行 3.3 的部署步骤生成 `deployments/local.json`，再在 `indexer/` 下启动。
- **重启 Anvil 后记录重复或页面数据对不上**：索引器会检测区块哈希变化并清空 SQLite 重新扫描；也可以删除 `indexer/data/indexer.db*` 后重启。
- **MetaMask 连接后页面提示错链**：点击顶部横幅「立即切换网络」或在 MetaMask 中手动切到 Chain ID `31337`。
- **`npm install` 慢**：可自备镜像，但注意个别镜像可能缺少新版传递依赖（如 `@solana/errors`），此时对缺少的包回退官方源。
- **Node 版本**：索引器声明 `node >= 24`，在 Node 22.24 上亦可运行（`node:sqlite` 为实验特性，会打印一次 ExperimentalWarning）。

---

## 9. License

MIT