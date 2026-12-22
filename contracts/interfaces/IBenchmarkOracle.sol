// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

/// @title Resource benchmark price source
/// @notice Prices are public, quoted in USD per resource unit with 6 decimals.
interface IBenchmarkOracle {
    struct Round {
        uint32 price;
        uint64 updatedAt;
    }

    /// @notice Inclusive bounds. No round can ever be recorded outside them.
    function minPrice() external view returns (uint32);

    function maxPrice() external view returns (uint32);

    /// @notice Rounds are numbered from 1 with strictly increasing timestamps.
    function latestRoundId() external view returns (uint256);

    function getRound(uint256 roundId) external view returns (Round memory);
}
