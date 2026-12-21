import { copyFile, mkdir } from 'node:fs/promises';
import path from 'node:path';

/** Only dist/ is packed into the app, so the window's icon goes there; src/main/windows.ts reads it as dist/icon.png. */
export async function copyWindowIcon({ appFolder, distFolder }) {
  await mkdir(distFolder, { recursive: true });
  await copyFile(path.join(appFolder, 'build', 'icon.png'), path.join(distFolder, 'icon.png'));
}
