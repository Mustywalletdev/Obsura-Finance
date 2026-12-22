import '@fontsource-variable/schibsted-grotesk';
import '@fontsource-variable/geist-mono';
import './styles.css';

import { QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { WagmiProvider } from 'wagmi';

import { App } from './App';
import { queryClient, wagmiConfig } from './config';
import { RevealProvider } from './reveal';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <WagmiProvider config={wagmiConfig}>
      <QueryClientProvider client={queryClient}>
        <RevealProvider>
          <App />
        </RevealProvider>
      </QueryClientProvider>
    </WagmiProvider>
  </StrictMode>,
);
