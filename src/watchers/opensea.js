import { config as baseConfig, rarityOrder } from '../config.js';
import { openseaAlert } from '../messages.js';
import { notifyChats } from '../notifier.js';

export class OpenSeaWatcher {
  constructor({ bot, store, config }) {
    this.bot = bot;
    this.store = store;
    this.config = config;
    this.timer = null;
    this.ethUsdCache = { rate: null, expiresAt: 0 };
  }

  start() {
    if (!this.config.openseaApiKey) {
      console.warn('[opensea] OPENSEA_API_KEY is missing; OpenSea watcher is disabled.');
      return;
    }
    console.log(`[opensea] watcher started, polling every ${this.config.openseaPollMs}ms`);
    this.check().catch((error) => console.error('[opensea]', error.message));
    this.timer = setInterval(() => this.check().catch((error) => {
      console.error('[opensea]', error.message);
    }), this.config.openseaPollMs);
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
  }

  async check() {
    const chats = this.store.enabledChats('opensea');
    if (chats.length === 0) {
      this.store.setMeta('openseaLastCheck', {
        at: Math.floor(Date.now() / 1000),
        enabledChats: 0,
        events: 0,
        matched: 0,
        sent: 0,
        note: 'no enabled chats'
      });
      return;
    }

    const after = this.store.getMeta('openseaAfter', Math.floor(Date.now() / 1000) - 300);
    const events = await this.fetchListingEvents(after);
    const chronological = events.map(normalizeEvent).filter(Boolean).sort((a, b) => a.timestamp - b.timestamp);
    const noisyMakers = detectNoisyMakers(chronological);
    const blockedMakers = this.store.getBlockedOpenSeaMakers();
    const ethUsdRate = await this.getEthUsdRate();

    let newestTimestamp = after;
    let matchedCount = 0;
    let sentCount = 0;
    for (const item of chronological) {
      newestTimestamp = Math.max(newestTimestamp, item.timestamp || after);
      if (this.store.hasSeen('opensea', item.key)) continue;

      if (!item.traits?.length) {
        item.traits = await this.fetchNftTraits(item.identifier);
      }
      enrichFromTraits(item);
      enrichUsdPrice(item, ethUsdRate);

      const matchedChats = chats.filter(({ settings }) => matchesFilters(item, settings.filters, { noisyMakers, blockedMakers }));
      this.store.markSeen('opensea', item.key);
      if (matchedChats.length > 0) {
        matchedCount += 1;
        const results = await notifyChats(this.bot, matchedChats, openseaAlert(item));
        sentCount += results.filter((result) => result.status === 'fulfilled').length;
      }
    }

    this.store.setMeta('openseaAfter', Math.max(newestTimestamp, Math.floor(Date.now() / 1000) - 10));
    this.store.setMeta('openseaLastCheck', {
      at: Math.floor(Date.now() / 1000),
      after,
      enabledChats: chats.length,
      events: events.length,
      normalized: chronological.length,
      matched: matchedCount,
      sent: sentCount,
      newestTimestamp
    });
    if (matchedCount > 0 || events.length > 0) {
      console.log(`[opensea] check events=${events.length} matched=${matchedCount} sent=${sentCount}`);
    }
  }

  async fetchListingEvents(after) {
    const url = new URL(`https://api.opensea.io/api/v2/events/collection/${this.config.openseaCollectionSlug}`);
    url.searchParams.set('event_type', 'listing');
    url.searchParams.set('after', String(after));
    url.searchParams.set('limit', '50');

    const data = await this.fetchJson(url);
    return data.asset_events || data.events || [];
  }

  async fetchNftTraits(identifier) {
    if (!identifier) return [];
    const url = new URL(
      `https://api.opensea.io/api/v2/chain/${this.config.giglingChain}/contract/${this.config.giglingContract}/nfts/${identifier}`
    );
    const data = await this.fetchJson(url);
    return data.nft?.traits || data.traits || [];
  }

  async fetchJson(url) {
    return fetchOpenSeaJson(url, this.config.openseaApiKey);
  }

  async getEthUsdRate() {
    const now = Date.now();
    if (this.ethUsdCache.rate && this.ethUsdCache.expiresAt > now) return this.ethUsdCache.rate;

    const url = new URL('https://api.coingecko.com/api/v3/simple/price');
    url.searchParams.set('ids', 'ethereum');
    url.searchParams.set('vs_currencies', 'usd');

    const response = await fetch(url, { headers: { accept: 'application/json' } });
    if (!response.ok) {
      console.warn(`[opensea] ETH/USD fetch failed: ${response.status}`);
      return this.ethUsdCache.rate;
    }

    const data = await response.json();
    const rate = Number(data.ethereum?.usd);
    if (!Number.isFinite(rate) || rate <= 0) return this.ethUsdCache.rate;

    this.ethUsdCache = { rate, expiresAt: now + 5 * 60_000 };
    return rate;
  }
}

