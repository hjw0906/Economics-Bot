import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ComponentType,
  EmbedBuilder,
  MessageFlags,
  SlashCommandBuilder,
  StringSelectMenuBuilder,
  type ChatInputCommandInteraction,
  type MessageComponentInteraction,
} from 'discord.js';
import { profileFromDiscordUser, poke, infoEmbed, errorEmbed, replyWithErrorOnResponse } from '../utils';
import { ensureUser } from '../../services/ledger';
import { getGamblingSettings } from '../../services/settings';
import { quoteGamble, executeGamble, type GambleQuote, type GambleResult } from '../../services/gambling';
import { formatNumber } from '../../utils/number';
import { AppError } from '../../utils/errors';

function quoteEmbed(quote: GambleQuote): EmbedBuilder {
  const embed = new EmbedBuilder()
    .setColor(0x6366f1)
    .setTitle(`도박 · ${quote.mode.name}`)
    .addFields(
      { name: '베팅 금액', value: poke(quote.amount), inline: true },
      { name: '현재 잔액', value: poke(quote.balance), inline: true },
      { name: '기본 승리 확률', value: `${quote.baseProbability}%`, inline: true },
      { name: '승리 배당 배율', value: `× ${quote.winMultiplier}`, inline: true },
      { name: '패배 손실 비율', value: `${quote.lossRatio}%`, inline: true },
    );
  if (quote.boostAvailable) {
    const pricingText =
      quote.pricingType === 'fixed'
        ? '고정 가격제'
        : '수수료 비율제';
    embed.addFields({
      name: '도박 강화권',
      value:
        `비용 **${formatNumber(quote.boostCost)} Poke** (${pricingText})\n` +
        `적용 승리 확률 **${quote.baseProbability}% → ${quote.boostedProbability}%** (최대 ${quote.maxWinProbability}%)\n` +
        `총 필요 금액 **${formatNumber(quote.totalWithBoost)} Poke** · ${
          quote.canAffordBoost ? '사용 가능' : '잔액 부족으로 사용 불가'
        }`,
    });
  } else {
    embed.addFields({ name: '도박 강화권', value: '이 도박 방식에는 강화권을 사용할 수 없습니다.' });
  }
  embed.setFooter({ text: '60초 안에 선택하세요. 선택하지 않으면 도박은 실행되지 않습니다.' });
  return embed;
}

function quoteButtons(quote: GambleQuote): ActionRowBuilder<ButtonBuilder> {
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId('gamble:normal').setLabel('일반 도박 진행').setStyle(ButtonStyle.Primary),
  );
  if (quote.boostAvailable) {
    row.addComponents(
      new ButtonBuilder()
        .setCustomId('gamble:boost')
        .setLabel(
          quote.canAffordBoost
            ? `강화권 사용 (${formatNumber(quote.boostCost)} Poke · 승리 ${quote.boostedProbability}%)`
            : '강화권 사용 불가 (잔액 부족)',
        )
        .setStyle(ButtonStyle.Success)
        .setDisabled(!quote.canAffordBoost),
    );
  }
  row.addComponents(new ButtonBuilder().setCustomId('gamble:cancel').setLabel('취소').setStyle(ButtonStyle.Danger));
  return row;
}

function resultEmbed(result: GambleResult): EmbedBuilder {
  const embed = new EmbedBuilder()
    .setColor(result.won ? 0x22c55e : 0xef4444)
    .setTitle(result.won ? '🎉 도박 승리!' : '💸 도박 패배')
    .setDescription(
      `**${result.modeName}** · 베팅 ${formatNumber(result.amount)} Poke` +
        (result.boostUsed ? ` · 강화권 사용 (${formatNumber(result.fee)} Poke)` : ' · 강화권 미사용'),
    )
    .addFields(
      { name: '적용 승리 확률', value: `${result.winProbability}%`, inline: true },
      { name: '지급 금액', value: poke(result.payout), inline: true },
      { name: '손실 금액', value: result.won ? '0 Poke' : poke(result.stakeLoss + result.fee), inline: true },
      { name: '정산 결과', value: `${result.netChange >= 0 ? '+' : '-'}${formatNumber(Math.abs(result.netChange))} Poke`, inline: true },
      { name: '변경 전 잔액', value: poke(result.balanceBefore), inline: true },
      { name: '변경 후 잔액', value: poke(result.balance), inline: true },
    );
  return embed;
}

