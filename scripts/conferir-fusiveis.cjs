/** Confere no programa montado se as travas do Electron ("electronFuses" no package.json) entraram mesmo. */
const { getCurrentFuseWire, FuseV1Options: F } = require('@electron/fuses');

const WANTED = {
  RunAsNode: false,
  EnableNodeOptionsEnvironmentVariable: false,
  EnableNodeCliInspectArguments: false,
  EnableEmbeddedAsarIntegrityValidation: true,
  OnlyLoadAppFromAsar: true,
  GrantFileProtocolExtraPrivileges: false,
};
getCurrentFuseWire(process.argv[2]).then((wire) => {
  const wrong = Object.entries(WANTED).filter(([name, on]) => String.fromCharCode(wire[F[name]]) !== (on ? '1' : '0'));
  if (wrong.length) {
    console.error(`Travas erradas: ${wrong.map(([n]) => n).join(', ')}`);
    process.exit(1);
  }
  console.log('Travas do programa conferidas.');
});
