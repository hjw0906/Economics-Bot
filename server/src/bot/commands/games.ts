import {
  ActionRowBuilder,
  ButtonStyle,
  ComponentType,
  EmbedBuilder,
  MessageFlags,
  ModalBuilder,
  SlashCommandBuilder,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
  type ChatInputCommandInteraction,
} from 'discord.js';
import { profileFromDiscordUser, poke, paginate, chunk, infoEmbed, errorEmbed, truncate } from '../utils';
import { ensureUser } from '../../services/ledger';
import { listGames, playGame, getUserGameHistory, getGameStats, type PlayInput } from '../../services/games';
import { AppError } from '../../utils/errors';
import { formatNumber, todayStartKst } from '../../utils/number';
import { GameHistory } from '../../models/GameHistory';

interface PlayResult {
  gameKey: string;
  gameName: string;
  type: string;
  won: boolean;
  reward: number;
  outcome: Record<string, unknown>;
  playsToday: number;
  dailyLimit: number;
  balance: number;
}

function describeOutcome(result: PlayResult): string | null {
  if (result.type === 'number_guess' || result.type === 'lucky_number') {
    const winning = result.outcome.winningNumber;
    return `서버가 뽑은 숫자: **${winning}**`;
  }
  if (result.type === 'lucky_box') {
    return `당첨 상자: **${result.outcome.winningBox}번**`;
  }
  return null;
}

function resultPayload(result: PlayResult) {
  const embed = new EmbedBuilder()
    .setColor(result.won ? 0x22c55e : 0xef4444)
    .setTitle(`${result.gameName} 결과`)
    .setDescription(result.won ? '🎉 성공! 보상을 받았습니다.' : '😢 아쉽지만 이번에는 성공하지 못했습니다.');
  const detail = describeOutcome(result);
  if (detail) embed.addFields({ name: '결과', value: detail });
  embed.addFields(
    { name: '획득 보상', value: result.won ? poke(result.reward) : '0 Poke', inline: true },
    { name: '현재 잔액', value: poke(result.balance), inline: true },
    {
      name: '오늘 참여',
      value: result.dailyLimit > 0 ? `${result.playsToday} / ${result.dailyLimit}회` : `${result.playsToday}회`,
      inline: true,
    },
  );
  return { embeds: [embed], components: [] as [] };
}

export const gameCommand = {
  data: new SlashCommandBuilder().setName('게임').setDescription('미니 게임 목록을 확인하고 참여합니다.'),
  async execute(interaction: ChatInputCommandInteraction) {
    const response = await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const games = await listGames();
    if (games.length === 0) {
      await response.edit({ embeds: [infoEmbed('미니 게임', '현재 참여 가능한 게임이 없습니다.')] });
      return;
    }
    const profile = profileFromDiscordUser(interaction.user);
    await ensureUser(profile);

    const menu = new StringSelectMenuBuilder()
      .setCustomId('game:select')
      .setPlaceholder('참여할 게임을 선택하세요')
      .addOptions(
        games.slice(0, 25).map((g) => ({
          label: g.name,
          value: g.key,
          description: truncate(g.description || `보상 ${formatNumber(g.rewardAmount)} Poke`, 90),
        })),
      );
    await response.edit({
      embeds: [infoEmbed('미니 게임', '아래 목록에서 참여할 게임을 선택하세요.')],
      components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu)],
    });

    let selected;
    try {
      selected = await response.awaitMessageComponent({
        componentType: ComponentType.StringSelect,
        time: 60000,
        filter: (i) => i.user.id === interaction.user.id,
      });
    } catch {
      await response.edit({ embeds: [infoEmbed('미니 게임', '시간이 초과되었습니다. 다시 `/게임`을 입력하세요.')], components: [] });
      return;
    }

    const game = games.find((g) => g.key === selected.values[0]);
    if (!game) {
      await selected.deferUpdate();
      await response.edit({ embeds: [errorEmbed('게임을 찾을 수 없습니다.')], components: [] });
      return;
    }

    if (game.type === 'random_bonus') {
      await selected.deferUpdate();
      try {
        const result = await playGame({ profile, gameKey: game.key, input: {}, requestKey: `discord:${selected.id}` });
        await response.edit(resultPayload(result));
      } catch (err) {
        const msg = err instanceof AppError ? err.message : '게임 처리 중 오류가 발생했습니다.';
        if (!(err instanceof AppError)) throw err;
        await response.edit({ embeds: [errorEmbed(msg)], components: [] });
      }
      return;
    }

    const cfg = (game.config ?? {}) as Record<string, unknown>;
    const isBox = game.type === 'lucky_box';
    const fieldLabel = isBox
      ? `상자 번호 (1 ~ ${Number(cfg.boxCount ?? 3)})`
      : `숫자 (${Number(cfg.numberMin ?? 1)} ~ ${Number(cfg.numberMax ?? 10)})`;
    const modal = new ModalBuilder().setCustomId(`game:modal:${game.key}`).setTitle(truncate(game.name, 45));
    modal.addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder()
          .setCustomId('game:input')
          .setLabel(fieldLabel)
          .setStyle(TextInputStyle.Short)
          .setRequired(true)
          .setMaxLength(10),
      ),
    );
    await selected.showModal(modal);

    let submitted;
    try {
      submitted = await selected.awaitModalSubmit({
        time: 120000,
        filter: (i) => i.user.id === interaction.user.id && i.customId === `game:modal:${game.key}`,
      });
    } catch {
      await response.edit({ embeds: [infoEmbed('미니 게임', '시간이 초과되었습니다. 다시 `/게임`을 입력하세요.')], components: [] });
      return;
    }

    await submitted.deferReply({ flags: MessageFlags.Ephemeral });
    try {
      const raw = submitted.fields.getTextInputValue('game:input').trim();
      if (!/^\d+$/.test(raw)) throw new AppError(400, 'INVALID_INPUT', '숫자만 입력하세요.');
      const number = Number(raw);
      const input: PlayInput = isBox ? { box: number } : { number };
      const result = await playGame({
        profile,
        gameKey: game.key,
        input,
        requestKey: `discord:${submitted.id}`,
      });
      await submitted.editReply(resultPayload(result));
      await response.edit({
        embeds: [infoEmbed(game.name, '게임이 진행되었습니다. 결과는 새 메시지에서 확인하세요.')],
        components: [],
      });
    } catch (err) {
      const msg = err instanceof AppError ? err.message : '게임 처리 중 오류가 발생했습니다.';
      if (!(err instanceof AppError)) {
        await submitted.editReply({ embeds: [errorEmbed('게임 처리 중 오류가 발생했습니다.')] });
        await response.edit({ components: [] });
        return;
      }
      await submitted.editReply({ embeds: [errorEmbed(msg)] });
      await response.edit({ components: [] });
    }
  },
};

