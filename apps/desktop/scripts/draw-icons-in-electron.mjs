// Runs inside Electron, started by make-icons.mjs: draws the SVG once per size in a window that is never shown, and
// writes the pictures to a JSON file. Each size is drawn from the shapes, not shrunk from a bigger picture.
import { readFile, writeFile } from 'node:fs/promises';
import { app, BrowserWindow } from 'electron';

const [svgPath, outputPath, userDataFolder, sizesText] = process.argv.slice(-4);
app.setPath('userData', userDataFolder);
app.commandLine.appendSwitch('force-device-scale-factor', '1');
app.disableHardwareAcceleration();

/* global document, Image -- this function runs in the page */
async function drawSizes({ svgUrl, sizes }) {
  const image = new Image();
  image.src = svgUrl;
  await image.decode();
  return sizes.map((size) => {
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    context.drawImage(image, 0, 0, size, size);
    const pixels = context.getImageData(0, 0, size, size).data;
    return { size, rgbaBase64: new Uint8Array(pixels.buffer).toBase64(), pngBase64: canvas.toDataURL('image/png').split(',')[1] };
  });
}

async function drawAndSave() {
  const svgUrl = `data:image/svg+xml;base64,${(await readFile(svgPath)).toString('base64')}`;
  const window = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
  await window.loadURL('about:blank');
  const pictures = await window.webContents.executeJavaScript(`(${drawSizes.toString()})(${JSON.stringify({ svgUrl, sizes: sizesText.split(',').map(Number) })})`);
  await writeFile(outputPath, JSON.stringify(pictures));
}

// Not awaited at the top level: Electron gets ready only after this file has finished loading.
void app.whenReady().then(drawAndSave).then(
  () => { app.exit(0); },
  (error) => {
    console.error(error);
    app.exit(1);
  },
);
