import { SlashCommandBuilder, type ChatInputCommandInteraction } from 'discord.js';
import { profileFromDiscordUser, poke, infoEmbed } from '../utils';
import { ensureUser, transferPoke } from '../../services/ledger';
import { getPortfolio, getRanking } from '../../services/users';
import { AppError } from '../../utils/errors';

export const assetsCommand = {
  data: new SlashCommandBuilder()
    .setName('자산')
    .setDescription('Poke 잔액, 주식, 인벤토리를 포함한 전체 자산을 확인합니다.')
    .addUserOption((o) => o.setName('사용자').setDescription('다른 이용자의 자산을 확인합니다.').setRequired(false)),
  async execute(interaction: ChatInputCommandInteraction) {
    await interaction.deferReply({ flags: 64 });
    const target = interaction.options.getUser('사용자') ?? interaction.user;
    if (target.id === interaction.user.id) {
      await ensureUser(profileFromDiscordUser(interaction.user));
    }
    const portfolio = await getPortfolio(target.id);
    if (!portfolio.hasUser && target.id !== interaction.user.id) {
      throw new AppError(404, 'USER_NOT_FOUND', '아직 Poke를 사용한 기록이 없는 이용자입니다.');
    }
    const embed = infoEmbed(`${target.username}님의 전체 자산`)
      .setThumbnail(target.displayAvatarURL({ size: 128 }))
      .addFields(
        { name: 'Poke 잔액', value: poke(portfolio.balance), inline: true },
        { name: '주식 평가액', value: poke(portfolio.stockValue), inline: true },
        { name: '전체 자산', value: poke(portfolio.totalAssets), inline: true },
        { name: '주식 평가 손익', value: `${portfolio.stockProfit >= 0 ? '+' : ''}${poke(portfolio.stockProfit)} (원금 ${poke(portfolio.stockCost)})`, inline: true },
        { name: '보유 상품 수량', value: `${portfolio.inventoryCount}개`, inline: true },
      );
    if (portfolio.holdings.length > 0) {
      const lines = portfolio.holdings
        .slice(0, 10)
        .map(
          (h) =>
            `**${h.symbol}** ${h.name} · ${h.quantity}주 · 평가 ${poke(h.marketValue)} (수익률 ${h.profitRate >= 0 ? '+' : ''}${h.profitRate}%)`,
        );
      embed.addFields({ name: '주식 보유 현황', value: lines.join('\n') });
    } else {
      embed.addFields({ name: '주식 보유 현황', value: '보유 중인 주식이 없습니다.' });
    }
    await interaction.editReply({ embeds: [embed] });
  },
};

export const transferCommand = {
  data: new SlashCommandBuilder()
    .setName('송금')
    .setDescription('다른 이용자에게 Poke를 송금합니다.')
    .addUserOption((o) => o.setName('받는사람').setDescription('Poke를 받을 이용자').setRequired(true))
    .addIntegerOption((o) =>
      o.setName('금액').setDescription('송금할 Poke 금액').setRequired(true).setMinValue(1).setMaxValue(1_000_000_000_000),
    ),
  async execute(interaction: ChatInputCommandInteraction) {
    const target = interaction.options.getUser('받는사람', true);
    if (target.bot) throw new AppError(400, 'BAD_REQUEST', '봇에게는 송금할 수 없습니다.');
    if (target.id === interaction.user.id) throw new AppError(400, 'BAD_REQUEST', '자신에게는 송금할 수 없습니다.');
    const amount = interaction.options.getInteger('금액', true);
    await interaction.deferReply();
    const result = await transferPoke({
      from: profileFromDiscordUser(interaction.user),
      to: profileFromDiscordUser(target),
      amount,
      requestKey: `discord:${interaction.id}`,
    });
    const embed = infoEmbed('송금 완료')
      .setDescription(`**<@${result.from.discordId}>**님이 **<@${result.to.discordId}>**님에게 ${poke(result.amount)}를 송금했습니다.`)
      .addFields(
        { name: '받는 사람', value: `<@${result.to.discordId}>`, inline: true },
        { name: '보낸 금액', value: poke(result.amount), inline: true },
        { name: '남은 잔액', value: poke(result.balance), inline: true },
      );
    await interaction.editReply({ embeds: [embed] });
  },
};

export const rankingCommand = {
  data: new SlashCommandBuilder().setName('랭킹').setDescription('전체 자산 순위 상위 10명을 확인합니다.'),
  async execute(interaction: ChatInputCommandInteraction) {
    await interaction.deferReply();
    const rows = await getRanking(10);
    if (rows.length === 0) {
      await interaction.editReply({ embeds: [infoEmbed('랭킹', '아직 순위에 표시할 이용자가 없습니다.')] });
      return;
    }
    const medals = ['🥇', '🥈', '🥉'];
    const lines = rows.map((r) => {
      const prefix = medals[r.rank - 1] ?? `**${r.rank}.**`;
      return `${prefix} **${r.username}** · 전체 자산 ${poke(r.totalAssets)} (잔액 ${poke(r.balance)}, 주식 ${poke(r.stockValue)})`;
    });
    const embed = infoEmbed('자산 순위 TOP 10', lines.join('\n')).setFooter({ text: '전체 자산 = Poke 잔액 + 주식 평가액' });
    await interaction.editReply({ embeds: [embed] });
  },
};