export const gameHistoryCommand = {
  data: new SlashCommandBuilder().setName('게임기록').setDescription('내 게임 참여 기록을 확인합니다.'),
  async execute(interaction: ChatInputCommandInteraction) {
    const response = await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    await ensureUser(profileFromDiscordUser(interaction.user));
    const perPage = 5;
    const first = await getUserGameHistory(interaction.user.id, 1, perPage);
    if (first.total === 0) {
      await response.edit({ embeds: [infoEmbed('게임 기록', '아직 게임 참여 기록이 없습니다. `/게임`으로 참여해 보세요.')] });
      return;
    }
    const pages: EmbedBuilder[] = [];
    for (let p = 1; p <= first.totalPages; p += 1) {
      const data = p === 1 ? first : await getUserGameHistory(interaction.user.id, p, perPage);
      const lines = data.items.map((it) => {
        const time = `<t:${Math.floor(new Date(it.createdAt).getTime() / 1000)}:f>`;
        return `${time} · **${it.gameName}** · ${it.won ? '성공' : '실패'} · 보상 ${formatNumber(it.reward)} Poke`;
      });
      pages.push(
        new EmbedBuilder()
          .setColor(0x6366f1)
          .setTitle('내 게임 기록')
          .setDescription(lines.join('\n'))
          .setFooter({ text: `${p} / ${first.totalPages} 페이지 · 총 ${first.total}건` }),
      );
    }
    await paginate(response, interaction.user.id, pages);
  },
};

export const gameStatsCommand = {
  data: new SlashCommandBuilder().setName('게임통계').setDescription('서버의 게임별 참여 통계를 확인합니다.'),
  async execute(interaction: ChatInputCommandInteraction) {
    const response = await interaction.deferReply();
    const { games, totals } = await getGameStats();
    if (games.length === 0) {
      await response.edit({ embeds: [infoEmbed('게임 통계', '등록된 게임이 없습니다.')] });
      return;
    }
    const lines = games.map((g) => {
      const winRate = g.stats.totalPlays > 0 ? ((g.stats.wins / g.stats.totalPlays) * 100).toFixed(1) : '0.0';
      return (
        `**${g.name}**${g.enabled ? '' : ' (비활성)'}\n` +
        `참여 ${formatNumber(g.stats.totalPlays)}회 · 성공 ${formatNumber(g.stats.wins)}회 (${winRate}%) · 참여자 ${g.stats.uniquePlayers}명 · 총 보상 ${formatNumber(g.stats.totalRewards)} Poke\n` +
        `오늘 참여 ${formatNumber(g.stats.todayPlays)}회 · 오늘 보상 ${formatNumber(g.stats.todayRewards)} Poke`
      );
    });
    const embed = new EmbedBuilder()
      .setColor(0x6366f1)
      .setTitle('게임 통계')
      .setDescription(lines.join('\n\n'))
      .addFields({
        name: '전체 합계',
        value: `총 참여 ${formatNumber(totals.totalPlays)}회 · 총 성공 ${formatNumber(totals.wins)}회 · 총 보상 ${formatNumber(totals.totalRewards)} Poke\n오늘 참여 ${formatNumber(totals.todayPlays)}회 · 오늘 보상 ${formatNumber(totals.todayRewards)} Poke`,
      })
      .setFooter({ text: '오늘 기준: 한국 시간 자정 기준' });
    await response.edit({ embeds: [embed] });
  },
};

export async function countTodayPlaysForAdmin(): Promise<number> {
  return GameHistory.countDocuments({ createdAt: { $gte: todayStartKst() } });
}

export { ButtonStyle, chunk };
