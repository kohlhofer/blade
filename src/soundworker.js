import { SOUNDS, makeSound } from './citysounds.js';
// one bad number would silence the whole mix for good, so a loop with any in it is left out
for (const kind of SOUNDS) { const data = makeSound(kind); if (data.every(Number.isFinite)) postMessage({ kind, data }, [data.buffer]); }
close();
