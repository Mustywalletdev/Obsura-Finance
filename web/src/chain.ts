import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ZamaSDK } from '@zama-fhe/sdk';
import { useEffect, useState, type ReactNode } from 'react';
import {
  BaseError,
  ContractFunctionRevertedError,
  parseEventLogs,
  UserRejectedRequestError,
  WaitForTransactionReceiptTimeoutError,
  type Abi,
  type Address,
  type Hex,
} from 'viem';
import { useAccount } from 'wagmi';
import { getPublicClient, simulateContract, switchChain, waitForTransactionReceipt, writeContract } from 'wagmi/actions';

import { clearinghouseAbi, oracleAbi } from './abi';
import { acl, chain, deployment, explorerUrl, isLocal, loadSdk, tokenAbi, usdcAbi, wagmiConfig } from './config';
import { notify } from './notify';

export const client = getPublicClient(wagmiConfig, { chainId: chain.id })!;
const d = deployment!;
export const house = { address: d?.clearinghouse, abi: clearinghouseAbi } as const;
/** Everything that can be traded, in display order. */
export const RESOURCES = Object.keys(d?.oracles ?? {});
export const oracleOf = (resource: string) => ({ address: d.oracles[resource], abi: oracleAbi }) as const;
export const token = { address: d?.collateralToken, abi: tokenAbi } as const;
export const usdc = { address: d?.underlyingToken, abi: usdcAbi } as const;
const enabled = Boolean(deployment);

export const POSITION_STATUS = ['None', 'Created', 'Collateralised', 'Active', 'Matured', 'Settled', 'Closed'] as const;
export const MARKET_STATUS = ['Trading', 'Awaiting settlement price', 'Settling'] as const;

// -- Reads ------------------------------------------------------------------------------------

export function useMarkets() {
  return useQuery({
    queryKey: ['markets'],
    enabled,
    queryFn: async () => {
      const count = Number(await client.readContract({ ...house, functionName: 'marketCount' }));
      return Promise.all(
        Array.from({ length: count }, async (_, i) => {
          const id = BigInt(i + 1);
          const [market, status] = await Promise.all([
            client.readContract({ ...house, functionName: 'getMarket', args: [id] }),
            client.readContract({ ...house, functionName: 'marketStatus', args: [id] }),
          ]);
          return { id, status, ...market };
        }),
      );
    },
  });
}
export type Market = NonNullable<ReturnType<typeof useMarkets>['data']>[number];

/** The latest price of every resource. */
export function usePrices() {
  return useQuery({
    queryKey: ['prices'],
    enabled,
    queryFn: async () => {
      const latest = await Promise.all(
        RESOURCES.map((resource) => client.readContract({ ...oracleOf(resource), functionName: 'recentRounds', args: [1n] })),
      );
      return Object.fromEntries(
        RESOURCES.map((resource, i) => [resource, { price: latest[i][0].price, at: Number(latest[i][0].updatedAt) }]),
      ) as Partial<Record<string, { price: number; at: number }>>;
    },
  });
}

/** Price history of one resource. */
export function useBenchmark(resource: string) {
  return useQuery({
    queryKey: ['benchmark', resource],
    enabled,
    queryFn: async () => {
      const oracle = oracleOf(resource);
      const [rounds, latestId] = await Promise.all([
        client.readContract({ ...oracle, functionName: 'recentRounds', args: [240n] }),
        client.readContract({ ...oracle, functionName: 'latestRoundId' }),
      ]);
      const firstId = latestId - BigInt(rounds.length) + 1n;
      return rounds.map((round, i) => ({ id: firstId + BigInt(i), price: round.price, at: Number(round.updatedAt) }));
    },
  });
}
export type Round = NonNullable<ReturnType<typeof useBenchmark>['data']>[number];

export const usePosition = (id: bigint | undefined) =>
  useQuery({
    queryKey: ['position', id?.toString()],
    enabled: enabled && id !== undefined,
    queryFn: async () => ({ id: id!, ...(await client.readContract({ ...house, functionName: 'getPosition', args: [id!] })) }),
  });
