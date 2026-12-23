// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Ownable, Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {IBenchmarkOracle} from "./interfaces/IBenchmarkOracle.sol";

/// @title Simulated price benchmark
/// @notice TESTNET ONLY. Every price here is simulated; there is no link to real market data.
/// One contract is deployed for each resource, named in {description}.
/// Reporters publish chosen prices. Anyone may call {advanceSimulation}, which takes a small
/// pseudo-random step the caller does not choose, so a reviewer can move the benchmark without a role.
contract SimulatedBenchmarkOracle is IBenchmarkOracle, Ownable2Step {
    uint256 public constant BPS = 10_000;
    /// @notice Largest move a reporter may publish in one round.
    uint256 public constant MAX_REPORT_DEVIATION_BPS = 2_500;
    /// @notice Largest move of one simulation step.
    uint256 public constant MAX_STEP_BPS = 300;
    uint256 public constant MIN_STEP_INTERVAL = 30 seconds;

    bool public constant isSimulated = true;
    string public description;

    uint32 public immutable minPrice;
    uint32 public immutable maxPrice;

    mapping(address account => bool) public isReporter;
    Round[] private _rounds;

    event ReporterSet(address indexed account, bool allowed);
    event PriceUpdated(uint256 indexed roundId, uint32 price, uint64 updatedAt, bool reported);

    error InvalidBounds();
    error InvalidHistory();
    error InvalidPrice(uint256 price);
    error DeviationTooLarge(uint256 previous, uint256 next);
    error NotReporter(address account);
    error UpdateTooSoon();
    error UnknownRound(uint256 roundId);

    /// @param history Simulated back-history, oldest first, strictly before or at deployment time.
    constructor(
        address owner_,
        string memory description_,
        uint32 minPrice_,
        uint32 maxPrice_,
        Round[] memory history
    ) Ownable(owner_) {
        require(minPrice_ > 0 && minPrice_ < maxPrice_, InvalidBounds());
        require(history.length > 0, InvalidHistory());
        description = description_;
        minPrice = minPrice_;
        maxPrice = maxPrice_;
        uint64 previous;
        for (uint256 i = 0; i < history.length; i++) {
            Round memory round = history[i];
            require(round.updatedAt > previous && round.updatedAt <= block.timestamp, InvalidHistory());
            _requireInBounds(round.price);
            previous = round.updatedAt;
            _rounds.push(round);
        }
        isReporter[owner_] = true;
        emit ReporterSet(owner_, true);
    }

    function setReporter(address account, bool allowed) external onlyOwner {
        isReporter[account] = allowed;
        emit ReporterSet(account, allowed);
    }

    /// @notice Publishes a chosen simulated price. Reporter only.
    function reportPrice(uint32 price) external {
        require(isReporter[msg.sender], NotReporter(msg.sender));
        _requireInBounds(price);
        uint256 previous = _rounds[_rounds.length - 1].price;
        uint256 move = price > previous ? price - previous : previous - price;
        require(move * BPS <= previous * MAX_REPORT_DEVIATION_BPS, DeviationTooLarge(previous, price));
        _push(price, true);
    }

    /// @notice Moves the simulation one bounded pseudo-random step. Open to anyone.
    /// @dev Block randomness is predictable to the caller. Acceptable only because prices are simulated.
    function advanceSimulation() external {
        Round memory last = _rounds[_rounds.length - 1];
        require(block.timestamp >= last.updatedAt + MIN_STEP_INTERVAL, UpdateTooSoon());
        uint256 seed = uint256(keccak256(abi.encode(blockhash(block.number - 1), block.prevrandao, _rounds.length)));
        uint256 factor = BPS - MAX_STEP_BPS + (seed % (2 * MAX_STEP_BPS + 1));
        uint256 next = (uint256(last.price) * factor) / BPS;
        if (next < minPrice) next = minPrice;
        if (next > maxPrice) next = maxPrice;
        _push(uint32(next), false);
    }

    function latestRoundId() public view returns (uint256) {
        return _rounds.length;
    }

    function getRound(uint256 roundId) external view returns (Round memory) {
        require(roundId != 0 && roundId <= _rounds.length, UnknownRound(roundId));
        return _rounds[roundId - 1];
    }

    /// @notice Up to `count` most recent rounds, oldest first.
    function recentRounds(uint256 count) external view returns (Round[] memory rounds) {
        uint256 total = _rounds.length;
        if (count > total) count = total;
        rounds = new Round[](count);
        for (uint256 i = 0; i < count; i++) {
            rounds[i] = _rounds[total - count + i];
        }
    }

    function _requireInBounds(uint32 price) private view {
        require(price >= minPrice && price <= maxPrice, InvalidPrice(price));
    }

    function _push(uint32 price, bool reported) private {
        // Strictly increasing timestamps keep "first round at or after expiry" unambiguous.
        require(block.timestamp > _rounds[_rounds.length - 1].updatedAt, UpdateTooSoon());
        _rounds.push(Round(price, uint64(block.timestamp)));
        emit PriceUpdated(_rounds.length, price, uint64(block.timestamp), reported);
    }
}
