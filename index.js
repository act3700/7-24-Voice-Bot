
const {
  Client,
  GatewayIntentBits,
  SlashCommandBuilder,
  ChannelType,
  REST,
  Routes
} = require("discord.js");

const {
  joinVoiceChannel,
  getVoiceConnection,
  VoiceConnectionStatus
} = require("@discordjs/voice");

const fs = require("fs");

// Bot bağlantısı
const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildVoiceStates
  ]
});

// Environment
const TOKEN = process.env.TOKEN || process.env.DISCORD_TOKEN;
const CLIENT_ID = process.env.CLIENT_ID;
const ALLOWED_GUILD_ID = process.env.ALLOWED_GUILD_ID;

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

  const permissions = channel.permissionsFor(client.user);

  if (!permissions ||
      !permissions.has(["ViewChannel", "Connect"])) {
    console.log("Botun ses kanalı izinleri eksik.");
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

  connection.on(VoiceConnectionStatus.Ready, () => {
    console.log(`Ses bağlantısı hazır: ${channel.name}`);
  });

  connection.on(VoiceConnectionStatus.Disconnected, () => {
    console.log("Ses bağlantısı kesildi.");
  });

  console.log(`Bağlantı deneniyor: ${channel.name}`);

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
    ),

  new SlashCommandBuilder()
    .setName("ayril")
    .setDescription("Bot ses kanalından ayrılır."),

  new SlashCommandBuilder()
    .setName("durum")
    .setDescription("Botun ses bağlantısını göster.")
];

// Bot hazır olduğunda
client.once("clientReady", async () => {
  console.log(`${client.user.tag} aktif!`);

  // Bot durumu
  client.user.setPresence({
    activities: [
      {
        name: ".gg/mckillarney",
        type: 3
      }
    ],
    status: "online"
  });

  // İzin verilmeyen sunuculardan ayrıl
  for (const guild of client.guilds.cache.values()) {
    if (guild.id !== ALLOWED_GUILD_ID) {
      await guild.leave().catch(console.error);
    }
  }

  try {
    const rest = new REST({ version: "10" }).setToken(TOKEN);

    await rest.put(
      Routes.applicationGuildCommands(CLIENT_ID, ALLOWED_GUILD_ID),
      {
        body: commands.map(command => command.toJSON())
      }
    );

    console.log("Slash komutları yüklendi.");

    // Kayıtlı ses kanalına bağlan
    for (const [guildId, channelId] of Object.entries(savedChannels)) {
      if (guildId === ALLOWED_GUILD_ID) {
        const guild = client.guilds.cache.get(guildId);

        if (guild) {
          connectVoice(guild, channelId);
        }
      }
    }

  } catch (error) {
    console.error("Başlatma hatası:", error);
  }
});

// Başka sunucuya eklenirse ayrıl
client.on("guildCreate", async guild => {
  if (guild.id !== ALLOWED_GUILD_ID) {
    console.log("İzinsiz sunucuya eklendim, ayrılıyorum.");
    await guild.leave().catch(console.error);
  }
});

// Komut etkileşimleri
client.on("interactionCreate", async interaction => {
  if (!interaction.isChatInputCommand()) return;

  if (interaction.guildId !== ALLOWED_GUILD_ID) {
    return interaction.reply({
      content: "Bu bot bu sunucuda kullanılamaz.",
      ephemeral: true
    });
  }

  try {
    if (interaction.commandName === "ses-kanal") {
      await interaction.deferReply({ ephemeral: true });

      const channel = interaction.options.getChannel("kanal");

      const connected = connectVoice(interaction.guild, channel.id);

      if (!connected) {
        return interaction.editReply(
          "Bağlanamadım. Botun Görüntüle ve Bağlan izinlerini kontrol et."
        );
      }

      savedChannels[interaction.guildId] = channel.id;
      saveData();

      return interaction.editReply(
        `${channel} kanalına bağlantı deneniyor. /durum ile kontrol edebilirsin.`
      );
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
        content: connection &&
          connection.state.status === VoiceConnectionStatus.Ready
          ? "🟢 Ses bağlantısı hazır."
          : "🔴 Ses bağlantısı hazır değil.",
        ephemeral: true
      });
    }

  } catch (error) {
    console.error("Komut hatası:", error);

    if (interaction.deferred) {
      await interaction.editReply("Bir hata oluştu.");
    } else if (!interaction.replied) {
      await interaction.reply({
        content: "Bir hata oluştu.",
        ephemeral: true
      });
    }
  }
});

// Environment kontrolü
if (!TOKEN || !CLIENT_ID || !ALLOWED_GUILD_ID) {
  console.error("TOKEN, CLIENT_ID veya ALLOWED_GUILD_ID eksik!");
  process.exit(1);
}

client.login(TOKEN);
