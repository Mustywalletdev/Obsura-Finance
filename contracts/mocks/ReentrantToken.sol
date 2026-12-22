// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {euint64} from "@fhevm/solidity/lib/FHE.sol";

interface IHouse {
    function settlePosition(uint256 positionId) external;
}

/// @notice Test-only collateral token that calls back into the clearinghouse during a transfer.
contract ReentrantToken {
    address private _house;

    function decimals() external pure returns (uint8) {
        return 6;
    }

    function arm(address house) external {
        _house = house;
    }

    function confidentialTransfer(address, euint64 amount) external returns (euint64) {
        IHouse(_house).settlePosition(1);
        return amount;
    }
}
