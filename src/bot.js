import { Telegraf } from 'telegraf';
import {
  cambriaMenu,
  factionMenu,
  formatFilters,
  mainMenu,
  mainReplyKeyboard,
  openseaAlert,
  openseaMenu,
  priceMenu,
  racesMenu,
  rarityMenu
} from './messages.js';
import { normalizeRarity } from './config.js';
import { debugRecentOpenSeaListings, OpenSeaWatcher } from './watchers/opensea.js';

export function createBot(token, store, config = null) {
  const bot = new Telegraf(token);
  const adminIds = new Set((config?.adminIds || []).map(String));

  const sendMenu = async (ctx) => {
    const chat = store.ensureChat(ctx.chat.id);
    const menu = mainMenu(chat);
    await ctx.reply(menu.text, { reply_markup: mainReplyKeyboard() });
  };

  bot.use(async (ctx, next) => {
    const chatId = ctx.chat?.id || ctx.from?.id;
    if (chatId) store.touchChat(chatId, ctx.from);
    await next();
  });

  bot.start(sendMenu);
  bot.command('menu', sendMenu);

  bot.hears(/^(🏁\s*)?Cambria$/i, async (ctx) => {
    store.setAwaiting(ctx.chat.id, null);
    await replyMenu(ctx, cambriaMenu(store.getChat(ctx.chat.id)));
  });

  bot.hears(/^(🌊\s*)?OpenSea$/i, async (ctx) => {
    store.setAwaiting(ctx.chat.id, null);
    await replyMenu(ctx, openseaMenu(store.getChat(ctx.chat.id)));
  });

  bot.command('admin', async (ctx) => {
    if (!isAdmin(ctx, adminIds)) {
      await ctx.reply('Admin only.');
      return;
    }
    await ctx.reply(formatAdminPanel(store, config), {
      reply_markup: { inline_keyboard: [[{ text: 'Refresh', callback_data: 'admin:refresh' }]] }
    });
  });

  bot.command('racing_on', async (ctx) => {
    store.setEnabled(ctx.chat.id, 'racing', true);
    await ctx.reply('Racing alerts enabled.');
  });

  bot.command('racing_off', async (ctx) => {
    store.setEnabled(ctx.chat.id, 'racing', false);
    await ctx.reply('Racing alerts disabled.');
  });

  bot.command('os_on', async (ctx) => {
    store.setEnabled(ctx.chat.id, 'opensea', true);
    await ctx.reply('OpenSea alerts enabled.');
  });

  bot.command('os_off', async (ctx) => {
    store.setEnabled(ctx.chat.id, 'opensea', false);
    await ctx.reply('OpenSea alerts disabled.');
  });

  bot.command('filters', async (ctx) => {
    await ctx.reply(formatFilters(store.getChat(ctx.chat.id).filters));
  });

  bot.command('os_debug', async (ctx) => {
    if (!config?.openseaApiKey) {
      await ctx.reply('OPENSEA_API_KEY is missing.');
      return;
    }

    const chat = store.getChat(ctx.chat.id);
    const rows = await debugRecentOpenSeaListings(config, chat.filters, 10);
    if (rows.length === 0) {
      await ctx.reply('No OpenSea listing events found in the last 6 hours.');
      return;
    }

    await ctx.reply(formatOpenSeaDebug(rows));
  });

  bot.command('os_status', async (ctx) => {
    const chat = store.getChat(ctx.chat.id);
    const after = store.getMeta('openseaAfter', null);
    const lastCheck = store.getMeta('openseaLastCheck', null);
    const lines = [
      'OpenSea watcher status',
      '',
      `Alerts: ${chat.openseaEnabled ? 'ON' : 'OFF'}`,
      `API key: ${config?.openseaApiKey ? 'set' : 'missing'}`,
      `Poll: ${config?.openseaPollMs ?? '?'}ms`,
      `Checkpoint: ${after ? formatUnix(after) : 'none'}`,
      '',
      lastCheck
        ? [
            `Last check: ${formatUnix(lastCheck.at)}`,
            `Events: ${lastCheck.events ?? 0}`,
            `Matched: ${lastCheck.matched ?? 0}`,
            `Sent: ${lastCheck.sent ?? 0}`,
            lastCheck.note ? `Note: ${lastCheck.note}` : null
          ].filter(Boolean).join('\n')
        : 'Last check: never recorded'
    ];
    await ctx.reply(lines.join('\n'));
  });

  bot.command('os_check', async (ctx) => {
    if (!config?.openseaApiKey) {
      await ctx.reply('OPENSEA_API_KEY is missing.');
      return;
    }
    await ctx.reply('Running OpenSea check now...');
    const watcher = new OpenSeaWatcher({ bot, store, config });
    await watcher.check();
    const lastCheck = store.getMeta('openseaLastCheck', null);
    await ctx.reply(lastCheck
      ? `Check done. Events: ${lastCheck.events}, matched: ${lastCheck.matched}, sent: ${lastCheck.sent}.`
      : 'Check done.');
  });

  bot.command('os_catchup', async (ctx) => {
    if (!config?.openseaApiKey) {
      await ctx.reply('OPENSEA_API_KEY is missing.');
      return;
    }

    const chat = store.getChat(ctx.chat.id);
    const rows = await debugRecentOpenSeaListings(config, chat.filters, 20);
    const matches = rows.filter((row) => row.passed && !store.hasSeen('opensea', row.key));

    if (matches.length === 0) {
      await ctx.reply('No unseen PASS listings in recent OpenSea events.');
      return;
    }

    for (const item of matches.slice(0, 5)) {
      await ctx.reply(openseaAlert(item), {
        disable_web_page_preview: false,
        reply_markup: mainReplyKeyboard()
      });
      store.markSeen('opensea', item.key);
    }

    await ctx.reply(`Sent ${Math.min(matches.length, 5)} catchup alert(s).`);
  });

  bot.command('os_block', async (ctx) => {
    const address = ctx.message.text.split(/\s+/)[1];
    if (!store.blockOpenSeaMaker(address)) {
      await ctx.reply('Usage: /os_block 0x1234...');
      return;
    }
    await ctx.reply(`Blocked OpenSea seller: ${address.toLowerCase()}`);
  });

  bot.command('os_unblock', async (ctx) => {
    const address = ctx.message.text.split(/\s+/)[1];
    if (!store.unblockOpenSeaMaker(address)) {
      await ctx.reply('Usage: /os_unblock 0x1234...');
      return;
    }
    await ctx.reply(`Unblocked OpenSea seller: ${address.toLowerCase()}`);
  });

  bot.command('os_blocklist', async (ctx) => {
    const blocked = store.getBlockedOpenSeaMakers();
    await ctx.reply(blocked.length ? `Blocked sellers:\n${blocked.join('\n')}` : 'Blocked sellers list is empty.');
  });

  bot.command('set_races', async (ctx) => {
    const value = Number(ctx.message.text.split(/\s+/)[1]);
    if (!Number.isFinite(value) || value < 0) {
      await ctx.reply('Usage: /set_races 30');
      return;
    }
    const filters = store.updateFilters(ctx.chat.id, { minRaces: Math.floor(value) });
    await ctx.reply(formatFilters(filters));
  });

  bot.command('set_rarity', async (ctx) => {
    const value = ctx.message.text.split(/\s+/).slice(1).join(' ');
    const rarity = normalizeRarity(value);
    if (!rarity) {
      await ctx.reply('Usage: /set_rarity Rare\nOptions: Uncommon, Rare, Epic, Legendary, Relic, Giga');
      return;
    }
    const filters = store.updateFilters(ctx.chat.id, { rarityMode: 'pet', minRarity: rarity });
    await ctx.reply(formatFilters(filters));
  });

  bot.command('set_price', async (ctx) => {
    const [, minRaw, maxRaw] = ctx.message.text.trim().split(/\s+/);
    const priceMinUsd = parseOptionalNumber(minRaw);
    const priceMaxUsd = parseOptionalNumber(maxRaw);
    if (priceMinUsd === undefined || priceMaxUsd === undefined) {
      await ctx.reply('Usage: /set_price 5 8\nUse any for no bound: /set_price any 8');
      return;
    }
    const filters = store.updateFilters(ctx.chat.id, { priceMinUsd, priceMaxUsd });
    await ctx.reply(formatFilters(filters));
  });

  bot.command('set_faction', async (ctx) => {
    const faction = normalizeFactionInput(ctx.message.text.split(/\s+/).slice(1).join(' ').trim());
    if (!faction) {
      await ctx.reply('Usage: /set_faction any | none | with_faction');
      return;
    }
    const filters = store.updateFilters(ctx.chat.id, { faction });
    await ctx.reply(formatFilters(filters));
  });

  bot.action('toggle:racing', async (ctx) => {
    const chat = store.getChat(ctx.chat.id);
    store.setEnabled(ctx.chat.id, 'racing', !chat.racingEnabled);
    await ctx.answerCbQuery();
    await showScreen(ctx, store, 'main');
  });

  bot.action('toggle:opensea', async (ctx) => {
    const chat = store.getChat(ctx.chat.id);
    store.setEnabled(ctx.chat.id, 'opensea', !chat.openseaEnabled);
    await ctx.answerCbQuery();
    await showScreen(ctx, store, 'main');
  });

  bot.action(/^toggle:(racing|opensea):(main|cambria|opensea)$/, async (ctx) => {
    const [, kind, screen] = ctx.match;
    const chat = store.getChat(ctx.chat.id);
    store.setEnabled(ctx.chat.id, kind, kind === 'racing' ? !chat.racingEnabled : !chat.openseaEnabled);
    await ctx.answerCbQuery();
    await showScreen(ctx, store, screen);
  });

  bot.action(/^screen:(main|cambria|opensea)$/, async (ctx) => {
    await ctx.answerCbQuery();
    await showScreen(ctx, store, ctx.match[1]);
  });

  bot.action(/^screen:filter:(races|rarity|price|faction)$/, async (ctx) => {
    await ctx.answerCbQuery();
    await showScreen(ctx, store, ctx.match[1]);
  });

  bot.action(/^filter:races:delta:(-?\d+)$/, async (ctx) => {
    const delta = Number(ctx.match[1]);
    const chat = store.getChat(ctx.chat.id);
    const minRaces = Math.max(0, chat.filters.minRaces + delta);
    store.updateFilters(ctx.chat.id, { minRaces });
    await ctx.answerCbQuery(`Races Run: ${minRaces}`);
    await showScreen(ctx, store, 'races');
  });

  bot.action(/^filter:races:set:(\d+)$/, async (ctx) => {
    const minRaces = Number(ctx.match[1]);
    store.updateFilters(ctx.chat.id, { minRaces });
    await ctx.answerCbQuery(`Races Run: ${minRaces}`);
    await showScreen(ctx, store, 'races');
  });

  bot.action(/^filter:rarity:([^:]+)$/, async (ctx) => {
    const rarity = normalizeRarity(ctx.match[1]);
    if (!rarity) {
      await ctx.answerCbQuery('Unknown rarity');
      return;
    }
    store.updateFilters(ctx.chat.id, { minRarity: rarity });
    await ctx.answerCbQuery(`Rarity: ${rarity}`);
    await showScreen(ctx, store, 'rarity');
  });

  bot.action(/^filter:rarityMode:(pet|egg)$/, async (ctx) => {
    const rarityMode = ctx.match[1];
    store.updateFilters(ctx.chat.id, { rarityMode });
    await ctx.answerCbQuery(rarityMode === 'egg' ? 'Egg Type mode' : 'Pet rarity mode');
    await showScreen(ctx, store, 'rarity');
  });

  bot.action(/^filter:rarity:pet:(.+)$/, async (ctx) => {
    const rarity = normalizeRarity(ctx.match[1]);
    if (!rarity) {
      await ctx.answerCbQuery('Unknown rarity');
      return;
    }
    store.updateFilters(ctx.chat.id, { rarityMode: 'pet', minRarity: rarity });
    await ctx.answerCbQuery(`Pet rarity: ${rarity}`);
    await showScreen(ctx, store, 'rarity');
  });

  bot.action(/^filter:rarity:egg:(.+)$/, async (ctx) => {
    const eggType = ctx.match[1];
    store.updateFilters(ctx.chat.id, { rarityMode: 'egg', eggType });
    await ctx.answerCbQuery(`Egg Type: ${eggType}`);
    await showScreen(ctx, store, 'rarity');
  });

  bot.action(/^filter:price:preset:any$/, async (ctx) => {
    store.updateFilters(ctx.chat.id, { priceMinUsd: null, priceMaxUsd: null });
    await ctx.answerCbQuery('Any price');
    await showScreen(ctx, store, 'price');
  });

  bot.action(/^filter:price:preset:max:([0-9.]+)$/, async (ctx) => {
    const priceMaxUsd = Number(ctx.match[1]);
    store.updateFilters(ctx.chat.id, { priceMinUsd: null, priceMaxUsd });
    await ctx.answerCbQuery(`Max $${priceMaxUsd}`);
    await showScreen(ctx, store, 'price');
  });

  bot.action(/^filter:price:preset:range:([0-9.]+):([0-9.]+)$/, async (ctx) => {
    const priceMinUsd = Number(ctx.match[1]);
    const priceMaxUsd = Number(ctx.match[2]);
    store.updateFilters(ctx.chat.id, { priceMinUsd, priceMaxUsd });
    await ctx.answerCbQuery(`$${priceMinUsd} - $${priceMaxUsd}`);
    await showScreen(ctx, store, 'price');
  });

  bot.action(/^await:(priceMin|priceMax)$/, async (ctx) => {
    const field = ctx.match[1];
    store.setAwaiting(ctx.chat.id, field);
    await ctx.answerCbQuery();
    await ctx.reply(`Send ${field === 'priceMin' ? 'minimum' : 'maximum'} price in USD. Send any to clear it.`);
  });

  bot.action(/^filter:faction:(.+)$/, async (ctx) => {
    const faction = normalizeFactionInput(ctx.match[1]);
    if (!faction) {
      await ctx.answerCbQuery('Unknown faction mode');
      return;
    }
    store.updateFilters(ctx.chat.id, { faction });
    await ctx.answerCbQuery(`Faction: ${faction}`);
    await showScreen(ctx, store, 'faction');
  });

  bot.action('admin:refresh', async (ctx) => {
    if (!isAdmin(ctx, adminIds)) {
      await ctx.answerCbQuery('Admin only');
      return;
    }
    await ctx.answerCbQuery('Updated');
    try {
      await ctx.editMessageText(formatAdminPanel(store, config), {
        reply_markup: { inline_keyboard: [[{ text: 'Refresh', callback_data: 'admin:refresh' }]] }
      });
    } catch (error) {
      if (!isMessageNotModified(error)) throw error;
    }
  });

  bot.on('text', async (ctx, next) => {
    const chat = store.getChat(ctx.chat.id);
    if (!chat.awaiting) {
      await next();
      return;
    }

    if (!['priceMin', 'priceMax'].includes(chat.awaiting)) {
      store.setAwaiting(ctx.chat.id, null);
      await next();
      return;
    }

    const value = parseOptionalNumber(ctx.message.text.trim());
    if (value === undefined) {
      await ctx.reply('Send a number like 5 or 8.5, or any to clear this limit.');
      return;
    }

    const filterKey = chat.awaiting === 'priceMin' ? 'priceMinUsd' : 'priceMaxUsd';
    store.updateFilters(ctx.chat.id, { [filterKey]: value });
    store.setAwaiting(ctx.chat.id, null);
    const menu = priceMenu(store.getChat(ctx.chat.id).filters);
    await ctx.reply(menu.text, { reply_markup: { inline_keyboard: menu.buttons } });
  });

  bot.catch((error, ctx) => {
    if (isMessageNotModified(error)) return;
    console.error('[telegram]', ctx.updateType, error);
  });

  return bot;
}

