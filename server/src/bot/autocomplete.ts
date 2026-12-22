import type { AutocompleteInteraction } from 'discord.js';
import { Stock } from '../models/Stock';
import { ShopItem } from '../models/ShopItem';
import { getGamblingSettings } from '../services/settings';
import { logger, errorMeta } from '../utils/logger';

export async function handleAutocomplete(interaction: AutocompleteInteraction): Promise<void> {
  try {
    const focused = interaction.options.getFocused(true);
    const query = String(focused.value ?? '').toLowerCase();

    if (interaction.commandName === '도박' && focused.name === '방식') {
      const settings = await getGamblingSettings();
      const modes = settings.modes
        .filter((m) => m.enabled && (m.key.toLowerCase().includes(query) || m.name.toLowerCase().includes(query)))
        .slice(0, 25);
      await interaction.respond(modes.map((m) => ({ name: m.name, value: m.key })));
      return;
    }

    if (focused.name === '종목') {
      const stocks = await Stock.find({ enabled: true }).sort({ symbol: 1 }).limit(100);
      const filtered = stocks.filter(
        (s) => s.symbol.toLowerCase().includes(query) || s.name.toLowerCase().includes(query),
      );
      await interaction.respond(filtered.slice(0, 25).map((s) => ({ name: `${s.symbol} · ${s.name}`, value: s.symbol })));
      return;
    }

    if (interaction.commandName === '구매' && focused.name === '상품') {
      const items = await ShopItem.find({ enabled: true }).sort({ createdAt: -1 }).limit(100);
      const filtered = items.filter((i) => i.name.toLowerCase().includes(query));
      await interaction.respond(filtered.slice(0, 25).map((i) => ({ name: `${i.name} · ${i.price.toLocaleString('ko-KR')} Poke`, value: i._id.toString() })));
      return;
    }

    await interaction.respond([]);
  } catch (err) {
    logger.warn('Autocomplete failed', errorMeta(err));
    try {
      await interaction.respond([]);
    } catch {
      // ignore
    }
  }
}
