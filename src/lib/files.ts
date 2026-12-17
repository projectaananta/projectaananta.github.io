import fs from 'node:fs';
import path from 'node:path';

/** Whether a file is in `public/` (checked at build time). */
export const inPublic = (src: string) => fs.existsSync(path.join(process.cwd(), 'public', src));
