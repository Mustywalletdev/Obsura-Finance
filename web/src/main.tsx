import '@fontsource-variable/source-sans-3';
import '@fontsource-variable/source-serif-4';
import './styles.css';

import { QueryClientProvider } from '@tanstack/react-query';
import { ZamaProvider } from '@zama-fhe/react-sdk';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { WagmiProvider } from 'wagmi';

import { App } from './App';
import { queryClient, wagmiConfig, zamaConfig } from './config';
import { RevealProvider } from './reveal';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <WagmiProvider config={wagmiConfig}>
      <QueryClientProvider client={queryClient}>
        <ZamaProvider config={zamaConfig}>
          <RevealProvider><App /></RevealProvider>
        </ZamaProvider>
      </QueryClientProvider>
    </WagmiProvider>
  </StrictMode>,
);
