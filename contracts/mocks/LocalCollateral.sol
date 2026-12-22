// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {ERC7984} from "@openzeppelin/confidential-contracts/token/ERC7984/ERC7984.sol";
import {ERC7984ERC20Wrapper} from "@openzeppelin/confidential-contracts/token/ERC7984/extensions/ERC7984ERC20Wrapper.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @notice Local development stand-in for the USDCMock already deployed on BNB testnet.
contract LocalUSDC is ERC20("USD Coin (Local)", "USDC") {
    function decimals() public pure override returns (uint8) {
        return 6;
    }

    function mint(address to, uint256 amount) external {
        require(amount <= 1_000_000e6, "mint cap");
        _mint(to, amount);
    }
}

/// @notice Local development stand-in for Zama's cUSDCMock. Never deployed on a public network.
contract LocalConfidentialUSDC is ZamaBscConfig, ERC7984ERC20Wrapper {
    constructor(
        IERC20 token
    ) ERC7984("Confidential USDC (Local)", "cUSDC", "") ERC7984ERC20Wrapper(token) {}
}
