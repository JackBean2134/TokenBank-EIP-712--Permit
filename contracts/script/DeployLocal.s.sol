// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Script} from "forge-std/Script.sol";
import {console2} from "forge-std/console2.sol";
import {Dgy} from "../src/Dgy.sol";
import {TokenBank} from "../src/TokenBank.sol";
import {DgyNFT} from "../src/DgyNFT.sol";
import {NFTMarket} from "../src/NFTMarket.sol";

/// @notice Deploys the full local demo and writes ../deployments/local.json.
/// @dev Defaults to Anvil account #0. Override PRIVATE_KEY, NFT_METADATA_BASE if needed.
///      Demo seed:
///        - 1,000,000 DGY minted to deployer
///        - 5,000 DGY sent to Anvil #1 (whitelisted demo buyer)
///        - 1,500 DGY sent to Anvil #2 (non-whitelisted demo buyer)
///        - DGY Genesis Pass #1, #2, #3 minted to deployer
///        - #1 listed for 100 DGY, #2 listed for 250 DGY, #3 kept unlisted for UI listing demo
contract DeployLocal is Script {
    uint256 internal constant ANVIL_ACCOUNT_0_PK =
        0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80;
    address internal constant ANVIL_ACCOUNT_1 = 0x70997970C51812dc3A010C7d01b50e0d17dc79C8;
    address internal constant ANVIL_ACCOUNT_2 = 0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC;

    function run() external {
        uint256 deployerPk = vm.envOr("PRIVATE_KEY", ANVIL_ACCOUNT_0_PK);
        address deployer = vm.addr(deployerPk);
        string memory metadataBase =
            vm.envOr("NFT_METADATA_BASE", string("http://127.0.0.1:8787/api/nft/metadata/"));
        uint256 startBlock = block.number;

        vm.startBroadcast(deployerPk);

        Dgy token = new Dgy();
        TokenBank bank = new TokenBank(address(token));
        DgyNFT nft = new DgyNFT();
        NFTMarket market = new NFTMarket(address(token), address(nft), deployer);

        for (uint256 tokenId = 1; tokenId <= 3; tokenId++) {
            nft.mint(deployer, string.concat(metadataBase, vm.toString(tokenId)));
        }

        // Seed NFT listings #1 and #2. #3 remains unlisted so the owner can list it from the UI.
        nft.approve(address(market), 1);
        market.list(1, 100 ether);
        nft.approve(address(market), 2);
        market.list(2, 250 ether);

        // Seed demo buyers with DGY so MetaMask accounts can immediately deposit or buy.
        token.transfer(ANVIL_ACCOUNT_1, 5_000 ether);
        token.transfer(ANVIL_ACCOUNT_2, 1_500 ether);

        vm.stopBroadcast();

        string memory obj = "deployment";
        vm.serializeUint(obj, "chainId", block.chainid);
        vm.serializeAddress(obj, "deployer", deployer);
        vm.serializeAddress(obj, "dgyToken", address(token));
        vm.serializeAddress(obj, "tokenBank", address(bank));
        vm.serializeAddress(obj, "dgyNFT", address(nft));
        vm.serializeAddress(obj, "nftMarket", address(market));
        vm.serializeAddress(obj, "whitelistSigner", deployer);
        vm.serializeAddress(obj, "demoWhitelistedBuyer", ANVIL_ACCOUNT_1);
        vm.serializeAddress(obj, "demoNonWhitelistedBuyer", ANVIL_ACCOUNT_2);
        vm.serializeString(obj, "nftMetadataBase", metadataBase);
        string memory json = vm.serializeUint(obj, "startBlock", startBlock);
        vm.writeJson(json, "../deployments/local.json");

        console2.log("Dgy Token   :", address(token));
        console2.log("TokenBank   :", address(bank));
        console2.log("DgyNFT      :", address(nft));
        console2.log("NFTMarket   :", address(market));
        console2.log("WhitelistSigner:", deployer);
        console2.log("Deployment JSON written to ../deployments/local.json");
    }
}