export type Position = NonNullable<ReturnType<typeof usePosition>['data']>;

/** The newest active position owned by someone else, or the viewer's own if there is no other. Null when there are none. */
export function useSpecimen(viewer: Address | undefined) {
  return useQuery({
    queryKey: ['specimen', viewer],
    enabled,
    queryFn: async () => {
      let own: Position | null = null;
      const newest = await client.readContract({ ...house, functionName: 'positionCount' });
      for (let id = newest; id > 0n && id > newest - 20n; id--) {
        const position = { id, ...(await client.readContract({ ...house, functionName: 'getPosition', args: [id] })) };
        if (!sameAddress(position.trader, viewer)) {
          if (position.status === 3) return position;
        } else own ??= position;
      }
      return own;
    },
  });
}

/** Who may decrypt one encrypted value, read from Zama's access list. Needs no wallet. */
export function useAccess(handle: Hex | undefined, trader: Address | undefined, viewer: Address | undefined) {
  return useQuery({
    queryKey: ['access', handle, viewer],
    enabled: Boolean(handle && trader),
    queryFn: async () => {
      const allowed = (account: Address) => client.readContract({ ...acl, functionName: 'persistAllowed', args: [handle!, account] });
      const [owner, operator, you, everyone] = await Promise.all([
        allowed(trader!),
        client.readContract({ ...house, functionName: 'owner' }).then(allowed),
        viewer && allowed(viewer),
        client.readContract({ ...acl, functionName: 'isAllowedForDecryption', args: [handle!] }),
      ]);
      return { owner, operator, you, everyone };
    },
  });
}

export function usePositions(trader: Address | undefined) {
  return useQuery({
    queryKey: ['positions', trader],
    enabled: enabled && Boolean(trader),
    queryFn: async () => {
      const ids = await client.readContract({ ...house, functionName: 'positionsOf', args: [trader!] });
      return Promise.all(
        [...ids].reverse().map(async (id) => ({
          id,
          ...(await client.readContract({ ...house, functionName: 'getPosition', args: [id] })),
        })),
      );
    },
  });
}

/** Transaction references for a position. Reads only the blocks the contract says it acted in. */
export const useActivity = (id: bigint) =>
  useQuery({
    queryKey: ['activity', id.toString()],
    enabled,
    queryFn: async () => {
      const blocks = await client.readContract({ ...house, functionName: 'activityOf', args: [id] });
      const logs = await Promise.all(
        [...new Set(blocks)].map((block) => client.getLogs({ address: house.address, fromBlock: block, toBlock: block })),
      );
      return parseEventLogs({ abi: clearinghouseAbi, logs: logs.flat() })
        .filter((log) => 'positionId' in log.args && log.args.positionId === id)
        .reverse();
    },
  });

export function useFunds(account: Address | undefined) {
  return useQuery({
    queryKey: ['funds', account],
    enabled: enabled && Boolean(account),
    queryFn: async () => {
      const args = [account!] as const;
      const [gas, wallet, shielded, free] = await Promise.all([
        client.getBalance({ address: account! }),
        client.readContract({ ...usdc, functionName: 'balanceOf', args }),
        client.readContract({ ...token, functionName: 'confidentialBalanceOf', args }),
        client.readContract({ ...house, functionName: 'confidentialBalanceOf', args }),
      ]);
      return { gas, wallet, shielded, free };
    },
  });
}

export const useIsReporter = (resource: string, account: Address | undefined) =>
  useQuery({
    queryKey: ['reporter', resource, account],
    enabled: enabled && Boolean(account),
    queryFn: () => client.readContract({ ...oracleOf(resource), functionName: 'isReporter', args: [account!] }),
  });