async function showScreen(ctx, store, screen) {
  const chat = store.getChat(ctx.chat.id);
  const menu = getMenu(screen, chat);
  try {
    await ctx.editMessageText(menu.text, { reply_markup: { inline_keyboard: menu.buttons } });
  } catch (error) {
    if (!isMessageNotModified(error)) throw error;
  }
}

async function replyMenu(ctx, menu) {
  await ctx.reply(menu.text, { reply_markup: { inline_keyboard: menu.buttons } });
}

function getMenu(screen, chat) {
  if (screen === 'cambria') return cambriaMenu(chat);
  if (screen === 'opensea') return openseaMenu(chat);
  if (screen === 'races') return racesMenu(chat.filters);
  if (screen === 'rarity') return rarityMenu(chat.filters);
  if (screen === 'price') return priceMenu(chat.filters);
  if (screen === 'faction') return factionMenu(chat.filters);
  return mainMenu(chat);
}

function parseOptionalNumber(value) {
  if (!value || value.toLowerCase() === 'any') return null;
  const parsed = Number(value.replace(',', '.'));
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
}

function normalizeFactionInput(value) {
  const text = String(value || '').trim().toLowerCase().replace(/\s+/g, '_');
  if (text === 'any' || text === 'none' || text === 'with_faction') return text;
  return null;
}

