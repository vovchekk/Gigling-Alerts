import fs from 'node:fs';
import path from 'node:path';

const defaultFilters = {
  minRaces: 30,
  rarityMode: 'pet',
  minRarity: 'Rare',
  eggType: 'Void ROM',
  priceMinUsd: 5,
  priceMaxUsd: 8,
  faction: 'any'
};

export class Store {
  constructor(file) {
    this.file = file;
    this.state = this.load();
  }

  load() {
    if (!fs.existsSync(this.file)) {
      return {
        chats: {},
        seen: { racing: [], opensea: [] },
        blockedOpenSeaMakers: [],
        meta: { openseaAfter: Math.floor(Date.now() / 1000) - 300 }
      };
    }

    const parsed = JSON.parse(fs.readFileSync(this.file, 'utf8'));
    parsed.chats ||= {};
    parsed.seen ||= { racing: [], opensea: [] };
    parsed.seen.racing ||= [];
    parsed.seen.opensea ||= [];
    parsed.blockedOpenSeaMakers ||= [];
    parsed.meta ||= {};
    parsed.meta.openseaAfter ||= Math.floor(Date.now() / 1000) - 300;
    return parsed;
  }

  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(this.state, null, 2));
  }

  ensureChat(chatId) {
    const id = String(chatId);
    const now = Math.floor(Date.now() / 1000);
    this.state.chats[id] ||= {
      racingEnabled: true,
      openseaEnabled: false,
      filters: { ...defaultFilters },
      awaiting: null,
      createdAt: now,
      lastSeenAt: now,
      user: {}
    };
    this.state.chats[id].filters = { ...defaultFilters, ...this.state.chats[id].filters };
    delete this.state.chats[id].filters.priceMin;
    delete this.state.chats[id].filters.priceMax;
    this.state.chats[id].awaiting ||= null;
    this.state.chats[id].createdAt ||= now;
    this.state.chats[id].lastSeenAt ||= now;
    this.state.chats[id].user ||= {};
    this.save();
    return this.state.chats[id];
  }

  getChat(chatId) {
    return this.ensureChat(chatId);
  }

  allChats() {
    return Object.entries(this.state.chats).map(([chatId, settings]) => ({ chatId, settings }));
  }

  touchChat(chatId, from = null) {
    if (!chatId) return null;
    const chat = this.ensureChat(chatId);
    chat.lastSeenAt = Math.floor(Date.now() / 1000);
    if (from) {
      chat.user = {
        id: String(from.id || chatId),
        username: from.username || null,
        firstName: from.first_name || null,
        lastName: from.last_name || null,
        languageCode: from.language_code || null
      };
    }
    this.save();
    return chat;
  }

  enabledChats(kind) {
    const key = kind === 'racing' ? 'racingEnabled' : 'openseaEnabled';
    return this.allChats().filter(({ settings }) => settings[key]);
  }

  setEnabled(chatId, kind, enabled) {
    const chat = this.ensureChat(chatId);
    if (kind === 'racing') chat.racingEnabled = enabled;
    if (kind === 'opensea') chat.openseaEnabled = enabled;
    this.save();
  }

  updateFilters(chatId, patch) {
    const chat = this.ensureChat(chatId);
    chat.filters = { ...chat.filters, ...patch };
    this.save();
    return chat.filters;
  }

  setAwaiting(chatId, awaiting) {
    const chat = this.ensureChat(chatId);
    chat.awaiting = awaiting;
    this.save();
  }

  hasSeen(kind, key) {
    return this.state.seen[kind].includes(key);
  }

  markSeen(kind, key, max = 500) {
    const seen = this.state.seen[kind];
    if (!seen.includes(key)) seen.push(key);
    while (seen.length > max) seen.shift();
    this.save();
  }

  getMeta(key, fallback = null) {
    return this.state.meta[key] ?? fallback;
  }

  setMeta(key, value) {
    this.state.meta[key] = value;
    this.save();
  }

  getBlockedOpenSeaMakers() {
    this.state.blockedOpenSeaMakers ||= [];
    return this.state.blockedOpenSeaMakers;
  }

  blockOpenSeaMaker(address) {
    const normalized = normalizeAddress(address);
    if (!normalized) return false;
    this.state.blockedOpenSeaMakers ||= [];
    if (!this.state.blockedOpenSeaMakers.includes(normalized)) {
      this.state.blockedOpenSeaMakers.push(normalized);
      this.save();
    }
    return true;
  }

  unblockOpenSeaMaker(address) {
    const normalized = normalizeAddress(address);
    if (!normalized) return false;
    this.state.blockedOpenSeaMakers ||= [];
    const before = this.state.blockedOpenSeaMakers.length;
    this.state.blockedOpenSeaMakers = this.state.blockedOpenSeaMakers.filter((item) => item !== normalized);
    if (this.state.blockedOpenSeaMakers.length !== before) this.save();
    return true;
  }
}

function normalizeAddress(address) {
  const text = String(address || '').trim().toLowerCase();
  return /^0x[a-f0-9]{40}$/.test(text) ? text : null;
}
