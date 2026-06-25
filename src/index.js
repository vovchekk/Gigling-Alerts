import { config } from './config.js';
import { Store } from './store.js';
import { createBot } from './bot.js';
import { RacingWatcher } from './watchers/racing.js';
import { OpenSeaWatcher } from './watchers/opensea.js';

if (!config.telegramBotToken) {
  console.error('TELEGRAM_BOT_TOKEN is required. Copy .env.example to .env and fill it.');
  process.exit(1);
}

const store = new Store(config.dataFile);
const bot = createBot(config.telegramBotToken, store, config);
const racingWatcher = new RacingWatcher({ bot, store, config });
const openseaWatcher = new OpenSeaWatcher({ bot, store, config });

bot.launch()
  .then(() => console.log('[bot] polling stopped'))
  .catch((error) => {
    console.error('[bot] failed to launch:', error.message);
    process.exit(1);
  });
console.log('[bot] started');

racingWatcher.start().catch((error) => {
  console.error('[racing] failed to start:', error.message);
});
openseaWatcher.start();

const shutdown = async (signal) => {
  console.log(`[bot] ${signal}, stopping...`);
  bot.stop(signal);
  openseaWatcher.stop();
  await racingWatcher.stop();
  process.exit(0);
};

process.once('SIGINT', () => shutdown('SIGINT'));
process.once('SIGTERM', () => shutdown('SIGTERM'));