function isMessageNotModified(error) {
  return error?.response?.error_code === 400 && String(error.response.description || '').includes('message is not modified');
}

function isAdmin(ctx, adminIds) {
  if (adminIds.size === 0) return false;
  return adminIds.has(String(ctx.from?.id || ''));
}

function formatAdminPanel(store, config) {
  const chats = store.allChats();
  const racingEnabled = chats.filter(({ settings }) => settings.racingEnabled).length;
  const openseaEnabled = chats.filter(({ settings }) => settings.openseaEnabled).length;
  const bothEnabled = chats.filter(({ settings }) => settings.racingEnabled && settings.openseaEnabled).length;
  const blocked = store.getBlockedOpenSeaMakers();
  const lastCheck = store.getMeta('openseaLastCheck', null);
  const openseaSeen = store.state.seen?.opensea?.length || 0;
  const racingSeen = store.state.seen?.racing?.length || 0;
  const recentUsers = chats
    .slice()
    .sort((a, b) => (b.settings.lastSeenAt || 0) - (a.settings.lastSeenAt || 0))
    .slice(0, 10);

  const lines = [
    'Admin panel',
    '',
    `Users: ${chats.length}`,
    `Cambria ON: ${racingEnabled}`,
    `OpenSea ON: ${openseaEnabled}`,
    `Both ON: ${bothEnabled}`,
    '',
    'OpenSea watcher:',
    `API key: ${config?.openseaApiKey ? 'set' : 'missing'}`,
    `Poll: ${config?.openseaPollMs ?? '?'}ms`,
    lastCheck
      ? `Last check: ${formatUnix(lastCheck.at)}`
      : 'Last check: never recorded',
    lastCheck
      ? `Events/matched/sent: ${lastCheck.events ?? 0}/${lastCheck.matched ?? 0}/${lastCheck.sent ?? 0}`
      : null,
    '',
    `Seen OpenSea events: ${openseaSeen}`,
    `Seen racing lobbies: ${racingSeen}`,
    `Blocked sellers: ${blocked.length}`,
    '',
    'Recent users:',
    ...recentUsers.map(({ chatId, settings }) => formatAdminUser(chatId, settings))
  ];

  return lines.filter(Boolean).join('\n').slice(0, 3900);
}

