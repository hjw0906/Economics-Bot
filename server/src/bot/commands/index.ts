import type { ChatInputCommandInteraction } from 'discord.js';
import {
  balanceCommand,
  assetsCommand,
  rankingCommand,
  profileCommand,
  transactionsCommand,
} from './economy';
import {
  stockListCommand,
  stockInfoCommand,
  stockBuyCommand,
  stockSellCommand,
  myStocksCommand,
  stockRankingCommand,
} from './stocks';
import { shopCommand, buyCommand, inventoryCommand, purchasesCommand } from './shop';
import { gameCommand, gameHistoryCommand, gameStatsCommand } from './games';
import { gambleCommand } from './gambling';

export interface BotCommand {
  data: { name: string; toJSON(): unknown };
  execute: (interaction: ChatInputCommandInteraction) => Promise<void>;
}

export const commands: BotCommand[] = [
  balanceCommand,
  assetsCommand,
  rankingCommand,
  profileCommand,
  transactionsCommand,
  stockListCommand,
  stockInfoCommand,
  stockBuyCommand,
  stockSellCommand,
  myStocksCommand,
  stockRankingCommand,
  shopCommand,
  buyCommand,
  inventoryCommand,
  purchasesCommand,
  gameCommand,
  gameHistoryCommand,
  gameStatsCommand,
  gambleCommand,
];

export const commandMap = new Map<string, BotCommand>(commands.map((c) => [c.data.name, c]));

export function commandData(): unknown[] {
  return commands.map((c) => c.data.toJSON());
}
