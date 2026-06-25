import { rarityOrder } from './config.js';

export const eggTypeOptions = ['any', 'Inaugural Steed', 'Silver ROM', 'Gold ROM', 'Void ROM', 'Giga ROM'];

export function mainReplyKeyboard() {
  return {
    keyboard: [
      [{ text: '🏁 Cambria' }, { text: '🌊 OpenSea' }]
    ],
    resize_keyboard: true,
    is_persistent: true
  };
}

export function mainMenu(chat) {
  return {
    text: [
      '🔔 Gigling alerts',
      '',
      `🏁 Cambria: ${status(chat.racingEnabled)}`,
      `🌊 OpenSea: ${status(chat.openseaEnabled)}`,
      '',
      'Choose what to configure.'
    ].join('\n'),
    buttons: [
      [{ text: '🏁 Cambria racing alerts', callback_data: 'screen:cambria' }],
      [{ text: '🌊 OpenSea listing alerts', callback_data: 'screen:opensea' }]
    ]
  };
}

export function cambriaMenu(chat) {
  return {
    text: [
      '🏁 Cambria racing alerts',
      '',
      'Sends a notification when a Win Cambria Dungeon Keys racing lobby appears.',
      '',
      `Status: ${status(chat.racingEnabled)}`
    ].join('\n'),
    buttons: [
      [{ text: chat.racingEnabled ? 'Disable alerts' : 'Enable alerts', callback_data: 'toggle:racing:cambria' }],
      [{ text: 'Back', callback_data: 'screen:main' }]
    ]
  };
}

export function openseaMenu(chat) {
  return {
    text: [
      '🌊 OpenSea listing alerts',
      '',
      `Status: ${status(chat.openseaEnabled)}`,
      '',
      formatFilters(chat.filters)
    ].join('\n'),
    buttons: [
      [{ text: chat.openseaEnabled ? 'Disable OpenSea alerts' : 'Enable OpenSea alerts', callback_data: 'toggle:opensea:opensea' }],
      [
        { text: 'Races Run', callback_data: 'screen:filter:races' },
        { text: 'Rarity', callback_data: 'screen:filter:rarity' }
      ],
      [
        { text: 'Price', callback_data: 'screen:filter:price' },
        { text: 'Faction', callback_data: 'screen:filter:faction' }
      ],
      [{ text: 'Back', callback_data: 'screen:main' }]
    ]
  };
}

export function racesMenu(filters) {
  return {
    text: [
      'Races Run filter',
      '',
      `Current minimum: ${filters.minRaces}`,
      '',
      'A listing must have at least this many races.'
    ].join('\n'),
    buttons: [
      [
        { text: '-10', callback_data: 'filter:races:delta:-10' },
        { text: '-1', callback_data: 'filter:races:delta:-1' },
        { text: '+1', callback_data: 'filter:races:delta:1' },
        { text: '+10', callback_data: 'filter:races:delta:10' }
      ],
      [
        { text: '0', callback_data: 'filter:races:set:0' },
        { text: '10', callback_data: 'filter:races:set:10' },
        { text: '30', callback_data: 'filter:races:set:30' },
        { text: '50', callback_data: 'filter:races:set:50' }
      ],
      [{ text: 'Back', callback_data: 'screen:opensea' }]
    ]
  };
}

export function rarityMenu(filters) {
  const mode = filters.rarityMode === 'egg' ? 'egg' : 'pet';
  const petRows = rarityOrder.map((rarity) => [{
    text: rarity === filters.minRarity ? `${rarity} selected` : rarity,
    callback_data: `filter:rarity:pet:${rarity}`
  }]);
  const eggRows = eggTypeOptions.map((eggType) => [{
    text: eggType.toLowerCase() === String(filters.eggType || 'any').toLowerCase() ? `${eggType} selected` : eggType,
    callback_data: `filter:rarity:egg:${eggType}`
  }]);

  return {
    text: [
      'Rarity filter',
      '',
      `Mode: ${mode === 'egg' ? 'Egg Type' : 'Pet rarity'}`,
      mode === 'egg'
        ? `Egg Type: ${filters.eggType || 'any'}`
        : `Pet rarity minimum: ${filters.minRarity || rarityOrder[0]}`,
      '',
      mode === 'egg'
        ? 'When Egg Type is selected, Races Run and Faction filters are ignored.'
        : 'A listing must be this pet rarity or higher.'
    ].join('\n'),
    buttons: [
      [
        { text: mode === 'pet' ? 'Pet rarity selected' : 'Pet rarity', callback_data: 'filter:rarityMode:pet' },
        { text: mode === 'egg' ? 'Egg Type selected' : 'Egg Type', callback_data: 'filter:rarityMode:egg' }
      ],
      ...(mode === 'egg' ? eggRows : petRows),
      [{ text: 'Back', callback_data: 'screen:opensea' }]
    ]
  };
}

