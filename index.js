```js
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

// Discord bot bağlantısı
const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildVoiceStates
  ]
});

// Ortam değişkenleri
const TOKEN = process.env.TOKEN || process.env.DISCORD_TOKEN;
const CLIENT_ID = process.env.CLIENT_ID;

const FILE = "./data.json";

let savedChannels = {};

if (fs.existsSync(FILE)) {
  try {
    savedChannels = JSON.parse(fs.readFileSync(FILE, "utf8"));
  } catch (error) {
    console.error("Veri dosyası okunamadı:", error);
  }
}

// Verileri kaydet
function saveData() {
  fs.writeFileSync(FILE, JSON.stringify(savedChannels, null, 2));
}

// Ses kanalına bağlan
function connectVoice(guild, channelId) {
  const channel = guild.channels.cache.get(channelId);

  if (!channel || channel.type !== ChannelType.GuildVoice) {
    console.log("Ses kanalı bulunamadı.");
    return false;
  }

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

  return true;
}

// Slash komutları
const commands = [
  new SlashCommandBuilder()
    .setName("ses-kanal")
    .setDescription("Botun gireceği ses kanalını seç.")
    .addChannelOption(option =>
      option
        .setName("kanal")
        .setDescription("Ses kanalını seç.")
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

// Bot hazır olduğunda
client.once("ready", async () => {
  console.log(`${client.user.tag} aktif!`);

  try {
    const rest = new REST({ version: "10" }).setToken(TOKEN);

    // GLOBAL SLASH KOMUT KAYDI
    await rest.put(
      Routes.applicationCommands(CLIENT_ID),
      {
        body: commands.map(command => command.toJSON())
      }
    );

    console.log("Global slash komutları yüklendi.");

    // Kayıtlı ses kanallarına bağlan
    for (const [guildId, channelId] of Object.entries(savedChannels)) {
      const guild = client.guilds.cache.get(guildId);

      if (guild) {
        connectVoice(guild, channelId);
      }
    }

  } catch (error) {
    console.error("Başlatma hatası:", error);
  }
});

// Komut etkileşimleri
client.on("interactionCreate", async interaction => {
  if (!interaction.isChatInputCommand()) return;

  if (!interaction.guild) {
    return interaction.reply({
      content: "Bu komut sunucularda kullanılabilir.",
      ephemeral: true
    });
  }

  try {
    if (interaction.commandName === "ses-kanal") {
      const channel = interaction.options.getChannel("kanal");

      const connected = connectVoice(interaction.guild, channel.id);

      if (!connected) {
        return interaction.reply({
          content: "Ses kanalına bağlanılamadı.",
          ephemeral: true
        });
      }

      savedChannels[interaction.guildId] = channel.id;
      saveData();

      return interaction.reply({
        content: `✅ ${channel} kanalına bağlandım!`,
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

  } catch (error) {
    console.error("Komut hatası:", error);

    if (!interaction.replied && !interaction.deferred) {
      await interaction.reply({
        content: "Bir hata oluştu.",
        ephemeral: true
      });
    }
  }
});

// Token kontrolü
if (!TOKEN || !CLIENT_ID) {
  console.error("TOKEN veya CLIENT_ID eksik!");
  process.exit(1);
}

client.login(TOKEN);
```
