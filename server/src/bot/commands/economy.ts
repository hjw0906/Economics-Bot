import { EmbedBuilder, SlashCommandBuilder, type ChatInputCommandInteraction } from 'discord.js';
import { profileFromDiscordUser, poke, STOCK_TYPE_LABELS, infoEmbed } from '../utils';
import { ensureUser } from '../../services/ledger';
import { getPortfolio, getRanking, getPublicProfile, getUserTransactions } from '../../services/users';
import { AppError } from '../../utils/errors';

export const balanceCommand = {
  data: new SlashCommandBuilder()
    .setName('잔액')
    .setDescription('현재 Poke 잔액을 확인합니다.')
    .addUserOption((o) => o.setName('사용자').setDescription('다른 이용자의 잔액을 확인합니다.').setRequired(false)),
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
    const embed = infoEmbed(`${target.username}님의 잔액`)
      .setThumbnail(target.displayAvatarURL({ size: 128 }))
      .addFields(
        { name: 'Poke 잔액', value: poke(portfolio.balance), inline: true },
        { name: '주식 평가액', value: poke(portfolio.stockValue), inline: true },
        { name: '전체 자산', value: poke(portfolio.totalAssets), inline: true },
      )
      .setFooter({ text: '전체 자산 = Poke 잔액 + 주식 평가액' });
    await interaction.editReply({ embeds: [embed] });
  },
};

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

export const rankingCommand = {
  data: new SlashCommandBuilder().setName('랭킹').setDescription('서버 전체 자산 순위 상위 10명을 확인합니다.'),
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
    const embed = infoEmbed('서버 자산 순위 TOP 10', lines.join('\n')).setFooter({ text: '전체 자산 = Poke 잔액 + 주식 평가액' });
    await interaction.editReply({ embeds: [embed] });
  },
};

export const profileCommand = {
  data: new SlashCommandBuilder()
    .setName('프로필')
    .setDescription('이용자의 공개 프로필을 확인합니다.')
    .addUserOption((o) => o.setName('사용자').setDescription('확인할 이용자 (생략하면 내 프로필)').setRequired(false)),
  async execute(interaction: ChatInputCommandInteraction) {
    await interaction.deferReply();
    const target = interaction.options.getUser('사용자') ?? interaction.user;
    if (target.id === interaction.user.id) {
      await ensureUser(profileFromDiscordUser(interaction.user));
    }
    const profile = await getPublicProfile(target.id);
    const embed = infoEmbed(`${profile.displayName || profile.username}의 프로필`)
      .setThumbnail(profile.avatarUrl)
      .setDescription(`<@${profile.discordId}>`)
      .addFields(
        { name: 'Poke 잔액', value: poke(profile.balance), inline: true },
        { name: '주식 평가액', value: poke(profile.stockValue), inline: true },
        { name: '전체 자산', value: poke(profile.totalAssets), inline: true },
        { name: '잔액 순위', value: `${profile.balanceRank}위`, inline: true },
        { name: '보유 종목 수', value: `${profile.stockCount}개`, inline: true },
        { name: '최근 활동', value: `<t:${Math.floor(new Date(profile.lastActivityAt).getTime() / 1000)}:R>`, inline: true },
      );
    if (profile.holdings.length > 0) {
      const lines = profile.holdings.slice(0, 5).map((h) => `**${h.symbol}** ${h.name} · ${h.quantity}주 · ${poke(h.marketValue)}`);
      embed.addFields({ name: '주요 보유 주식', value: lines.join('\n') });
    }
    await interaction.editReply({ embeds: [embed] });
  },
};

export const transactionsCommand = {
  data: new SlashCommandBuilder().setName('거래내역').setDescription('내 최근 거래 내역 10건을 확인합니다.'),
  async execute(interaction: ChatInputCommandInteraction) {
    await interaction.deferReply({ flags: 64 });
    await ensureUser(profileFromDiscordUser(interaction.user));
    const tx = await getUserTransactions(interaction.user.id, 1, 10);
    if (tx.items.length === 0) {
      await interaction.editReply({ embeds: [infoEmbed('거래 내역', '아직 거래 내역이 없습니다.')] });
      return;
    }
    const labels: Record<string, string> = {
      chat_reward: '채팅 보상',
      chat_bonus: '채팅 추가 보상',
      admin_grant: '관리자 지급',
      admin_deduct: '관리자 차감',
      stock_buy: '주식 구매',
      stock_sell: '주식 판매',
      shop_purchase: '상점 구매',
      game_reward: '게임 보상',
      gamble: '도박',
    };
    const description = tx.items
      .map((t) => {
        const time = `<t:${Math.floor(new Date(t.createdAt).getTime() / 1000)}:f>`;
        const sign = t.amount >= 0 ? '+' : '-';
        return `${time} · **${labels[t.type] ?? t.type}** · ${sign}${Math.abs(t.amount).toLocaleString('ko-KR')} Poke${t.reason ? ` · ${t.reason}` : ''}`;
      })
      .join('\n');
    const embed = new EmbedBuilder().setColor(0x6366f1).setTitle('내 최근 거래 내역').setDescription(description).setFooter({ text: `총 ${tx.total}건` });
    await interaction.editReply({ embeds: [embed] });
  },
};

export { STOCK_TYPE_LABELS };
