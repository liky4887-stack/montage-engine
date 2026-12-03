import { config } from './config.js';
import { newPairingCode } from './auth.js';
import { buildApp } from './server.js';

const start = async () => {
  const app = await buildApp();
  try {
    const pairingCode = newPairingCode();
    await app.listen({ port: config.port, host: config.host });
    console.log('====================================');
    console.log(`ClipForge engine on http://${config.host}:${config.port} (this phone only)`);
    console.log(`PAIRING CODE: ${pairingCode}`);
    console.log('====================================');
  } catch (err) {
    app.log.error(err);
    process.exit(1);
  }
};
start();
