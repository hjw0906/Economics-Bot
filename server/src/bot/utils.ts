import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ComponentType,
  EmbedBuilder,
  MessageFlags,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type Client,
  type InteractionResponse,
  type RepliableInteraction,
  type User,
} from 'discord.js';
import type { InteractionCollectorOptions, MessageComponentInteraction } from 'discord.js';
import { AppError } from '../utils/errors';
import { logger, errorMeta } from '../utils/logger';
import { CURRENCY } from '../config/constants';
import type { DiscordProfile } from '../services/ledger';

export const STOCK_TYPE_LABELS: Record<string, string> = {
  up: '상승형',
  down: '하락형',
  normal: '일반형',
};

export function profileFromDiscordUser(user: User): DiscordProfile {
  return {
    discordId: user.id,
    username: user.username,
    displayName: user.globalName ?? null,
    avatar: user.avatar ?? null,
  };
}

export function poke(amount: number): string {
  return `${Math.round(amount).toLocaleString('ko-KR')} ${CURRENCY}`;
}

export function signedPoke(amount: number): string {
  const sign = amount >= 0 ? '+' : '-';
  return `${sign}${Math.abs(Math.round(amount)).toLocaleString('ko-KR')} ${CURRENCY}`;
}

export function errorEmbed(message: string): EmbedBuilder {
  return new EmbedBuilder().setColor(0xef4444).setTitle('요청을 처리할 수 없습니다').setDescription(message);
}

export function infoEmbed(title: string, description?: string): EmbedBuilder {
  const embed = new EmbedBuilder().setColor(0x6366f1).setTitle(title);
  if (description) embed.setDescription(description);
  return embed;
}

export function truncate(value: string, max: number): string {
  if (value.length <= max) return value;
  return `${value.slice(0, Math.max(0, max - 1))}…`;
}

export async function replyWithError(interaction: RepliableInteraction, err: unknown): Promise<void> {
  let message = '요청을 처리하는 중 오류가 발생했습니다. 잠시 후 다시 시도하세요.';
  if (err instanceof AppError) {
    message = err.message;
  } else {
    logger.error('Discord interaction failed', { command: 'commandName' in interaction ? interaction.commandName : undefined, ...errorMeta(err) });
  }
  const payload = { embeds: [errorEmbed(message)], components: [] as [] };
  try {
    if (interaction.deferred || interaction.replied) {
      await interaction.editReply(payload);
    } else {
      await interaction.reply({ ...payload, flags: MessageFlags.Ephemeral });
    }
  } catch (replyErr) {
    logger.warn('Failed to send error reply', errorMeta(replyErr));
  }
}

export async function replyWithErrorOnResponse(
  response: { edit: (options: any) => Promise<any> },
  err: unknown,
  context: string,
): Promise<void> {
  let message = '요청을 처리하는 중 오류가 발생했습니다. 잠시 후 다시 시도하세요.';
  if (err instanceof AppError) {
    message = err.message;
  } else {
    logger.error('Discord flow failed', { context, ...errorMeta(err) });
  }
  try {
    await response.edit({ embeds: [errorEmbed(message)], components: [] });
  } catch (replyErr) {
    logger.warn('Failed to edit error reply', errorMeta(replyErr));
  }
}

interface PaginatedResponse {
  edit: (options: any) => Promise<unknown>;
  awaitMessageComponent: (options?: any) => Promise<any>;
}

/** Shows paginated embeds with prev/next buttons, editable by the command user only. */
export async function paginate(
  response: PaginatedResponse,
  userId: string,
  pages: EmbedBuilder[],
  timeMs = 120000,
): Promise<void> {
  if (pages.length === 0) {
    await response.edit({ embeds: [infoEmbed('표시할 내용이 없습니다')], components: [] });
    return;
  }
  let page = 0;
  const build = () => {
    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId('pg:prev').setLabel('이전').setStyle(ButtonStyle.Secondary).setDisabled(page === 0),
      new ButtonBuilder().setCustomId('pg:indicator').setLabel(`${page + 1} / ${pages.length}`).setStyle(ButtonStyle.Secondary).setDisabled(true),
      new ButtonBuilder().setCustomId('pg:next').setLabel('다음').setStyle(ButtonStyle.Primary).setDisabled(page === pages.length - 1),
    );
    return { embeds: [pages[page]], components: pages.length > 1 ? [row] : [] };
  };
  await response.edit(build());
  if (pages.length <= 1) return;

  const deadline = Date.now() + timeMs;
  while (Date.now() < deadline) {
    try {
      const btn = await response.awaitMessageComponent({
        componentType: ComponentType.Button,
        time: Math.max(1000, deadline - Date.now()),
        filter: (i: ButtonInteraction) => i.user.id === userId,
      });
      if (btn.customId === 'pg:prev' && page > 0) page -= 1;
      else if (btn.customId === 'pg:next' && page < pages.length - 1) page += 1;
      await btn.update(build());
    } catch {
      break;
    }
  }
  try {
    const last = pages[page];
    await response.edit({ embeds: [last], components: [] });
  } catch {
    // Interaction token may have expired; ignore.
  }
}

export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

export type { ChatInputCommandInteraction, InteractionResponse, Client, MessageComponentInteraction, InteractionCollectorOptions };
export type { ButtonInteraction };
