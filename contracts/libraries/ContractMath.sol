// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

/// @title Public per-unit contract arithmetic
/// @notice Works only on public inputs (benchmark price and market parameters). Everything that depends
/// on a trader's size is computed under FHE in the clearinghouse by multiplying these per-unit values.
library ContractMath {
    uint256 internal constant BPS = 10_000;

    /// @notice `price * bps / 10_000`, rounded up in the protocol's favour. The only rounding in the system.
    /// @dev Fits in uint32 because `price` is uint32 and `bps <= 10_000`.
    function perUnit(uint32 price, uint16 bps) internal pure returns (uint64) {
        return uint64((uint256(price) * bps + BPS - 1) / BPS);
    }

    /// @notice Absolute price move and whether it favours longs (`false` for no move, where PnL is zero).
    function move(uint32 entryPrice, uint32 price) internal pure returns (uint64 distance, bool up) {
        up = price > entryPrice;
        distance = up ? price - entryPrice : entryPrice - price;
    }
}
