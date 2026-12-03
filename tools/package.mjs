import { packager } from '@electron/packager';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const platform = process.argv[2] || process.platform;
const arch = process.argv[3] || process.arch;

const outputs = await packager({
  dir: root, out: path.join(root, 'build'), name: 'Magnet Decoder',
  executableName: 'MagnetDecoder', appBundleId: 'app.magnetdecoder.desktop',
  appCategoryType: 'public.app-category.utilities',
  electronVersion: '45.6.0', platform, arch, overwrite: true, asar: true,
  download: { cacheRoot: process.env.ELECTRON_CACHE },
  electronZipDir: process.env.ELECTRON_ZIP_DIR,
  tmpdir: process.env.MAGNET_BUILD_TEMP,
  icon: path.join(root, 'app/icons/magnet'),
  ignore: [/^\/(?:\.git(?:hub)?|build|dist|tools|node_modules)(?:\/|$)/,
    /^\/(?:README\.md|package-lock\.json|\.gitignore|\.gitattributes)$/],
  win32metadata: { ProductName: 'Magnet Decoder', FileDescription: '磁力链接解码器' },
});
for (const output of outputs) console.log(output);
