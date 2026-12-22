import { EmbedBuilder, SlashCommandBuilder, type ChatInputCommandInteraction } from 'discord.js';
import { profileFromDiscordUser, poke, paginate, chunk, infoEmbed, truncate } from '../utils';
import { ensureUser } from '../../services/ledger';
import { listShopItems, purchaseItem, getUserInventory, getUserPurchases, itemSnapshot } from '../../services/shop';
import { ShopItem } from '../../models/ShopItem';
import { Types } from 'mongoose';
import { notFound } from '../../utils/errors';
import { formatNumber } from '../../utils/number';

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export async function resolveShopItem(query: string) {
  const q = query.trim();
  let item = Types.ObjectId.isValid(q) ? await ShopItem.findById(q) : null;
  if (!item) {
    item = await ShopItem.findOne({
      $or: [{ name: new RegExp(`^${escapeRegex(q)}$`, 'i') }, { name: new RegExp(escapeRegex(q), 'i') }],
    }).sort({ enabled: -1, createdAt: -1 });
  }
  if (!item) throw notFound(`상품 "${truncate(query, 30)}"을(를) 찾을 수 없습니다. /상점에서 상품 목록을 확인하세요.`);
  return item;
}

export const shopCommand = {
  data: new SlashCommandBuilder().setName('상점').setDescription('Poke로 구매할 수 있는 상품 목록을 확인합니다.'),
  async execute(interaction: ChatInputCommandInteraction) {
    const response = await interaction.deferReply();
    const items = await listShopItems();
    if (items.length === 0) {
      await response.edit({ embeds: [infoEmbed('상점', '현재 판매 중인 상품이 없습니다.')] });
      return;
    }
    const pages = chunk(items, 5).map((group, idx, all) => {
      const embed = new EmbedBuilder()
        .setColor(0x22c55e)
        .setTitle('상점')
        .setFooter({ text: `${idx + 1} / ${all.length} 페이지 · /구매 로 상품을 구매할 수 있어요` });
      for (const item of group) {
        const stockText = item.unlimited ? '무제한' : item.stock > 0 ? `재고 ${formatNumber(item.stock)}개` : '품절';
        embed.addFields({
          name: `${item.name} · ${formatNumber(item.price)} Poke`,
          value: `${truncate(item.description || '설명이 없습니다.', 100)}\n판매 상태: ${stockText}`,
        });
      }
      return embed;
    });
    await paginate(response, interaction.user.id, pages);
  },
};

export const buyCommand = {
  data: new SlashCommandBuilder()
    .setName('구매')
    .setDescription('Poke로 상품을 구매합니다.')
    .addStringOption((o) => o.setName('상품').setDescription('상품명').setRequired(true).setAutocomplete(true))
    .addIntegerOption((o) => o.setName('수량').setDescription('구매 수량 (기본 1개)').setRequired(false).setMinValue(1).setMaxValue(100)),
  async execute(interaction: ChatInputCommandInteraction) {
    await interaction.deferReply();
    const item = await resolveShopItem(interaction.options.getString('상품', true));
    const quantity = interaction.options.getInteger('수량') ?? 1;
    const result = await purchaseItem({
      profile: profileFromDiscordUser(interaction.user),
      itemId: item._id.toString(),
      quantity,
      requestKey: `discord:${interaction.id}`,
    });
    const embed = infoEmbed('구매 완료')
      .setDescription(`**${result.item.name}** ${result.quantity}개를 구매했습니다.`)
      .addFields(
        { name: '개당 가격', value: poke(result.unitPrice), inline: true },
        { name: '총 결제 금액', value: poke(result.totalPrice), inline: true },
        { name: '남은 잔액', value: poke(result.balance), inline: true },
      );
    if (result.item.imageUrl) embed.setThumbnail(result.item.imageUrl);
    await interaction.editReply({ embeds: [embed] });
  },
};

export const inventoryCommand = {
  data: new SlashCommandBuilder().setName('인벤토리').setDescription('내가 보유한 상품을 확인합니다.'),
  async execute(interaction: ChatInputCommandInteraction) {
    await interaction.deferReply({ flags: 64 });
    await ensureUser(profileFromDiscordUser(interaction.user));
    const items = await getUserInventory(interaction.user.id);
    if (items.length === 0) {
      await interaction.editReply({ embeds: [infoEmbed('인벤토리', '보유 중인 상품이 없습니다. /상점을 확인해 보세요.')] });
      return;
    }
    const lines = items.map(
      (i) => `**${i.itemName}** × ${i.quantity}\n· ${truncate(i.description || '설명 없음', 80)}`,
    );
    const embed = infoEmbed('내 인벤토리', lines.join('\n\n')).setFooter({ text: `총 ${items.reduce((s, i) => s + i.quantity, 0)}개 보유` });
    await interaction.editReply({ embeds: [embed] });
  },
};

export const purchasesCommand = {
  data: new SlashCommandBuilder().setName('구매내역').setDescription('내 상품 구매 기록을 확인합니다.'),
  async execute(interaction: ChatInputCommandInteraction) {
    const response = await interaction.deferReply({ flags: 64 });
    await ensureUser(profileFromDiscordUser(interaction.user));
    const perPage = 5;
    const first = await getUserPurchases(interaction.user.id, 1, perPage);
    if (first.total === 0) {
      await response.edit({ embeds: [infoEmbed('구매 내역', '아직 상품 구매 내역이 없습니다.')] });
      return;
    }
    const pages: EmbedBuilder[] = [];
    for (let p = 1; p <= first.totalPages; p += 1) {
      const data = p === 1 ? first : await getUserPurchases(interaction.user.id, p, perPage);
      const lines = data.items.map((it) => {
        const time = `<t:${Math.floor(new Date(it.createdAt).getTime() / 1000)}:f>`;
        return `${time}\n**${it.itemName}** ${it.quantity}개 · ${formatNumber(it.totalPrice)} Poke (개당 ${formatNumber(it.unitPrice)} Poke)`;
      });
      pages.push(
        new EmbedBuilder()
          .setColor(0x22c55e)
          .setTitle('구매 내역')
          .setDescription(lines.join('\n\n'))
          .setFooter({ text: `${p} / ${first.totalPages} 페이지 · 총 ${first.total}건` }),
      );
    }
    await paginate(response, interaction.user.id, pages);
  },
};

export { itemSnapshot };
