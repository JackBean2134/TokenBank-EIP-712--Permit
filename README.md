# DGY Vault — EIP-2612 Permit · TokenBank · NFT Market

> 基于 Foundry + OpenZeppelin 的 Dgy Token（EIP-2612）、TokenBank（`permitDeposit`）、DgyNFT 与 NFTMarket（EIP-712 白名单 `permitBuy`）全栈项目。

## 目录结构

```text
.
├── contracts/       # Foundry 合约、测试、部署脚本
├── indexer/         # Node.js 事件索引器 + SQLite + REST API + 白名单签名服务
├── frontend/        # React + Vite + wagmi + viem 前端
├── scripts/         # 本地演示辅助脚本
├── design/          # AI 生成的页面设计稿
├── deployments/     # 本地部署输出（运行脚本后生成 local.json）
└── docs/            # 测试日志、演示记录与截图
```

## 快速开始

> 详细步骤、演示账号与截图将在后续提交中补充。

```bash
# 1. 合约测试
cd contracts && forge test -vv

# 2. 启动本地链（终端 A）
anvil

# 3. 部署并初始化演示数据（终端 B）
forge script script/DeployLocal.s.sol:DeployLocal --rpc-url http://127.0.0.1:8545 --broadcast

# 4. 启动索引器（终端 C）
cd indexer && npm install && npm run dev

# 5. 启动前端（终端 D）
cd frontend && npm install && npm run dev
```

## License

MIT