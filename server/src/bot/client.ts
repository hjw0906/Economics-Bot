import {
  Client,
  Events,
  GatewayIntentBits,
  MessageFlags,
  REST,
  Routes,
  type AutocompleteInteraction,
  type ChatInputCommandInteraction,
  type Interaction,
  type Message,
} from 'discord.js';
import { env } from '../config/env';
import { logger, errorMeta } from '../utils/logger';
import { commandData, commandMap } from './commands';
import { handleAutocomplete } from './autocomplete';
import { profileFromDiscordUser, replyWithError } from './utils';
import { processChatMessage } from '../services/chatReward';

let client: Client | null = null;
let stopping = false;
let loginLoopStarted = false;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function registerCommands(readyClient: Client<true>): Promise<void> {
  const clientId = env.discordClientId || readyClient.user.id;
  const rest = new REST({ version: '10' }).setToken(env.discordToken);
  if (env.discordGuildId) {
    await rest.put(Routes.applicationGuildCommands(clientId, env.discordGuildId), { body: commandData() });
    logger.info('Guild slash commands registered', { guildId: env.discordGuildId, count: commandData().length });
  } else {
    await rest.put(Routes.applicationCommands(clientId), { body: commandData() });
    logger.warn('DISCORD_GUILD_ID is not set. Global slash commands registered (may take up to 1 hour to appear).');
  }
}

async function handleInteraction(interaction: Interaction): Promise<void> {
  try {
    if (interaction.isAutocomplete()) {
      if (env.discordGuildId && interaction.guildId !== env.discordGuildId) {
        await interaction.respond([]);
        return;
      }
      await handleAutocomplete(interaction as AutocompleteInteraction);
      return;
    }
    if (!interaction.isChatInputCommand()) return;
    if (env.discordGuildId && interaction.guildId !== env.discordGuildId) {
      await interaction.reply({ content: '이 봇은 지정된 서버에서만 사용할 수 있습니다.', flags: MessageFlags.Ephemeral });
      return;
    }
    const command = commandMap.get(interaction.commandName);
    if (!command) return;
    await command.execute(interaction as ChatInputCommandInteraction);
  } catch (err) {
    logger.error('Interaction handling failed', { interaction: interaction.isChatInputCommand() ? interaction.commandName : interaction.type, ...errorMeta(err) });
    if (interaction.isRepliable() && (interaction.isChatInputCommand() || interaction.isMessageComponent() || interaction.isModalSubmit())) {
      await replyWithError(interaction, err);
    }
  }
}

async function handleMessage(message: Message): Promise<void> {
  try {
    if (!message.inGuild()) return;
    if (env.discordGuildId && message.guildId !== env.discordGuildId) return;
    if (message.author.bot || message.webhookId || message.system) return;

    let roleIds: string[] = [];
    if (message.member) {
      roleIds = [...message.member.roles.cache.keys()];
    } else if (message.guild) {
      const member = await message.guild.members.fetch(message.author.id).catch(() => null);
      if (member) roleIds = [...member.roles.cache.keys()];
    }

    const outcome = await processChatMessage({
      messageId: message.id,
      profile: profileFromDiscordUser(message.author),
      channelId: message.channelId,
      parentChannelId: message.channel.isThread() ? message.channel.parentId : null,
      roleIds,
      content: message.content,
    });
    if (outcome.rewarded) {
      logger.debug('Chat reward granted', {
        userId: message.author.id,
        base: outcome.base,
        bonus: outcome.bonus,
        balance: outcome.balance,
      });
    }
  } catch (err) {
    logger.error('Chat reward processing failed', errorMeta(err));
  }
}

export async function startBot(): Promise<void> {
  if (!env.discordToken) {
    logger.warn('DISCORD_TOKEN is not set. The Discord bot is disabled; the web dashboard still works.');
    return;
  }
  if (loginLoopStarted) return;
  loginLoopStarted = true;
  stopping = false;

  const c = new Client({
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.MessageContent,
      GatewayIntentBits.GuildMembers,
    ],
  });
  client = c;

  c.once(Events.ClientReady, (readyClient) => {
    logger.info('Discord bot ready', { user: readyClient.user.tag, guilds: readyClient.guilds.cache.size });
    registerCommands(readyClient).catch((err) => logger.error('Slash command registration failed', errorMeta(err)));
  });
  c.on(Events.Error, (err) => logger.error('Discord client error', errorMeta(err)));
  c.on(Events.Warn, (msg) => logger.warn('Discord client warning', { message: msg }));
  c.on(Events.ShardDisconnect, (event) => logger.warn('Discord shard disconnected', { code: event.code }));
  c.on(Events.ShardReconnecting, (event) => logger.info('Discord shard reconnecting', { event }));
  c.on(Events.InteractionCreate, (interaction) => {
    void handleInteraction(interaction);
  });
  c.on(Events.MessageCreate, (message) => {
    void handleMessage(message);
  });

  // discord.js reconnects automatically after a successful login.
  // If the first login fails (network down, Discord outage), retry until it succeeds.
  void (async () => {
    let attempt = 0;
    while (!stopping) {
      attempt += 1;
      try {
        await c.login(env.discordToken);
        return;
      } catch (err) {
        logger.error(`Discord login failed (attempt ${attempt}). Retrying in 15 seconds`, errorMeta(err));
        await sleep(15000);
      }
    }
  })();
}

export async function stopBot(): Promise<void> {
  stopping = true;
  loginLoopStarted = false;
  const c = client;
  client = null;
  if (c) {
    try {
      await c.destroy();
      logger.info('Discord bot stopped');
    } catch (err) {
      logger.error('Error while stopping Discord bot', errorMeta(err));
    }
  }
}

export function getBotStatus() {
  return {
    configured: Boolean(env.discordToken),
    ready: client?.isReady() ?? false,
    user: client?.user?.tag ?? null,
    guildId: env.discordGuildId || null,
  };
}

export function getDiscordGuildInfo() {
  const status = getBotStatus();
  if (!client || !client.isReady()) {
    return { connected: false, guildName: null, channels: [] as Array<{ id: string; name: string }>, roles: [] as Array<{ id: string; name: string; color: string }> };
  }
  const guild = env.discordGuildId ? client.guilds.cache.get(env.discordGuildId) : client.guilds.cache.first();
  if (!guild) {
    return { connected: true, guildName: null, channels: [] as Array<{ id: string; name: string }>, roles: [] as Array<{ id: string; name: string; color: string }> };
  }
  const channels = [...guild.channels.cache.values()]
    .filter((ch) => ch.isTextBased() && !ch.isDMBased() && !ch.isThread())
    .sort((a, b) => (a.rawPosition ?? 0) - (b.rawPosition ?? 0))
    .map((ch) => ({ id: ch.id, name: ch.name ?? ch.id }));
  const roles = [...guild.roles.cache.values()]
    .filter((r) => r.id !== guild.id)
    .sort((a, b) => b.position - a.position)
    .map((r) => ({ id: r.id, name: r.name, color: r.hexColor }));
  return { connected: true, guildName: guild.name, channels, roles };
}
