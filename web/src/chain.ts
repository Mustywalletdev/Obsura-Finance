import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useZamaSDK } from '@zama-fhe/react-sdk';
import { useEffect, useState } from 'react';
import {
  BaseError, ContractFunctionRevertedError, parseEventLogs, UserRejectedRequestError, type Abi, type Address, type Hex,
} from 'viem';
import { useAccount } from 'wagmi';
import { getPublicClient, simulateContract, switchChain, waitForTransactionReceipt, writeContract } from 'wagmi/actions';

import { clearinghouseAbi, oracleAbi } from './abi';
import { chain, deployment, tokenAbi, usdcAbi, wagmiConfig } from './config';

export const client = getPublicClient(wagmiConfig, { chainId: chain.id })!;
const d = deployment!;
export const house = { address: d?.clearinghouse, abi: clearinghouseAbi } as const;
export const oracle = { address: d?.oracle, abi: oracleAbi } as const;
export const token = { address: d?.collateralToken, abi: tokenAbi } as const;
export const usdc = { address: d?.underlyingToken, abi: usdcAbi } as const;
const enabled = Boolean(deployment);

export const POSITION_STATUS = ['None', 'Created', 'Collateralised', 'Active', 'Matured', 'Settled'] as const;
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

export function useBenchmark() {
  return useQuery({
    queryKey: ['benchmark'],
    enabled,
    queryFn: async () => {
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

export function usePositions(trader: Address | undefined) {
  return useQuery({
    queryKey: ['positions', trader],
    enabled: enabled && Boolean(trader),
    queryFn: async () => {
      const ids = await client.readContract({ ...house, functionName: 'positionsOf', args: [trader!] });
      return Promise.all(
        [...ids].reverse().map(async (id) => ({
          id, ...(await client.readContract({ ...house, functionName: 'getPosition', args: [id] })),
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

export const useIsReporter = (account: Address | undefined) =>
  useQuery({
    queryKey: ['reporter', account],
    enabled: enabled && Boolean(account),
    queryFn: () => client.readContract({ ...oracle, functionName: 'isReporter', args: [account!] }),
  });

/** Chain time in seconds, ticking locally between blocks. */
export function useNow() {
  const { data } = useQuery({
    queryKey: ['time'],
    queryFn: async () => {
      const { timestamp } = await client.getBlock();
      return Number(timestamp) - Math.floor(Date.now() / 1000);
    },
  });
  const [, tick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, []);
  return Math.floor(Date.now() / 1000) + (data ?? 0);
}

// -- Writes -----------------------------------------------------------------------------------

const MESSAGES: Record<string, string> = {
  PriceMoved: 'The benchmark changed while you were confirming. Review the new price and submit again.',
  StalePrice: 'The benchmark is too old to trade on. Advance the simulation, then try again.',
  MarketExpired: 'This series has expired.',
  OpeningIsPaused: 'New positions are paused.',
  UpdateTooSoon: 'The benchmark was updated less than 30 seconds ago. Wait a moment and try again.',
  DeviationTooLarge: 'A single update can move the benchmark by at most 25%.',
  InvalidPrice: 'That price is outside the contract’s price bounds.',
  SettlementPriceAlreadyFixed: 'The settlement price is already fixed.',
  PositionNotActive: 'This position is already settled.',
  NotSettlementRound: 'No benchmark has been published since expiry yet.',
  MarketAlreadyRolled: 'The next series is already open.',
};

export function explainError(error: unknown): string {
  if (error instanceof BaseError) {
    if (error.walk((e) => e instanceof UserRejectedRequestError)) return 'You declined the request in your wallet.';
    const reverted = error.walk((e) => e instanceof ContractFunctionRevertedError);
    if (reverted instanceof ContractFunctionRevertedError) {
      const name = reverted.data?.errorName;
      return (name && MESSAGES[name]) ?? `The contract rejected this transaction${name ? ` (${name})` : ''}.`;
    }
    return error.shortMessage;
  }
  const message = error instanceof Error ? error.message : String(error);
  if (/not entitled to decrypt/i.test(message)) return 'Decryption refused. The onchain access list does not include this wallet.';
  return /reject|denied/i.test(message) ? 'You declined the request in your wallet.' : message;
}

type Contract = { address: Address; abi: Abi | readonly unknown[] };
export type Tools = {
  account: Address;
  step: (text: string) => void;
  send: (contract: Contract, functionName: string, args?: readonly unknown[]) => Promise<Hex>;
  encrypt: (contract: Address, values: { value: bigint | boolean; type: 'ebool' | 'euint32' | 'euint64' }[]) => Promise<{ handles: Hex[]; proof: Hex }>;
  sdk: ReturnType<typeof useZamaSDK>;
};

/** Runs a wallet action, exposing its progress, transaction hash and a readable error. */
export function useAction(run: (tools: Tools) => Promise<unknown>, onDone?: () => void) {
  const sdk = useZamaSDK();
  const cache = useQueryClient();
  const { address, chainId } = useAccount();
  const [step, setStep] = useState<string>();
  const [hash, setHash] = useState<Hex>();
  const mutation = useMutation({
    mutationFn: async () => {
      if (!address) throw new Error('Connect a wallet first.');
      setHash(undefined);
      if (chainId !== chain.id) await switchChain(wagmiConfig, { chainId: chain.id });
      await run({
        account: address,
        sdk,
        step: setStep,
        encrypt: async (contractAddress, values) => {
          setStep('Encrypting in your browser');
          const { encryptedValues, inputProof } = await sdk.encrypt({ values, contractAddress, userAddress: address } as Parameters<typeof sdk.encrypt>[0]);
          return { handles: encryptedValues as Hex[], proof: inputProof as Hex };
        },
        send: async (contract, functionName, args = []) => {
          setStep('Confirm in your wallet');
          const { request } = await simulateContract(wagmiConfig, { ...contract, functionName, args, account: address, chainId: chain.id } as never);
          const tx = await writeContract(wagmiConfig, request as never);
          setHash(tx);
          setStep('Waiting for confirmation');
          const receipt = await waitForTransactionReceipt(wagmiConfig, { hash: tx, chainId: chain.id });
          if (receipt.status !== 'success') throw new Error('The transaction was reverted.');
          return tx;
        },
      });
    },
    onSuccess: async () => {
      await cache.invalidateQueries();
      onDone?.();
    },
    onSettled: () => setStep(undefined),
  });
  return {
    run: () => mutation.mutate(),
    reset: mutation.reset,
    busy: mutation.isPending,
    done: mutation.isSuccess,
    step,
    hash,
    error: mutation.error ? explainError(mutation.error) : undefined,
  };
}
export type Action = ReturnType<typeof useAction>;