export const gambleCommand = {
  data: new SlashCommandBuilder()
    .setName('도박')
    .setDescription('Poke를 사용해 확률 기반 도박을 진행합니다. (강화권 선택 가능)')
    .addIntegerOption((o) => o.setName('금액').setDescription('베팅할 Poke 금액').setRequired(true).setMinValue(1))
    .addStringOption((o) => o.setName('방식').setDescription('도박 방식 (생략하면 목록에서 선택)').setRequired(false).setAutocomplete(true)),
  async execute(interaction: ChatInputCommandInteraction) {
    const response = await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    try {
      const settings = await getGamblingSettings();
      if (!settings.enabled) {
        await response.edit({ embeds: [errorEmbed('도박 기능이 현재 비활성화되어 있습니다.')], components: [] });
        return;
      }
      const profile = profileFromDiscordUser(interaction.user);
      await ensureUser(profile);
      const amount = interaction.options.getInteger('금액', true);
      if (amount < settings.minBet || amount > settings.maxBet) {
        await response.edit({
          embeds: [errorEmbed(`베팅 금액은 ${formatNumber(settings.minBet)} ~ ${formatNumber(settings.maxBet)} Poke 범위에서 입력하세요.`)],
          components: [],
        });
        return;
      }

      const enabledModes = settings.modes.filter((m) => m.enabled);
      if (enabledModes.length === 0) {
        await response.edit({ embeds: [errorEmbed('현재 이용할 수 있는 도박 방식이 없습니다.')], components: [] });
        return;
      }

      let modeKey: string | null = null;
      const modeInput = interaction.options.getString('방식');
      if (modeInput) {
        const q = modeInput.trim().toLowerCase();
        const match = enabledModes.find((m) => m.key.toLowerCase() === q || m.name.toLowerCase() === q || m.name.toLowerCase().includes(q));
        if (!match) {
          await response.edit({ embeds: [errorEmbed('선택한 도박 방식을 이용할 수 없습니다.')], components: [] });
          return;
        }
        modeKey = match.key;
      } else if (enabledModes.length === 1) {
        modeKey = enabledModes[0].key;
      } else {
        const menu = new StringSelectMenuBuilder()
          .setCustomId('gamble:mode')
          .setPlaceholder('도박 방식을 선택하세요')
          .addOptions(
            enabledModes.slice(0, 25).map((m) => ({
              label: m.name,
              value: m.key,
              description: `승리 확률 ${m.winProbability ?? settings.winProbability}% · 배당 ×${m.winMultiplier ?? settings.winMultiplier}`,
            })),
          );
        await response.edit({
          embeds: [infoEmbed('도박 방식 선택', `베팅 금액: ${poke(amount)}`)],
          components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu)],
        });
        let selected: MessageComponentInteraction;
        try {
          selected = await response.awaitMessageComponent({
            componentType: ComponentType.StringSelect,
            time: 60000,
            filter: (i) => i.user.id === interaction.user.id,
          });
        } catch {
          await response.edit({ embeds: [errorEmbed('시간이 초과되어 도박이 취소되었습니다.')], components: [] });
          return;
        }
        if (!selected.isStringSelectMenu()) {
          await response.edit({ embeds: [errorEmbed('도박 방식 선택이 올바르지 않습니다.')], components: [] });
          return;
        }
        modeKey = selected.values[0];
        await selected.deferUpdate();
      }

      // Balance check (quoteGamble validates min/max and current balance).
      const quote = await quoteGamble({ discordId: interaction.user.id, amount, modeKey });
      await response.edit({ embeds: [quoteEmbed(quote)], components: [quoteButtons(quote)] });

      let choice;
      try {
        choice = await response.awaitMessageComponent({
          componentType: ComponentType.Button,
          time: 60000,
          filter: (i) => i.user.id === interaction.user.id,
        });
      } catch {
        // Timeout: never auto-run the gamble.
        await response.edit({
          embeds: [infoEmbed('도박 취소', '시간이 초과되어 도박이 실행되지 않았습니다.')],
          components: [],
        });
        return;
      }

      if (choice.customId === 'gamble:cancel') {
        await choice.deferUpdate();
        await response.edit({
          embeds: [infoEmbed('도박 취소', '도박이 취소되었습니다. Poke는 차감되지 않았습니다.')],
          components: [],
        });
        return;
      }

      const useBoost = choice.customId === 'gamble:boost';
      if (choice.customId !== 'gamble:normal' && !useBoost) {
        await choice.deferUpdate();
        await response.edit({ embeds: [errorEmbed('알 수 없는 선택입니다.')], components: [] });
        return;
      }

      // Acknowledgement happens first; executeGamble re-validates balance atomically inside a transaction.
      await choice.deferUpdate();
      try {
        const result = await executeGamble({
          profile,
          amount,
          modeKey,
          useBoost,
          requestKey: `discord-gamble:${choice.id}`,
        });
        await response.edit({ embeds: [resultEmbed(result)], components: [] });
      } catch (err) {
        if (err instanceof AppError) {
          await response.edit({ embeds: [errorEmbed(err.message)], components: [] });
        } else {
          throw err;
        }
      }
    } catch (err) {
      await replyWithErrorOnResponse(response, err, 'gambleCommand');
    }
  },
};