function formatAdminUser(chatId, settings) {
  const user = settings.user || {};
  const name = [user.firstName, user.lastName].filter(Boolean).join(' ');
  const username = user.username ? `@${user.username}` : null;
  const label = username || name || `id:${chatId}`;
  const flags = [
    settings.racingEnabled ? 'C' : null,
    settings.openseaEnabled ? 'OS' : null
  ].filter(Boolean).join('+') || 'off';
  return `${label} (${chatId}) - ${flags}, last: ${formatUnix(settings.lastSeenAt)}`;
}

function formatOpenSeaDebug(rows) {
  const lines = ['OpenSea debug: latest listings', ''];
  for (const row of rows) {
    lines.push(
      `${row.passed ? '✅ PASS' : 'SKIP'} #${row.identifier}`,
      `Price: ${row.priceUsd == null ? 'unknown' : `$${row.priceUsd}`} (${row.priceEth ?? '?'} ETH)`,
      `Seller: ${row.makerName ? `${row.makerName} ` : ''}${row.maker || '?'}`,
      `State: ${row.state || '?'}`,
      row.eggType ? `Egg Type: ${row.eggType}` : `Rarity: ${row.rarity ?? '?'} | Races: ${row.racesRun ?? '?'} | Faction: ${row.faction || 'none'}`,
      row.reasons.length ? `Reason: ${row.reasons.join('; ')}` : 'Reason: matches filters',
      row.url,
      ''
    );
  }
  return lines.join('\n').slice(0, 3900);
}

function formatUnix(value) {
  if (!value) return 'none';
  return `${new Date(value * 1000).toISOString()} (${value})`;
}
