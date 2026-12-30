
const {
  Client,
  GatewayIntentBits,
  SlashCommandBuilder,
  ChannelType,
  REST,
  Routes,
  PermissionFlagsBits
} = require("discord.js");

const {
  joinVoiceChannel,
  getVoiceConnection
} = require("@discordjs/voice");

const fs = require("fs");

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildVoiceStates
  ]
});

const TOKEN = process.env.TOKEN;
const CLIENT_ID = process.env.CLIENT_ID;
const GUILD_ID = process.env.GUILD_ID;

const FILE = "./data.json";

let savedChannels = {};

if (fs.existsSync(FILE)) {
  savedChannels = JSON.parse(fs.readFileSync(FILE, "utf8"));
}

function saveData() {
  fs.writeFileSync(FILE, JSON.stringify(savedChannels, null, 2));
}

function connectVoice(guild, channelId) {
  const channel = guild.channels.cache.get(channelId);

  if (!channel || channel.type !== ChannelType.GuildVoice) return;

  const old = getVoiceConnection(guild.id);
  if (old) old.destroy();

  const connection = joinVoiceChannel({
    channelId: channel.id,
    guildId: guild.id,
    adapterCreator: guild.voiceAdapterCreator,
    selfDeaf: true,
    selfMute: true
  });

  connection.on("error", console.error);

  console.log(`Ses kanalına bağlandı: ${channel.name}`);
}

const commands = [
  new SlashCommandBuilder()
    .setName("ses-kanal")
    .setDescription("Botun gireceği ses kanalını seç.")
    .addChannelOption(option =>
      option
        .setName("kanal")
        .setDescription("Ses kanalını seç")
        .addChannelTypes(ChannelType.GuildVoice)
        .setRequired(true)
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),

  new SlashCommandBuilder()
    .setName("ayril")
    .setDescription("Bot ses kanalından ayrılır.")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),

  new SlashCommandBuilder()
    .setName("durum")
    .setDescription("Botun ses bağlantısını göster.")
];

client.once("ready", async () => {
  console.log(`${client.user.tag} aktif!`);

  const rest = new REST({ version: "10" }).setToken(TOKEN);

  await rest.put(
    Routes.applicationGuildCommands(CLIENT_ID, GUILD_ID),
    { body: commands.map(command => command.toJSON()) }
  );

  console.log("Slash komutları yüklendi.");

  for (const [guildId, channelId] of Object.entries(savedChannels)) {
    const guild = client.guilds.cache.get(guildId);
    if (guild) connectVoice(guild, channelId);
  }
});

client.on("interactionCreate", async interaction => {
  if (!interaction.isChatInputCommand()) return;

  if (interaction.commandName === "ses-kanal") {
    const channel = interaction.options.getChannel("kanal");

    connectVoice(interaction.guild, channel.id);

    savedChannels[interaction.guildId] = channel.id;
    saveData();

    return interaction.reply({
      content: `✅ ${channel} kanalına bağlanıyorum!`,
      ephemeral: true
    });
  }

  if (interaction.commandName === "ayril") {
    const connection = getVoiceConnection(interaction.guildId);

    if (connection) connection.destroy();

    delete savedChannels[interaction.guildId];
    saveData();

    return interaction.reply({
      content: "Ses kanalından ayrıldım.",
      ephemeral: true
    });
  }

  if (interaction.commandName === "durum") {
    const connection = getVoiceConnection(interaction.guildId);

    return interaction.reply({
      content: connection
        ? "🟢 Ses bağlantısı aktif."
        : "🔴 Ses bağlantısı yok.",
      ephemeral: true
    });
  }
});

client.login(TOKEN);

