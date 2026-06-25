import { chromium } from 'playwright';
import { racingAlert } from '../messages.js';
import { notifyChats } from '../notifier.js';

export class RacingWatcher {
  constructor({ bot, store, config }) {
    this.bot = bot;
    this.store = store;
    this.config = config;
    this.browser = null;
    this.page = null;
    this.timer = null;
  }

  async start() {
    this.browser = await chromium.launch({ headless: this.config.headless });
    this.page = await this.browser.newPage({ viewport: { width: 1400, height: 900 } });
    await this.check();
    this.timer = setInterval(() => this.check().catch((error) => {
      console.error('[racing]', error.message);
    }), this.config.racingPollMs);
  }

  async stop() {
    if (this.timer) clearInterval(this.timer);
    if (this.browser) await this.browser.close();
  }

  async check() {
    const chats = this.store.enabledChats('racing');
    if (chats.length === 0) return;

    await this.page.goto(this.config.racingUrl, { waitUntil: 'networkidle', timeout: 45_000 });
    await this.page.waitForTimeout(2_000);
    const text = await this.page.locator('body').innerText({ timeout: 10_000 });
    const lobby = parseCambriaLobby(text);
    if (!lobby) return;

    const key = lobby.raceId || lobby.title;
    if (this.store.hasSeen('racing', key)) return;

    this.store.markSeen('racing', key);
    await notifyChats(this.bot, chats, racingAlert(lobby));
  }
}

export function parseCambriaLobby(text) {
  const compact = text.replace(/\s+/g, ' ').trim();
  const titleMatch = compact.match(/Win\s+Cambria\s+Dungeon\s+Keys/i);
  if (!titleMatch) return null;

  const afterTitle = compact.slice(titleMatch.index, titleMatch.index + 320);
  const around = compact.slice(Math.max(0, titleMatch.index - 120), titleMatch.index + 320);
  const raceId = afterTitle.match(/#\d{3,}/)?.[0] || around.match(/#\d{3,}/)?.[0] || null;
  const entry = around.match(/Entry\s+Free|Entry\s+[0-9.]+\s+\w+/i)?.[0] || null;

  return {
    title: 'Win Cambria Dungeon Keys',
    raceId,
    entry
  };
}
