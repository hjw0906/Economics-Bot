/** Fixed currency name. It is intentionally not configurable. */
export const CURRENCY = 'Poke';

export const COLLECTIONS = {
  users: 'users',
  transactions: 'transactions',
  stocks: 'stocks',
  stockHoldings: 'stockholdings',
  stockPriceHistory: 'stockpricehistories',
  shopItems: 'shopitems',
  inventories: 'inventories',
  purchaseHistory: 'purchasehistories',
  games: 'games',
  gameHistory: 'gamehistories',
  gamblingSettings: 'gamblingsettings',
  chatRewardSettings: 'chatrewardsettings',
  systemSettings: 'systemsettings',
  adminLogs: 'adminlogs',
  adminAccount: 'adminaccounts',
  adminSessions: 'adminsessions',
  backups: 'backups',
} as const;

export const SESSION_COOKIE_NAME = 'poke_admin_session';

export const STOCK_PRICE_TYPES = ['up', 'down', 'normal'] as const;
export type StockPriceType = (typeof STOCK_PRICE_TYPES)[number];

export const TRANSACTION_TYPES = [
  'chat_reward',
  'chat_bonus',
  'admin_grant',
  'admin_deduct',
  'stock_buy',
  'stock_sell',
  'shop_purchase',
  'game_reward',
  'gamble',
  'transfer_out',
  'transfer_in',
] as const;
export type TransactionType = (typeof TRANSACTION_TYPES)[number];

export const GAME_TYPES = ['number_guess', 'lucky_box', 'lucky_number', 'random_bonus'] as const;
export type GameType = (typeof GAME_TYPES)[number];

export const GAMBLING_MODES = [
  { key: 'coin', name: '코인 플립' },
  { key: 'dice', name: '주사위 홀짝' },
  { key: 'roulette', name: '룰렛 색상' },
] as const;

export const DEFAULT_GAMBLING_MODES: Array<{
  key: string;
  name: string;
  enabled: boolean;
  winProbability: number | null;
  winMultiplier: number | null;
  lossRatio: number | null;
}> = GAMBLING_MODES.map((m) => ({
  key: m.key,
  name: m.name,
  enabled: true,
  winProbability: null,
  winMultiplier: null,
  lossRatio: null,
}));

export const GAMBLE_ACTION = 'gamble' as const;
export const GAME_PLAY_ACTION = 'game_play' as const;
