import { EmbedBuilder, SlashCommandBuilder, type ChatInputCommandInteraction } from 'discord.js';
import {
  profileFromDiscordUser,
  poke,
  STOCK_TYPE_LABELS,
  paginate,
  chunk,
  infoEmbed,
  truncate,
} from '../utils';
import { ensureUser } from '../../services/ledger';
import { listStocks, findStock, buyStock, sellStock, getUserHoldings } from '../../services/stocks';
import { Stock } from '../../models/Stock';
import { notFound } from '../../utils/errors';
import { formatNumber } from '../../utils/number';

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export async function resolveStock(query: string) {
  const q = query.trim();
  let stock = await findStock(q);
  if (!stock) {
    stock = await Stock.findOne({
      $or: [{ symbol: q.toUpperCase() }, { name: new RegExp(`^${escapeRegex(q)}$`, 'i') }, { name: new RegExp(escapeRegex(q), 'i') }],
    }).sort({ enabled: -1, symbol: 1 });
  }
  if (!stock) throw notFound(`종목 "${truncate(query, 30)}"을(를) 찾을 수 없습니다. /주식목록으로 종목을 확인하세요.`);
  return stock;
}

function changeText(rate: number): string {
  if (rate > 0) return `▲ +${rate.toFixed(2)}%`;
  if (rate < 0) return `▼ ${rate.toFixed(2)}%`;
  return '0.00%';
}

export const stockListCommand = {
  data: new SlashCommandBuilder().setName('주식목록').setDescription('거래 가능한 전체 주식 종목을 확인합니다.'),
  async execute(interaction: ChatInputCommandInteraction) {
    const response = await interaction.deferReply();
    const stocks = await listStocks();
    if (stocks.length === 0) {
      await response.edit({ embeds: [infoEmbed('주식 목록', '현재 등록된 종목이 없습니다.')] });
      return;
    }
    const pages = chunk(stocks, 5).map((group, idx, all) => {
      const embed = new EmbedBuilder()
        .setColor(0x6366f1)
        .setTitle('주식 목록')
        .setFooter({ text: `${idx + 1} / ${all.length} 페이지 · /주식구매 로 거래할 수 있어요` });
      for (const s of group) {
        embed.addFields({
          name: `${s.symbol} · ${s.name} (${STOCK_TYPE_LABELS[s.priceType] ?? s.priceType})`,
          value: `현재가 **${formatNumber(s.currentPrice)} Poke** · 변동 ${changeText(s.changeRate)}\n${truncate(s.description || '설명이 없습니다.', 100)}`,
        });
      }
      return embed;
    });
    await paginate(response, interaction.user.id, pages);
  },
};

export const stockBuyCommand = {
  data: new SlashCommandBuilder()
    .setName('주식구매')
    .setDescription('Poke로 주식을 구매합니다.')
    .addStringOption((o) => o.setName('종목').setDescription('종목 코드 또는 종목명').setRequired(true).setAutocomplete(true))
    .addIntegerOption((o) => o.setName('수량').setDescription('구매할 주식 수').setRequired(true).setMinValue(1).setMaxValue(1000000)),
  async execute(interaction: ChatInputCommandInteraction) {
    await interaction.deferReply();
    const stock = await resolveStock(interaction.options.getString('종목', true));
    const quantity = interaction.options.getInteger('수량', true);
    const result = await buyStock({
      profile: profileFromDiscordUser(interaction.user),
      stockId: stock._id.toString(),
      quantity,
      requestKey: `discord:${interaction.id}`,
    });
    const embed = infoEmbed('주식 구매 완료')
      .setDescription(`**${result.name}** ${result.quantity}주를 구매했습니다.`)
      .addFields(
        { name: '체결 단가', value: poke(result.price), inline: true },
        { name: '총 구매 금액', value: poke(result.totalCost), inline: true },
        { name: '남은 잔액', value: poke(result.balance), inline: true },
      );
    await interaction.editReply({ embeds: [embed] });
  },
};

export const stockSellCommand = {
  data: new SlashCommandBuilder()
    .setName('주식판매')
    .setDescription('보유한 주식을 판매합니다.')
    .addStringOption((o) => o.setName('종목').setDescription('종목 코드 또는 종목명').setRequired(true).setAutocomplete(true))
    .addIntegerOption((o) => o.setName('수량').setDescription('판매할 주식 수').setRequired(true).setMinValue(1).setMaxValue(1000000)),
  async execute(interaction: ChatInputCommandInteraction) {
    await interaction.deferReply();
    const stock = await resolveStock(interaction.options.getString('종목', true));
    const quantity = interaction.options.getInteger('수량', true);
    const result = await sellStock({
      profile: profileFromDiscordUser(interaction.user),
      stockId: stock._id.toString(),
      quantity,
      requestKey: `discord:${interaction.id}`,
    });
    const embed = infoEmbed('주식 판매 완료')
      .setDescription(`**${result.name}** ${result.quantity}주를 판매했습니다.`)
      .addFields(
        { name: '체결 단가', value: poke(result.price), inline: true },
        { name: '판매 수익', value: poke(result.proceeds), inline: true },
        { name: '실현 손익', value: `${result.realizedProfit >= 0 ? '+' : ''}${poke(result.realizedProfit)}`, inline: true },
        { name: '남은 잔액', value: poke(result.balance), inline: true },
      );
    await interaction.editReply({ embeds: [embed] });
  },
};

export const myStocksCommand = {
  data: new SlashCommandBuilder().setName('내주식').setDescription('내가 보유한 주식을 확인합니다.'),
  async execute(interaction: ChatInputCommandInteraction) {
    await interaction.deferReply();
    await ensureUser(profileFromDiscordUser(interaction.user));
    const holdings = await getUserHoldings(interaction.user.id);
    if (holdings.length === 0) {
      await interaction.editReply({ embeds: [infoEmbed('내 주식', '보유 중인 주식이 없습니다. /주식목록에서 종목을 확인해 보세요.')] });
      return;
    }
    const totalValue = holdings.reduce((s, h) => s + h.marketValue, 0);
    const totalCost = holdings.reduce((s, h) => s + h.totalCost, 0);
    const lines = holdings.map(
      (h) =>
        `**${h.symbol}** ${h.name}\n${h.quantity}주 · 평균 ${formatNumber(h.averagePrice)} Poke · 현재 ${formatNumber(h.currentPrice)} Poke · 평가 ${poke(h.marketValue)} (${h.profitRate >= 0 ? '+' : ''}${h.profitRate}%)`,
    );
    const embed = infoEmbed('내 주식', lines.join('\n\n')).addFields(
      { name: '총 평가액', value: poke(totalValue), inline: true },
      { name: '총 매입 원금', value: poke(totalCost), inline: true },
      { name: '평가 손익', value: `${totalValue - totalCost >= 0 ? '+' : ''}${poke(totalValue - totalCost)}`, inline: true },
    );
    await interaction.editReply({ embeds: [embed] });
  },
};