export function priceMenu(filters) {
  const priceMin = filters.priceMinUsd == null ? 'any' : `$${filters.priceMinUsd}`;
  const priceMax = filters.priceMaxUsd == null ? 'any' : `$${filters.priceMaxUsd}`;
  return {
    text: [
      'Price filter',
      '',
      `Current: ${priceMin} - ${priceMax}`,
      '',
      'Choose a preset or enter a custom min/max.'
    ].join('\n'),
    buttons: [
      [
        { text: 'Any price', callback_data: 'filter:price:preset:any' },
        { text: '$5 - $8', callback_data: 'filter:price:preset:range:5:8' }
      ],
      [
        { text: '$0 - $5', callback_data: 'filter:price:preset:range:0:5' },
        { text: '$8 - $15', callback_data: 'filter:price:preset:range:8:15' }
      ],
      [
        { text: 'Set min', callback_data: 'await:priceMin' },
        { text: 'Set max', callback_data: 'await:priceMax' }
      ],
      [{ text: 'Back', callback_data: 'screen:opensea' }]
    ]
  };
}

export function factionMenu(filters) {
  const options = [
    { label: 'Any', value: 'any' },
    { label: 'With faction', value: 'with_faction' },
    { label: 'None', value: 'none' }
  ];
  return {
    text: [
      'Faction filter',
      '',
      `Current: ${formatFaction(filters.faction)}`,
      '',
      'Any accepts pets with a faction and pets without faction.'
    ].join('\n'),
    buttons: [
      ...options.map((option) => [{
        text: normalizeFaction(filters.faction) === option.value ? `${option.label} selected` : option.label,
        callback_data: `filter:faction:${option.value}`
      }]),
      [{ text: 'Back', callback_data: 'screen:opensea' }]
    ]
  };
}

export function formatFilters(filters) {
  const priceMin = filters.priceMinUsd == null ? 'any' : `$${filters.priceMinUsd}`;
  const priceMax = filters.priceMaxUsd == null ? 'any' : `$${filters.priceMaxUsd}`;
  return [
    'OpenSea filters:',
    `Rarity mode: ${filters.rarityMode === 'egg' ? 'Egg Type' : 'Pet rarity'}`,
    filters.rarityMode === 'egg'
      ? `Egg Type: ${filters.eggType || 'any'}`
      : `Pet rarity: from ${filters.minRarity || rarityOrder[0]}`,
    filters.rarityMode === 'egg' ? 'Races Run: ignored' : `Races Run: from ${filters.minRaces}`,
    `Price: ${priceMin} - ${priceMax}`,
    filters.rarityMode === 'egg' ? 'Faction: ignored' : `Faction: ${formatFaction(filters.faction)}`
  ].join('\n');
}

function normalizeFaction(value) {
  const faction = String(value || 'any').trim().toLowerCase();
  if (faction === 'none') return 'none';
  if (faction === 'with_faction' || faction === 'with faction') return 'with_faction';
  if (faction === 'any') return 'any';
  return 'with_faction';
}

function formatFaction(value) {
  const faction = normalizeFaction(value);
  if (faction === 'with_faction') return 'with faction';
  return faction;
}

export function racingAlert(lobby) {
  return [
    '🏁 Cambria racing lobby found',
    '',
    lobby.title,
    lobby.raceId ? `Race: ${lobby.raceId}` : null,
    lobby.entry ? `Entry: ${lobby.entry}` : null,
    'https://www.giglingracing.com/racing'
  ].filter(Boolean).join('\n');
}

export function openseaAlert(item) {
  return [
    '🌊 Gigling listed on OpenSea',
    '',
    item.name || `Gigling #${item.identifier}`,
    formatAlertPrice(item),
    item.maker ? `Seller: ${formatSeller(item)}` : null,
    item.racesRun != null ? `Races Run: ${item.racesRun}` : null,
    item.rarity ? `Rarity: ${item.rarity}` : null,
    item.eggType ? `Egg Type: ${item.eggType}` : null,
    item.faction ? `Faction: ${item.faction}` : 'Faction: none',
    item.url
  ].filter(Boolean).join('\n');
}

function formatSeller(item) {
  return item.makerName ? `${item.makerName} (${item.maker})` : item.maker;
}

function formatAlertPrice(item) {
  if (item.priceUsd != null && item.priceEth != null) return `Price: $${item.priceUsd} (${item.priceEth} ETH)`;
  if (item.priceUsd != null) return `Price: $${item.priceUsd}`;
  if (item.priceEth != null) return `Price: ${item.priceEth} ETH`;
  return null;
}

function status(enabled) {
  return enabled ? 'ON' : 'OFF';
}
