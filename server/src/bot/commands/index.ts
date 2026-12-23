import type { ChatInputCommandInteraction } from 'discord.js';
import { assetsCommand, rankingCommand, transferCommand } from './economy';
import { stockListCommand, stockBuyCommand, stockSellCommand, myStocksCommand } from './stocks';
import { shopCommand, buyCommand, inventoryCommand } from './shop';
import { gambleCommand } from './gambling';

export interface BotCommand {
  data: { name: string; toJSON(): unknown };
  execute: (interaction: ChatInputCommandInteraction) => Promise<void>;
}

export const commands: BotCommand[] = [
  assetsCommand,
  rankingCommand,
  transferCommand,
  shopCommand,
  stockListCommand,
  stockBuyCommand,
  stockSellCommand,
  myStocksCommand,
  inventoryCommand,
  buyCommand,
  gambleCommand,
];

export const commandMap = new Map<string, BotCommand>(commands.map((c) => [c.data.name, c]));

export function commandData(): unknown[] {
  return commands.map((c) => c.data.toJSON());
}