function normalizeEvent(event) {
  const nft = event.nft || event.asset || event.item || {};
  const identifier = String(nft.identifier || nft.token_id || event.token_id || event.nft_identifier || '');
  if (!identifier) return null;

  const timestamp = parseTimestamp(event.event_timestamp || event.created_date || event.created_at || event.listing_time);
  const key = event.event_id || event.id || event.order_hash || `${identifier}:${timestamp}:${JSON.stringify(event.payment || event.price || {})}`;
  const priceEth = parsePriceEth(event);

  return {
    key: String(key),
    identifier,
    name: nft.name || `Gigling #${identifier}`,
    timestamp,
    priceEth,
    traits: nft.traits || event.traits || [],
    maker: normalizeAddress(event.maker || event.from_account?.address || event.maker_address),
    makerName: event.maker_username || event.from_account?.user?.username || event.from_account?.username || null,
    url: `https://opensea.io/item/${baseConfig.giglingChain}/${baseConfig.giglingContract}/${identifier}`
  };
}

function parseTimestamp(value) {
  if (typeof value === 'number') return value > 10_000_000_000 ? Math.floor(value / 1000) : value;
  const parsed = Date.parse(value || '');
  return Number.isFinite(parsed) ? Math.floor(parsed / 1000) : Math.floor(Date.now() / 1000);
}

function parsePriceEth(event) {
  const payment = event.payment || event.price || event.starting_price || event.ending_price || null;
  if (payment && typeof payment === 'object') {
    const raw = payment.quantity ?? payment.value ?? payment.amount ?? payment.current?.value;
    const decimals = Number(payment.decimals ?? payment.current?.decimals ?? 18);
    const symbol = payment.symbol || payment.token_symbol || payment.current?.currency || 'ETH';
    if (raw != null && /^(ETH|WETH)$/i.test(symbol)) {
      return Number((Number(raw) / 10 ** decimals).toFixed(6));
    }
  }

  const direct = event.base_price || event.current_price || event.price;
  if (typeof direct === 'string' && /^\d+$/.test(direct)) return Number((Number(direct) / 1e18).toFixed(6));
  if (typeof direct === 'number') return direct > 1000 ? Number((direct / 1e18).toFixed(6)) : direct;
  return null;
}

function enrichFromTraits(item) {
  item.state = stringTrait(item.traits, 'State');
  item.racesRun = numberTrait(item.traits, 'Races Run');
  item.rarity = stringTrait(item.traits, 'Rarity');
  item.rarityRank = rarityRank(item.rarity);
  item.eggType = stringTrait(item.traits, 'Egg Type');
  item.faction = normalizeFactionTrait(stringTrait(item.traits, 'Faction'));
}

function enrichUsdPrice(item, ethUsdRate) {
  if (item.priceEth == null || !ethUsdRate) {
    item.priceUsd = null;
    return;
  }
  item.priceUsd = Number((item.priceEth * ethUsdRate).toFixed(2));
}

function traitValue(traits, traitType) {
  const found = traits.find((trait) => {
    const type = trait.trait_type || trait.traitType || trait.type || '';
    return String(type).toLowerCase() === traitType.toLowerCase();
  });
  return found?.value ?? found?.trait_value ?? null;
}

