import { copyFile, mkdir } from 'node:fs/promises';
import path from 'node:path';

const WINDOW_ICON_FILE_NAMES = ['icon.ico', 'icon.png'];

/** Only dist/ is packed into the app, so the window's icons go there; src/main/windows.ts picks one of them. */
export async function copyWindowIcons({ appFolder, distFolder }) {
  await mkdir(distFolder, { recursive: true });
  for (const fileName of WINDOW_ICON_FILE_NAMES) await copyFile(path.join(appFolder, 'build', fileName), path.join(distFolder, fileName));
}
