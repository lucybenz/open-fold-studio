const { build, Platform, Arch } = require('electron-builder');
const path = require('node:path');
const pkg = require('../package.json');
const displayVersion = pkg.version.split('.').slice(0, 2).join('.');
build({
  targets: Platform.WINDOWS.createTarget(['portable'], Arch.x64),
  prepackaged: path.resolve('delivery/win-unpacked'),
  config: {
    directories: { output: 'delivery/portable' },
    artifactName: `${pkg.build.productName}-${displayVersion}.exe`,
    compression: 'store',
  },
  effectiveOptionComputed: async ([, commands]) => {
    // Keep NSIS's numeric Windows version but display the same label as the UI.
    commands.VIAddVersionKey = commands.VIAddVersionKey.map((line) =>
      line.replace(/(ProductVersion|FileVersion) "[^"]*"/, `$1 "${displayVersion}"`),
    );
    return false;
  },
}).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
