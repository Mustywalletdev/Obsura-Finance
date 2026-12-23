// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {FHE, ebool, euint32, euint64, externalEbool, externalEuint32, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {IERC7984} from "@openzeppelin/confidential-contracts/interfaces/IERC7984.sol";
import {IERC7984Receiver} from "@openzeppelin/confidential-contracts/interfaces/IERC7984Receiver.sol";
import {Ownable, Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IBenchmarkOracle} from "./interfaces/IBenchmarkOracle.sol";
import {ContractMath} from "./libraries/ContractMath.sol";

/// @title Obsura clearinghouse
/// @notice Confidential, cash-settled, fully reserved futures on a public resource benchmark.
///
/// Every value tied to a trader's size (direction, quantity, notional, collateral, balances, PnL, margin,
/// payout) is an FHE ciphertext readable only by that trader. The benchmark and contract terms are public.
///
/// Solvency: opening reserves, from the clearing pool, the most a position can ever win inside the
/// oracle's price bounds. A trader can lose at most the position's collateral. So for every state:
///   token balance = Σ account balances + Σ position collateral + Σ position reserves + free pool.
///
/// FHE conditions cannot revert. An order that fails an encrypted check leaves a position of size zero
/// and moves no money; only the trader learns the outcome, by decrypting `accepted`.
///
/// Prices and amounts use 6 decimals; quantity is whole units. A uint32 quantity times a uint32 price
/// always fits in 64 bits, so PnL and notional are exact.
contract ObsuraClearinghouse is ZamaBscConfig, IERC7984Receiver, Ownable2Step, ReentrancyGuard {
    using ContractMath for uint32;

    enum PositionStatus {
        None,
        Created,
        Collateralised,
        Active,
        Matured,
        Settled,
        Closed
    }

    enum MarketStatus {
        Trading,
        AwaitingSettlementPrice,
        Settling
    }

    struct MarketParams {
        string resource;
        string unit;
        string quoteCurrency;
        IBenchmarkOracle oracle;
        uint64 duration;
        uint64 maxPriceAge;
        uint32 maxQuantity;
        uint16 initialMarginBps;
        uint16 maintenanceMarginBps;
        uint16 feeBps;
        uint16 liquidationFeeBps;
    }

    struct Market {
        MarketParams params;
        uint64 openedAt;
        uint64 expiry;
        uint32 floorPrice;
        uint32 capPrice;
        uint32 settlementPrice;
        uint256 settlementRound;
        uint256 successor;
    }

    /// @dev Encrypted fields are handles. Reading a handle reveals nothing without ACL permission.
    struct Position {
        // Public
        address trader;
        uint256 marketId;
        PositionStatus status;
        uint32 entryPrice;
        uint64 openedAt;
        uint32 lastRiskPrice;
        uint64 lastRiskAt;
        // Confidential
        ebool accepted;
        ebool isLong;
        euint32 quantity;
        euint64 notional;
        euint64 collateral;
        euint64 fee;
        ebool pnlIsProfit;
        euint64 pnl;
        euint64 equity;
        euint64 maintenanceMargin;
        ebool liquidated;
        euint64 payout;
    }

    bytes32 private constant FUND_POOL = keccak256("obsura.fundPool");

    IERC7984 public immutable collateralToken;

    bool public openingPaused;
    uint256 public unsettledPositions;

    Market[] private _markets;
    Position[] private _positions;
    mapping(address trader => uint256[]) private _positionsOf;
    /// @dev Blocks holding a position's events. Public timing only; lets clients avoid wide log scans.
    mapping(uint256 positionId => uint64[]) private _activity;
    mapping(address trader => euint64) private _balances;
    /// @dev Never granted to anyone, not even the owner: watching it change would reveal trade sizes.
    mapping(uint256 positionId => euint64) private _reserves;
    euint64 private _freePool;

    event MarketOpened(uint256 indexed marketId, string resource, uint64 expiry, address oracle);
    event MarketRolled(uint256 indexed marketId, uint256 indexed successorId);
    event SettlementPriceFixed(uint256 indexed marketId, uint32 price, uint256 oracleRound);
    event PositionStatusChanged(uint256 indexed positionId, address indexed trader, PositionStatus status);
    /// @dev `amount` is a ciphertext handle only the trader can decrypt.
    event CollateralAdded(uint256 indexed positionId, euint64 amount);
    event CollateralRemoved(uint256 indexed positionId, euint64 amount);
    /// @dev Emitted for every margin check, whatever its encrypted outcome.
    event MarginChecked(uint256 indexed positionId, uint32 price);
    event Deposited(address indexed trader);
    event Withdrawn(address indexed trader);
    event PoolFunded(address indexed from);
    event PoolWithdrawn(address indexed to);
    event OpeningPaused(bool paused);

    error InvalidMarketParams();
    error InvalidToken();
    error UnknownMarket(uint256 marketId);
    error UnknownPosition(uint256 positionId);
    error MarketExpired(uint256 marketId);
    error MarketNotExpired(uint256 marketId);
    error MarketAlreadyRolled(uint256 marketId);
    error SettlementPriceAlreadyFixed(uint256 marketId);
    error SettlementPriceNotFixed(uint256 marketId);
    error NotSettlementRound(uint256 roundId);
    error StalePrice(uint64 updatedAt);
    error PriceMoved(uint32 expected, uint32 current);
    error PositionNotActive(uint256 positionId);
    error NotPositionOwner(uint256 positionId, address caller);
    error OnlyCollateralToken(address caller);
    error UnknownTransferData();
    error OpeningIsPaused();
    error PositionsOutstanding(uint256 count);

    constructor(address owner_, IERC7984 collateralToken_) Ownable(owner_) {
        require(address(collateralToken_).code.length != 0 && collateralToken_.decimals() == 6, InvalidToken());
        collateralToken = collateralToken_;
    }

    // ---------------------------------------------------------------------------------------------
    // Markets
    // ---------------------------------------------------------------------------------------------

    function openMarket(MarketParams calldata params) external onlyOwner returns (uint256 marketId) {
        require(
            address(params.oracle).code.length != 0 &&
                bytes(params.resource).length != 0 &&
                bytes(params.unit).length != 0 &&
                bytes(params.quoteCurrency).length != 0 &&
                params.duration != 0 &&
                params.duration <= 366 days &&
                params.maxPriceAge != 0 &&
                params.maxQuantity != 0 &&
                params.initialMarginBps <= ContractMath.BPS &&
                params.maintenanceMarginBps != 0 &&
                params.maintenanceMarginBps < params.initialMarginBps &&
                params.liquidationFeeBps < params.maintenanceMarginBps &&
                params.feeBps < params.maintenanceMarginBps,
            InvalidMarketParams()
        );
        return _openMarket(params);
    }

    /// @notice Opens the next series of an expired market on identical terms. Open to anyone.
    function rollMarket(uint256 marketId) external returns (uint256 successorId) {
        Market storage market = _market(marketId);
        require(block.timestamp >= market.expiry, MarketNotExpired(marketId));
        require(market.successor == 0, MarketAlreadyRolled(marketId));
        successorId = _openMarket(market.params);
        market.successor = successorId;
        emit MarketRolled(marketId, successorId);
    }

    /// @notice Fixes the settlement price to the first benchmark round at or after expiry.
    /// @dev Open to anyone: the round is fully determined by the oracle history, so callers have no choice.
    function fixSettlementPrice(uint256 marketId, uint256 roundId) external {
        Market storage market = _market(marketId);
        require(block.timestamp >= market.expiry, MarketNotExpired(marketId));
        require(market.settlementPrice == 0, SettlementPriceAlreadyFixed(marketId));
        IBenchmarkOracle oracle = market.params.oracle;
        IBenchmarkOracle.Round memory round = oracle.getRound(roundId);
        require(
            round.updatedAt >= market.expiry &&
                (roundId == 1 || oracle.getRound(roundId - 1).updatedAt < market.expiry),
            NotSettlementRound(roundId)
        );
        _requireInCollar(market, round.price);
        market.settlementPrice = round.price;
        market.settlementRound = roundId;
        emit SettlementPriceFixed(marketId, round.price, roundId);
    }

    // ---------------------------------------------------------------------------------------------
    // Account balances
    // ---------------------------------------------------------------------------------------------

    /// @notice Credits confidential collateral sent with `confidentialTransferAndCall`.
    /// @dev Empty data credits the sender's account. {fundPoolData} from the owner funds the clearing pool.
    function onConfidentialTransferReceived(
        address,
        address from,
        euint64 amount,
        bytes calldata data
    ) external nonReentrant returns (ebool accepted) {
        require(msg.sender == address(collateralToken), OnlyCollateralToken(msg.sender));
        if (data.length == 0) {
            _setBalance(from, FHE.add(_balances[from], amount));
            emit Deposited(from);
        } else {
            require(from == owner() && data.length == 32 && bytes32(data) == FUND_POOL, UnknownTransferData());
            _setFreePool(FHE.add(_freePool, amount));
            emit PoolFunded(from);
        }
        accepted = FHE.asEbool(true);
        FHE.allowTransient(accepted, msg.sender);
    }

    /// @notice Withdraws from the caller's free balance. Pays nothing if `amount` exceeds it.
    /// @dev Collateral backing a position is held outside the free balance, so it cannot be withdrawn here.
    function withdraw(externalEuint64 amount, bytes calldata inputProof) external nonReentrant {
        euint64 requested = FHE.fromExternal(amount, inputProof);
        euint64 balance = _balances[msg.sender];
        euint64 sent = _pay(msg.sender, _orZero(FHE.le(requested, balance), requested));
        _setBalance(msg.sender, FHE.sub(balance, sent));
        emit Withdrawn(msg.sender);
    }

    // ---------------------------------------------------------------------------------------------
    // Positions
    // ---------------------------------------------------------------------------------------------

    /// @notice Opens a position at the current benchmark.
    /// @param expectedPrice Benchmark the trader saw. Reverts if it has changed, since size is hidden and a
    /// one-sided price limit would reveal the direction.
    function openPosition(
        uint256 marketId,
        uint32 expectedPrice,
        externalEbool isLong_,
        externalEuint32 quantity_,
        externalEuint64 collateral_,
        bytes calldata inputProof
    ) external nonReentrant returns (uint256 positionId) {
        require(!openingPaused, OpeningIsPaused());
        Market storage market = _market(marketId);
        uint32 price = _tradingPrice(marketId, market);
        require(price == expectedPrice, PriceMoved(expectedPrice, price));

        _positions.push();
        positionId = _positions.length;
        _positionsOf[msg.sender].push(positionId);
        unsettledPositions++;
        Position storage position = _positions[positionId - 1];
        _activity[positionId].push(uint64(block.number));
        position.trader = msg.sender;
        position.marketId = marketId;
        position.entryPrice = price;
        position.openedAt = uint64(block.timestamp);
        _setStatus(positionId, position, PositionStatus.Created);

        ebool isLong = FHE.fromExternal(isLong_, inputProof);
        euint32 quantity = FHE.fromExternal(quantity_, inputProof);
        euint64 collateral = FHE.fromExternal(collateral_, inputProof);

        _collateralise(positionId, position, market, price, isLong, quantity, collateral);
        _setStatus(positionId, position, PositionStatus.Collateralised);
        _setStatus(positionId, position, PositionStatus.Active);
    }

    /// @notice Moves collateral from the free balance into a position. Moves nothing if it exceeds the balance.
    function addCollateral(uint256 positionId, externalEuint64 amount, bytes calldata inputProof) external nonReentrant {
        Position storage position = _ownActivePosition(positionId);
        _activity[positionId].push(uint64(block.number));
        require(block.timestamp < _market(position.marketId).expiry, MarketExpired(position.marketId));

        euint64 requested = FHE.fromExternal(amount, inputProof);
        euint64 balance = _balances[msg.sender];
        euint64 moved = _orZero(FHE.le(requested, balance), requested);

        _setBalance(msg.sender, FHE.sub(balance, moved));
        position.collateral = _share(FHE.add(position.collateral, moved), msg.sender);
        position.equity = _share(FHE.add(position.equity, moved), msg.sender);
        emit CollateralAdded(positionId, _share(moved, msg.sender));
    }

    /// @notice Moves collateral back to the free balance. Moves nothing if the position's equity would fall
    /// below initial margin at the current benchmark.
    function removeCollateral(
        uint256 positionId,
        externalEuint64 amount,
        bytes calldata inputProof
    ) external nonReentrant {
        Position storage position = _ownActivePosition(positionId);
        _activity[positionId].push(uint64(block.number));
        Market storage market = _market(position.marketId);
        uint32 price = _tradingPrice(position.marketId, market);

        euint64 requested = FHE.fromExternal(amount, inputProof);
        (, , euint64 equity) = _valuation(position, price);
        euint64 required = FHE.mul(
            FHE.asEuint64(position.quantity),
            price.perUnit(market.params.initialMarginBps)
        );
        // `required <= equity` is checked first, so the subtraction only counts when it cannot wrap.
        ebool allowed = FHE.and(
            FHE.le(requested, position.collateral),
            FHE.and(FHE.le(required, equity), FHE.le(requested, FHE.sub(equity, required)))
        );
        euint64 moved = _orZero(allowed, requested);

        position.collateral = _share(FHE.sub(position.collateral, moved), msg.sender);
        position.equity = _share(FHE.sub(equity, moved), msg.sender);
        position.lastRiskPrice = price;
        position.lastRiskAt = uint64(block.timestamp);
        _setBalance(msg.sender, FHE.add(_balances[msg.sender], moved));
        emit CollateralRemoved(positionId, _share(moved, msg.sender));
    }

    /// @notice Revalues a position at the current benchmark and closes it if equity is below maintenance.
    /// @dev Open to anyone, and the outcome is encrypted: observers, and the caller, see the same
    /// transaction whether or not the position was liquidated. Repeating it is harmless, because a
    /// liquidated position has size zero and cannot breach again.
    function checkMargin(uint256 positionId) external nonReentrant {
        Position storage position = _activePosition(positionId);
        _activity[positionId].push(uint64(block.number));
        Market storage market = _market(position.marketId);
        uint32 price = _tradingPrice(position.marketId, market);
        address trader = position.trader;

        (euint64 pnl, ebool isProfit, euint64 equity) = _valuation(position, price);
        euint64 quantity = FHE.asEuint64(position.quantity);
        euint64 maintenance = FHE.mul(quantity, price.perUnit(market.params.maintenanceMarginBps));
        ebool breached = FHE.lt(equity, maintenance);

        // Keep the PnL realised at liquidation once the size is zero.
        position.pnl = _share(FHE.select(position.liquidated, position.pnl, pnl), trader);
        position.pnlIsProfit = _share(FHE.select(position.liquidated, position.pnlIsProfit, isProfit), trader);

        euint64 penalty = FHE.min(FHE.mul(quantity, price.perUnit(market.params.liquidationFeeBps)), equity);
        euint64 refund = _orZero(breached, FHE.sub(equity, penalty));
        euint64 reserve = _reserves[positionId];
        // The pool takes back the reserve and all collateral not refunded. The reserve covers any gain.
        euint64 toPool = _orZero(breached, FHE.sub(FHE.add(reserve, position.collateral), refund));

        _setFreePool(FHE.add(_freePool, toPool));
        _setBalance(trader, FHE.add(_balances[trader], refund));
        euint64 zero = FHE.asEuint64(0);
        _setReserve(positionId, FHE.select(breached, zero, reserve));
        position.quantity = _share(FHE.select(breached, FHE.asEuint32(0), position.quantity), trader);
        position.collateral = _share(FHE.select(breached, zero, position.collateral), trader);
        position.equity = _share(FHE.select(breached, zero, equity), trader);
        position.maintenanceMargin = _share(FHE.select(breached, zero, maintenance), trader);
        position.payout = _share(FHE.add(position.payout, refund), trader);
        position.liquidated = _share(FHE.or(position.liquidated, breached), trader);
        position.lastRiskPrice = price;
        position.lastRiskAt = uint64(block.timestamp);
        emit MarginChecked(positionId, price);
    }

    /// @notice Settles a matured position into the trader's free balance. Open to anyone, once per position.
    function settlePosition(uint256 positionId) external nonReentrant {
        Position storage position = _activePosition(positionId);
        _activity[positionId].push(uint64(block.number));
        uint32 price = _market(position.marketId).settlementPrice;
        require(price != 0, SettlementPriceNotFixed(position.marketId));

        _setStatus(positionId, position, PositionStatus.Matured);
        _setStatus(positionId, position, PositionStatus.Settled);
        _payOut(positionId, position, price);
    }

    /// @notice Closes the caller's position before expiry, at the current benchmark, into their free balance.
    /// @dev That a position closed, when and at what price are public. Its size and result stay encrypted, and
    /// closing a liquidated or rejected position looks the same.
    /// @param expectedPrice Benchmark the trader saw. Reverts if it has changed.
    function closePosition(uint256 positionId, uint32 expectedPrice) external nonReentrant {
        Position storage position = _ownActivePosition(positionId);
        _activity[positionId].push(uint64(block.number));
        uint32 price = _tradingPrice(position.marketId, _market(position.marketId));
        require(price == expectedPrice, PriceMoved(expectedPrice, price));

        _setStatus(positionId, position, PositionStatus.Closed);
        _payOut(positionId, position, price);
    }

    // ---------------------------------------------------------------------------------------------
    // Owner
    // ---------------------------------------------------------------------------------------------

    /// @notice Pauses new positions only. Margin, settlement and withdrawals always stay available.
    function setOpeningPaused(bool paused) external onlyOwner {
        openingPaused = paused;
        emit OpeningPaused(paused);
    }

    /// @notice Withdraws the whole free pool once no position is outstanding.
    /// @dev The owner sees the amount received, which is the initial funding plus aggregate trader results.
    /// Blocking this while positions are open stops the owner sampling the pool around a single trade.
    function withdrawPool() external onlyOwner nonReentrant {
        require(unsettledPositions == 0, PositionsOutstanding(unsettledPositions));
        euint64 balance = _freePool;
        _setFreePool(FHE.sub(balance, _pay(msg.sender, balance)));
        emit PoolWithdrawn(msg.sender);
    }

    // ---------------------------------------------------------------------------------------------
    // Views
    // ---------------------------------------------------------------------------------------------

    function fundPoolData() external pure returns (bytes memory) {
        return abi.encode(FUND_POOL);
    }

    function marketCount() external view returns (uint256) {
        return _markets.length;
    }

    function positionCount() external view returns (uint256) {
        return _positions.length;
    }

    function getMarket(uint256 marketId) external view returns (Market memory) {
        return _market(marketId);
    }

    function marketStatus(uint256 marketId) external view returns (MarketStatus) {
        Market storage market = _market(marketId);
        if (block.timestamp < market.expiry) return MarketStatus.Trading;
        return market.settlementPrice == 0 ? MarketStatus.AwaitingSettlementPrice : MarketStatus.Settling;
    }

    /// @notice Public terms plus ciphertext handles. `status` reads as Matured once the market has expired.
    function getPosition(uint256 positionId) external view returns (Position memory position) {
        position = _position(positionId);
        if (position.status == PositionStatus.Active && block.timestamp >= _market(position.marketId).expiry) {
            position.status = PositionStatus.Matured;
        }
    }

    function positionsOf(address trader) external view returns (uint256[] memory) {
        return _positionsOf[trader];
    }

    /// @notice Block numbers in which this position emitted events, oldest first.
    function activityOf(uint256 positionId) external view returns (uint64[] memory) {
        return _activity[positionId];
    }

    /// @notice Ciphertext handle of an account's free balance. Only that account can decrypt it.
    function confidentialBalanceOf(address trader) external view returns (euint64) {
        return _balances[trader];
    }

    // ---------------------------------------------------------------------------------------------
    // Internal: FHE accounting
    // ---------------------------------------------------------------------------------------------

    function _collateralise(
        uint256 positionId,
        Position storage position,
        Market storage market,
        uint32 price,
        ebool isLong,
        euint32 quantity,
        euint64 collateral
    ) private {
        euint64 balance = _balances[msg.sender];
        euint64 size = FHE.asEuint64(quantity);
        MarketParams storage params = market.params;

        euint64 fee = FHE.mul(size, price.perUnit(params.feeBps));
        euint64 maxGainPerUnit = FHE.select(
            isLong,
            FHE.asEuint64(market.capPrice - price),
            FHE.asEuint64(price - market.floorPrice)
        );
        euint64 reserve = FHE.mul(size, maxGainPerUnit);

        ebool accepted = FHE.and(FHE.gt(quantity, 0), FHE.le(quantity, params.maxQuantity));
        accepted = FHE.and(accepted, FHE.ge(collateral, FHE.mul(size, price.perUnit(params.initialMarginBps))));
        // Written as two comparisons because `collateral + fee` could wrap for a hostile input.
        accepted = FHE.and(
            accepted,
            FHE.and(FHE.le(collateral, balance), FHE.le(fee, FHE.sub(balance, collateral)))
        );
        accepted = FHE.and(accepted, FHE.le(reserve, _freePool));

        quantity = FHE.select(accepted, quantity, FHE.asEuint32(0));
        size = FHE.asEuint64(quantity);
        collateral = _orZero(accepted, collateral);
        fee = _orZero(accepted, fee);
        reserve = _orZero(accepted, reserve);

        _setBalance(msg.sender, FHE.sub(FHE.sub(balance, collateral), fee));
        _setFreePool(FHE.add(FHE.sub(_freePool, reserve), fee));
        _setReserve(positionId, reserve);

        euint64 zero = _share(FHE.asEuint64(0), msg.sender);
        ebool no = _share(FHE.asEbool(false), msg.sender);
        position.accepted = _share(accepted, msg.sender);
        position.isLong = _share(isLong, msg.sender);
        position.quantity = _share(quantity, msg.sender);
        position.notional = _share(FHE.mul(size, price), msg.sender);
        position.collateral = _share(collateral, msg.sender);
        position.fee = _share(fee, msg.sender);
        position.pnl = zero;
        position.pnlIsProfit = no;
        position.equity = position.collateral;
        position.maintenanceMargin = _share(
            FHE.mul(size, price.perUnit(params.maintenanceMarginBps)),
            msg.sender
        );
        position.liquidated = no;
        position.payout = zero;
        position.lastRiskPrice = price;
        position.lastRiskAt = uint64(block.timestamp);
        emit CollateralAdded(positionId, position.collateral);
    }

    /// @dev Ends a position at `price`: equity to the trader, the rest of its collateral and reserve to the pool.
    function _payOut(uint256 positionId, Position storage position, uint32 price) private {
        address trader = position.trader;
        unsettledPositions--;

        (euint64 pnl, ebool isProfit, euint64 equity) = _valuation(position, price);
        position.pnl = _share(FHE.select(position.liquidated, position.pnl, pnl), trader);
        position.pnlIsProfit = _share(FHE.select(position.liquidated, position.pnlIsProfit, isProfit), trader);
        position.payout = _share(FHE.add(position.payout, equity), trader);

        euint64 toPool = FHE.sub(FHE.add(_reserves[positionId], position.collateral), equity);
        _setFreePool(FHE.add(_freePool, toPool));
        _setBalance(trader, FHE.add(_balances[trader], equity));

        euint64 zero = _share(FHE.asEuint64(0), trader);
        _reserves[positionId] = zero;
        position.collateral = zero;
        position.equity = zero;
        position.maintenanceMargin = zero;
        position.lastRiskPrice = price;
        position.lastRiskAt = uint64(block.timestamp);
    }

    /// @return pnl Absolute gross PnL, `quantity * |price - entry|`.
    /// @return isProfit Sign of `pnl` (false when zero).
    /// @return equity Collateral plus gain, or minus loss floored at zero.
    function _valuation(
        Position storage position,
        uint32 price
    ) private returns (euint64 pnl, ebool isProfit, euint64 equity) {
        (uint64 distance, bool up) = position.entryPrice.move(price);
        pnl = FHE.mul(FHE.asEuint64(position.quantity), distance);
        // The market direction is public; only the trader's side is secret.
        if (distance == 0) isProfit = FHE.asEbool(false);
        else isProfit = up ? position.isLong : FHE.not(position.isLong);
        euint64 collateral = position.collateral;
        equity = FHE.select(
            isProfit,
            FHE.add(collateral, pnl),
            FHE.sub(collateral, FHE.min(pnl, collateral))
        );
    }

    function _orZero(ebool condition, euint64 value) private returns (euint64) {
        return FHE.select(condition, value, FHE.asEuint64(0));
    }

    /// @dev Transfers from custody and returns the amount the token reports as moved.
    function _pay(address to, euint64 amount) private returns (euint64) {
        FHE.allowTransient(amount, address(collateralToken));
        return collateralToken.confidentialTransfer(to, amount);
    }

    // ---------------------------------------------------------------------------------------------
    // Internal: storage and permissions
    // ---------------------------------------------------------------------------------------------

    function _share(euint64 value, address trader) private returns (euint64) {
        FHE.allowThis(value);
        return FHE.allow(value, trader);
    }

    function _share(euint32 value, address trader) private returns (euint32) {
        FHE.allowThis(value);
        return FHE.allow(value, trader);
    }

    function _share(ebool value, address trader) private returns (ebool) {
        FHE.allowThis(value);
        return FHE.allow(value, trader);
    }

    function _setBalance(address trader, euint64 value) private {
        _balances[trader] = _share(value, trader);
    }

    function _setFreePool(euint64 value) private {
        _freePool = FHE.allowThis(value);
    }

    function _setReserve(uint256 positionId, euint64 value) private {
        _reserves[positionId] = FHE.allowThis(value);
    }

    function _setStatus(uint256 positionId, Position storage position, PositionStatus status) private {
        position.status = status;
        emit PositionStatusChanged(positionId, position.trader, status);
    }

    function _openMarket(MarketParams memory params) private returns (uint256 marketId) {
        Market storage market = _markets.push();
        marketId = _markets.length;
        market.params = params;
        market.openedAt = uint64(block.timestamp);
        market.expiry = uint64(block.timestamp) + params.duration;
        market.floorPrice = params.oracle.minPrice();
        market.capPrice = params.oracle.maxPrice();
        require(market.floorPrice != 0 && market.floorPrice < market.capPrice, InvalidMarketParams());
        emit MarketOpened(marketId, params.resource, market.expiry, address(params.oracle));
    }

    function _market(uint256 marketId) private view returns (Market storage) {
        require(marketId != 0 && marketId <= _markets.length, UnknownMarket(marketId));
        return _markets[marketId - 1];
    }

    function _position(uint256 positionId) private view returns (Position storage) {
        require(positionId != 0 && positionId <= _positions.length, UnknownPosition(positionId));
        return _positions[positionId - 1];
    }

    function _activePosition(uint256 positionId) private view returns (Position storage position) {
        position = _position(positionId);
        require(position.status == PositionStatus.Active, PositionNotActive(positionId));
    }

    function _ownActivePosition(uint256 positionId) private view returns (Position storage position) {
        position = _activePosition(positionId);
        require(position.trader == msg.sender, NotPositionOwner(positionId, msg.sender));
    }

    /// @dev Latest benchmark, only while the market trades and only if fresh.
    function _tradingPrice(uint256 marketId, Market storage market) private view returns (uint32) {
        require(block.timestamp < market.expiry, MarketExpired(marketId));
        IBenchmarkOracle oracle = market.params.oracle;
        IBenchmarkOracle.Round memory round = oracle.getRound(oracle.latestRoundId());
        require(block.timestamp <= round.updatedAt + market.params.maxPriceAge, StalePrice(round.updatedAt));
        _requireInCollar(market, round.price);
        return round.price;
    }

    /// @dev Reserves are sized to these bounds, so a price outside them must never be used.
    function _requireInCollar(Market storage market, uint32 price) private view {
        require(price >= market.floorPrice && price <= market.capPrice, InvalidMarketParams());
    }
}
