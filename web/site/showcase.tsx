import { hydrateRoot } from 'react-dom/client';

import { Showcase } from '@/components/Showcase';

hydrateRoot(document.getElementById('showcase')!, <Showcase />);
