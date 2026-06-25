import 'dotenv/config';

function parseCsv(value) {
  return String(value || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

export const config = {
  telegramBotToken: process.env.TELEGRAM_BOT_TOKEN || '',
  openseaApiKey: process.env.OPENSEA_API_KEY || '',
  adminIds: parseCsv(process.env.ADMIN_IDS),
  dataFile: process.env.DATA_FILE || './data/bot-state.json',
  racingPollMs: Number(process.env.RACING_POLL_MS || 60_000),
  openseaPollMs: Number(process.env.OPENSEA_POLL_MS || 45_000),
  headless: String(process.env.HEADLESS || 'true').toLowerCase() !== 'false',
  racingUrl: 'https://www.giglingracing.com/racing',
  openseaCollectionSlug: 'gigaverse-giglings',
  openseaCollectionUrl: 'https://opensea.io/collection/gigaverse-giglings',
  giglingContract: '0xd320831c876190c7ef79376ffcc889756f038e04',
  giglingChain: 'abstract'
};

export const rarityOrder = ['Uncommon', 'Rare', 'Epic', 'Legendary', 'Relic', 'Giga'];

export function normalizeRarity(value) {
  if (!value) return null;
  const text = String(value).trim().toLowerCase();
  return rarityOrder.find((rarity) => rarity.toLowerCase() === text) || null;
}