function numberTrait(traits, traitType) {
  const value = traitValue(traits, traitType);
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function stringTrait(traits, traitType) {
  const value = traitValue(traits, traitType);
  return value == null ? null : String(value);
}

export function matchesFilters(item, filters, context = {}) {
  return explainFilters(item, filters, context).length === 0;
}

export function explainFilters(item, filters, context = {}) {
  const reasons = [];
  const maker = normalizeAddress(item.maker);
  const blockedMakers = context.blockedMakers || [];
  const noisyMakers = context.noisyMakers || new Set();

  if (maker && blockedMakers.includes(maker)) reasons.push('blocked seller');
  if (maker && noisyMakers.has(maker)) reasons.push('spam seller');

  if (filters.priceMinUsd != null && (item.priceUsd == null || item.priceUsd < filters.priceMinUsd)) {
    reasons.push(`price below $${filters.priceMinUsd}`);
  }
  if (filters.priceMaxUsd != null && (item.priceUsd == null || item.priceUsd > filters.priceMaxUsd)) {
    reasons.push(`price above $${filters.priceMaxUsd}`);
  }

  if (filters.rarityMode === 'egg') {
    const eggType = String(filters.eggType || 'any').trim().toLowerCase();
    if (eggType === 'any') {
      if (!item.eggType) reasons.push('not an egg listing');
      return reasons;
    }
    if (String(item.eggType || '').trim().toLowerCase() !== eggType) reasons.push(`egg type is ${item.eggType || 'none'}`);
    return reasons;
  }

  if (item.racesRun == null || item.racesRun < filters.minRaces) reasons.push(`races below ${filters.minRaces}`);

  if (filters.minRarity) {
    const wanted = rarityOrder.indexOf(filters.minRarity);
    const actual = item.rarityRank ?? rarityRank(item.rarity);
    if (actual < wanted) reasons.push(`rarity below ${filters.minRarity}`);
  }

  const faction = String(filters.faction || 'any').trim().toLowerCase();
  const itemFaction = String(item.faction || '').trim().toLowerCase();
  if (faction === 'none' && itemFaction) reasons.push(`has faction ${item.faction}`);
  if ((faction === 'with_faction' || faction === 'with faction') && !itemFaction) reasons.push('has no faction');
  if (faction !== 'any' && faction !== 'none' && faction !== 'with_faction' && faction !== 'with faction' && !itemFaction) {
    reasons.push('has no faction');
  }

  return reasons;
}

function rarityRank(value) {
  if (value == null) return -1;
  const numeric = Number(value);
  if (Number.isFinite(numeric)) return numeric - 1;
  return rarityOrder.findIndex((rarity) => rarity.toLowerCase() === String(value).trim().toLowerCase());
}

function normalizeFactionTrait(value) {
  if (value == null) return null;
  const text = String(value).trim();
  if (!text || text.toLowerCase() === 'none') return null;
  return text;
}

function normalizeAddress(address) {
  const text = String(address || '').trim().toLowerCase();
  return /^0x[a-f0-9]{40}$/.test(text) ? text : null;
}

function detectNoisyMakers(items) {
  const now = Math.floor(Date.now() / 1000);
  const windowSeconds = 10 * 60;
  const maxListings = 5;
  const counts = new Map();

  for (const item of items) {
    const maker = normalizeAddress(item.maker);
    if (!maker || item.timestamp < now - windowSeconds) continue;
    counts.set(maker, (counts.get(maker) || 0) + 1);
  }

  return new Set([...counts.entries()].filter(([, count]) => count >= maxListings).map(([maker]) => maker));
}

async function fetchOpenSeaJson(url, apiKey) {
  const response = await fetch(url, {
    headers: {
      accept: 'application/json',
      'x-api-key': apiKey
    }
  });

  if (!response.ok) {
    const body = await response.text().catch(() => '');
    throw new Error(`OpenSea ${response.status}: ${body.slice(0, 160)}`);
  }
  return response.json();
}

export async function debugRecentOpenSeaListings(config, filters, limit = 10) {
  const after = Math.floor(Date.now() / 1000) - 6 * 3600;
  const url = new URL(`https://api.opensea.io/api/v2/events/collection/${config.openseaCollectionSlug}`);
  url.searchParams.set('event_type', 'listing');
  url.searchParams.set('after', String(after));
  url.searchParams.set('limit', String(limit));

  const data = await fetchOpenSeaJson(url, config.openseaApiKey);
  const events = data.asset_events || data.events || [];
  const ethUsdRate = await fetchEthUsdRate();
  const normalized = events.map(normalizeEvent).filter(Boolean);
  const noisyMakers = detectNoisyMakers(normalized);

  return normalized.map((item) => {
    enrichFromTraits(item);
    enrichUsdPrice(item, ethUsdRate);
    const reasons = explainFilters(item, filters, { noisyMakers, blockedMakers: [] });
    return {
      ...item,
      passed: reasons.length === 0,
      reasons
    };
  });
}

async function fetchEthUsdRate() {
  const url = new URL('https://api.coingecko.com/api/v3/simple/price');
  url.searchParams.set('ids', 'ethereum');
  url.searchParams.set('vs_currencies', 'usd');
  const response = await fetch(url, { headers: { accept: 'application/json' } });
  if (!response.ok) return null;
  const data = await response.json();
  const rate = Number(data.ethereum?.usd);
  return Number.isFinite(rate) && rate > 0 ? rate : null;
}
