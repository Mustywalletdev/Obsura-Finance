import { renderToStaticMarkup, renderToString } from 'react-dom/server';

import { Compare } from '@/components/Compare';
import { Features } from '@/components/Features';
import { Showcase } from '@/components/Showcase';

/** The React parts of the page, as HTML. Only the showcase is interactive, so only it is hydrated. */
export const parts = {
  showcase: renderToString(<Showcase />),
  features: renderToStaticMarkup(<Features />),
  compare: renderToStaticMarkup(<Compare />),
};