/** State only the operator can change, plus the facts that decide whether they can. */
export const useOperator = () =>
  useQuery({
    queryKey: ['operator'],
    enabled,
    queryFn: async () => {
      const [owner, oracleOwner, paused, unsettled, positions] = await Promise.all([
        client.readContract({ ...house, functionName: 'owner' }),
        client.readContract({ ...oracleOf(RESOURCES[0]), functionName: 'owner' }),
        client.readContract({ ...house, functionName: 'openingPaused' }),
        client.readContract({ ...house, functionName: 'unsettledPositions' }),
        client.readContract({ ...house, functionName: 'positionCount' }),
      ]);
      return { owner, oracleOwner, paused, unsettled: Number(unsettled), positions: Number(positions) };
    },
  });

export const sameAddress = (a: string | undefined, b: string | undefined) => Boolean(a && b && a.toLowerCase() === b.toLowerCase());

/** Chain time in seconds, advancing in steps so a screen re-renders only as often as it needs to. */
export function useNow(step = 5) {
  const { data: offset = 0 } = useQuery({
    queryKey: ['time'],
    queryFn: async () => {
      const { timestamp } = await client.getBlock();
      return Number(timestamp) - Math.floor(Date.now() / 1000);
    },
  });
  const read = () => Math.floor(Date.now() / 1000 / step) * step;
  const [now, setNow] = useState(read);
  useEffect(() => {
    const timer = setInterval(() => setNow(read()), 1000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `read` depends only on `step`
  }, [step]);
  return now + offset;
}

// -- Writes -----------------------------------------------------------------------------------

const MESSAGES: Record<string, string> = {
  PriceMoved: 'The price changed while you were confirming. Check the new price, then submit again.',
  StalePrice: 'The price is more than 6 hours old. Advance it on the Market page, then try again.',
  MarketExpired: 'This series has expired. Choose another one.',
  OpeningIsPaused: 'The operator has paused new positions. You can still manage and settle existing ones.',
  UpdateTooSoon: 'The price was updated less than 30 seconds ago. Wait a moment, then try again.',
  DeviationTooLarge: 'One update can move the price by at most 25%. Enter a closer price.',
  InvalidPrice: 'That price is outside this market’s limits. They are listed under Contract terms on the Market page.',
  SettlementPriceAlreadyFixed: 'The settlement price is already fixed.',
  PositionNotActive: 'This position is already closed or settled.',
  NotSettlementRound: 'No price has been published since expiry. Advance the price first.',
  MarketAlreadyRolled: 'The next series is already open.',
  PositionsOutstanding: 'Some positions are still open. Settle them all before you withdraw the pool.',
  OwnableUnauthorizedAccount: 'Only the operator wallet can do this. Connect that wallet, then try again.',
};

const DECLINED = 'You declined the request in your wallet. Nothing was sent.';

export function explainError(error: unknown): string {
  // The encryption SDK wraps a wallet's refusal in its own error.
  if ((error as { code?: unknown } | null)?.code === 'SIGNING_REJECTED') return DECLINED;
  if (error instanceof BaseError) {
    if (error.walk((e) => e instanceof UserRejectedRequestError)) return DECLINED;
    const reverted = error.walk((e) => e instanceof ContractFunctionRevertedError);
    if (reverted instanceof ContractFunctionRevertedError) {
      const name = reverted.data?.errorName;
      return (name && MESSAGES[name]) ?? `The contract rejected this transaction${name ? ` (${name})` : ''}. Nothing changed.`;
    }
    if (error instanceof WaitForTransactionReceiptTimeoutError)
      return 'The network has not confirmed this yet. It may still go through, so check it in your wallet before you try again.';
    if (/insufficient funds|exceeds the balance/i.test(error.message))
      return 'This wallet does not have enough tBNB to pay for gas. Add some, then try again.';
    if (/fetch failed|HTTP request failed|took too long/i.test(error.message))
      return 'The network did not respond. Check your connection, then try again.';
    return error.shortMessage;
  }
  const message = error instanceof Error ? error.message : String(error);
  if (/not entitled to decrypt/i.test(message)) return 'Decryption refused. Only the wallet that owns these values can decrypt them.';
  return /user (rejected|denied|declined)|rejected the request/i.test(message) ? DECLINED : message;
}

type Contract = { address: Address; abi: Abi | readonly unknown[] };
export type Tools = {
  account: Address;
  step: (text: string) => void;
  send: (contract: Contract, functionName: string, args?: readonly unknown[], prompt?: string) => Promise<Hex>;
  encrypt: (
    contract: Address,
    values: { value: bigint | boolean; type: 'ebool' | 'euint32' | 'euint64' }[],
  ) => Promise<{ handles: Hex[]; proof: Hex }>;
  sdk: () => Promise<ZamaSDK>;
};

/** The least BNB testnet accepts. Public nodes sometimes suggest zero, and a transaction priced at zero never lands. */
const MIN_GAS_PRICE = 100_000_000n;
async function gasPrice() {
  const suggested = await client.getGasPrice().catch(() => 0n);
  return suggested > MIN_GAS_PRICE ? suggested : MIN_GAS_PRICE;
}

/** Asks the wallet to move to BNB testnet if it is on another network. */
export const ensureChain = async (current: number | undefined) => {
  if (current !== chain.id) await switchChain(wagmiConfig, { chainId: chain.id });
};

/** Runs a wallet action. Progress and errors stay beside the control. Success is a toast, so it survives navigation. */
export function useAction(run: (tools: Tools) => Promise<unknown>, { success, onDone }: { success: ReactNode; onDone?: () => void }) {
  const cache = useQueryClient();
  const { address, chainId } = useAccount();
  const [step, setStep] = useState<string>();
  const [hash, setHash] = useState<Hex>();
  const mutation = useMutation({
    mutationFn: async () => {
      if (!address) throw new Error('Connect a wallet first.');
      setHash(undefined);
      let last: Hex | undefined;
      await ensureChain(chainId);
      await run({
        account: address,
        sdk: loadSdk,
        step: setStep,
        encrypt: async (contractAddress, values) => {
          setStep('Encrypting in your browser');
          const sdk = await loadSdk();
          const { encryptedValues, inputProof } = await sdk.encrypt({ values, contractAddress, userAddress: address } as Parameters<
            typeof sdk.encrypt
          >[0]);
          return { handles: encryptedValues as Hex[], proof: inputProof as Hex };
        },
        send: async (contract, functionName, args = [], prompt = 'Confirm in your wallet') => {
          setStep(prompt);
          const { request } = await simulateContract(wagmiConfig, {
            ...contract,
            functionName,
            args,
            account: address,
            chainId: chain.id,
          } as never);
          const tx = await writeContract(wagmiConfig, { ...(request as object), ...(!isLocal && { gasPrice: await gasPrice() }) } as never);
          setHash(tx);
          last = tx;
          setStep('Waiting for confirmation');
          const receipt = await waitForTransactionReceipt(wagmiConfig, { hash: tx, chainId: chain.id, timeout: 120_000 });
          if (receipt.status !== 'success') throw new Error('The transaction was reverted.');
          return tx;
        },
      });
      return last;
    },
    onSuccess: async (tx) => {
      // Balances refresh even when their page is closed, so it never opens on the amount from before this action.
      await Promise.all([cache.invalidateQueries(), cache.refetchQueries({ queryKey: ['funds'], type: 'inactive' })]);
      const url = tx && explorerUrl('tx', tx);
      notify('success', success, url ? { action: { label: 'View', onClick: () => window.open(url, '_blank', 'noopener') } } : undefined);
      onDone?.();
    },
    // The usual cause is a price or balance that has changed, so show the current ones before another try.
    onError: () => void cache.invalidateQueries(),
    onSettled: () => setStep(undefined),
  });
  return {
    run: () => mutation.mutate(),
    reset: mutation.reset,
    busy: mutation.isPending,
    step,
    hash,
    error: mutation.error ? explainError(mutation.error) : undefined,
  };
}
export type Action = ReturnType<typeof useAction>;
