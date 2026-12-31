
const {
  Client,
  GatewayIntentBits,
  SlashCommandBuilder,
  ChannelType,
  REST,
  Routes,
  PermissionFlagsBits,
  Partials
} = require("discord.js");

const {
  joinVoiceChannel,
  getVoiceConnection,
  VoiceConnectionStatus
} = require("@discordjs/voice");

const fs = require("fs");

// BOT
const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildVoiceStates,
    GatewayIntentBits.GuildMessages
  ],
  partials: [
    Partials.Channel,
    Partials.Message
  ]
});

// ENVIRONMENT
const TOKEN = process.env.TOKEN || process.env.DISCORD_TOKEN;
const CLIENT_ID = process.env.CLIENT_ID;
const ALLOWED_GUILD_ID =
  process.env.ALLOWED_GUILD_ID || process.env.GUILD_ID;

const PARTNER_CHANNEL_ID = process.env.PARTNER_CHANNEL_ID;

const FILE = "./data.json";

// VERİLER
let data = {};

if (fs.existsSync(FILE)) {
  try {
    data = JSON.parse(fs.readFileSync(FILE, "utf8"));
  } catch (error) {
    console.error("Veri okunamadı:", error);
  }
}

// Eski data.json dosyasıyla uyumluluk
if (!data.savedChannels) {
  data = {
    savedChannels: data,
    partnerMessages: {}
  };
}

data.savedChannels ||= {};
data.partnerMessages ||= {};

const savedChannels = data.savedChannels;
const partnerMessages = data.partnerMessages;

let partnerSyncing = false;
let queuedEvents = [];

function saveData() {
  fs.writeFileSync(FILE, JSON.stringify(data, null, 2));
}

// PARTNER MESAJ EKLE
function addPartner(message) {
  if (!message || message.author?.bot) return;
  if (message.channelId !== PARTNER_CHANNEL_ID) return;

  partnerMessages[message.id] = {
    userId: message.author.id,
    channelId: message.channelId
  };

  saveData();
}

// PARTNER MESAJ SİL
function removePartner(messageId) {
  if (partnerMessages[messageId]) {
    delete partnerMessages[messageId];
    saveData();
  }
}

// ESKİ MESAJLARI TARA
async function syncPartnerHistory(guild) {
  if (partnerSyncing) return "Tarama zaten devam ediyor.";

  partnerSyncing = true;
  queuedEvents = [];

  try {
    const channel = await guild.channels.fetch(PARTNER_CHANNEL_ID);

    if (
      !channel ||
      !channel.isTextBased() ||
      !channel.messages
    ) {
      throw new Error("Partner kanalı bulunamadı veya metin kanalı değil.");
    }

    const permissions = channel.permissionsFor(client.user);

    if (
      !permissions ||
      !permissions.has([
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.ReadMessageHistory
      ])
    ) {
      throw new Error("Botun kanal görüntüleme veya mesaj geçmişi izni yok.");
    }

    console.log("Partner geçmişi taranıyor...");

    const scanned = {};
    let before;
    let total = 0;

    while (true) {
      const options = { limit: 100 };

      if (before) options.before = before;

      const messages = await channel.messages.fetch(options);

      if (messages.size === 0) break;

      for (const message of messages.values()) {
        if (!message.author.bot) {
          scanned[message.id] = {
            userId: message.author.id,
            channelId: PARTNER_CHANNEL_ID
          };
          total++;
        }
      }

      before = messages.last().id;

      console.log(`Tarama: ${total} mesaj`);

      if (messages.size < 100) break;
    }

    // Eski kanal kayıtlarını temizle
    for (const [id, record] of Object.entries(partnerMessages)) {
      if (record.channelId === PARTNER_CHANNEL_ID) {
        delete partnerMessages[id];
      }
    }

    // Güncel geçmişi ekle
    Object.assign(partnerMessages, scanned);

    // Tarama sırasında gelen olayları uygula
    for (const event of queuedEvents) {
      if (event.type === "add") {
        addPartner(event.message);
      } else {
        removePartner(event.id);
      }
    }

    queuedEvents = [];
    partnerSyncing = false;

    saveData();

    console.log(`Partner taraması tamamlandı: ${total}`);

    return `✅ Tarama tamamlandı! ${total} mesaj sayıldı.`;

  } catch (error) {
    partnerSyncing = false;
    queuedEvents = [];

    console.error("Partner tarama hatası:", error);

    return "❌ Tarama başarısız: " + error.message;
  }
}

// PARTNER TOP HESAPLA
function getPartnerTop() {
  const counts = {};

  for (const record of Object.values(partnerMessages)) {
    if (record.channelId !== PARTNER_CHANNEL_ID) continue;

    counts[record.userId] = (counts[record.userId] || 0) + 1;
  }

  return Object.entries(counts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10);
}

// SES KANALINA BAĞLAN
function connectVoice(guild, channelId) {
  const channel = guild.channels.cache.get(channelId);

  if (!channel || channel.type !== ChannelType.GuildVoice) {
    console.log("Ses kanalı bulunamadı.");
    return false;
  }

  const permissions = channel.permissionsFor(client.user);

  if (!permissions ||
      !permissions.has(["ViewChannel", "Connect"])) {
    console.log("Ses izinleri eksik.");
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

  return true;
}

// SLASH KOMUTLARI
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
    .setDescription("Botun ses bağlantısını göster."),

  new SlashCommandBuilder()
    .setName("partnertop")
    .setDescription("En çok partner yapan 10 kişiyi göster."),

  new SlashCommandBuilder()
    .setName("partnertop-yenile")
    .setDescription("Partner mesajlarını yeniden tara.")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
];

// BOT HAZIR
client.once("clientReady", async () => {
  console.log(`${client.user.tag} aktif!`);

  client.user.setPresence({
    activities: [{
      name: ".gg/mckillarney",
      type: 3
    }],
    status: "online"
  });

  // İZİNSİZ SUNUCULARDAN AYRIL
  for (const guild of client.guilds.cache.values()) {
    if (guild.id !== ALLOWED_GUILD_ID) {
      await guild.leave().catch(console.error);
    }
  }

  try {
    const rest = new REST({ version: "10" }).setToken(TOKEN);

    await rest.put(
      Routes.applicationGuildCommands(
        CLIENT_ID,
        ALLOWED_GUILD_ID
      ),
      {
        body: commands.map(command => command.toJSON())
      }
    );

    console.log("Yüklenen komutlar:", commands.map(c => c.name));
    
    console.log("Slash komutları yüklendi.");

    const guild = client.guilds.cache.get(ALLOWED_GUILD_ID);

    if (guild) {
      // Eski partner mesajlarını tara
      await syncPartnerHistory(guild);

      // Kayıtlı ses kanalına bağlan
      const channelId = savedChannels[guild.id];

      if (channelId) {
        connectVoice(guild, channelId);
      }
    }

  } catch (error) {
    console.error("Başlatma hatası:", error);
  }
});

// YENİ PARTNER MESAJI
client.on("messageCreate", message => {
  if (message.channelId !== PARTNER_CHANNEL_ID) return;
  if (message.author.bot) return;

  if (partnerSyncing) {
    queuedEvents.push({
      type: "add",
      message
    });
  } else {
    addPartner(message);
  }
});

// TEK MESAJ SİLİNİRSE
client.on("messageDelete", message => {
  if (message.channelId !== PARTNER_CHANNEL_ID) return;

  if (partnerSyncing) {
    queuedEvents.push({
      type: "delete",
      id: message.id
    });
  } else {
    removePartner(message.id);
  }
});

// TOPLU MESAJ SİLİNİRSE
client.on("messageDeleteBulk", messages => {
  for (const message of messages.values()) {
    if (partnerSyncing) {
      queuedEvents.push({
        type: "delete",
        id: message.id
      });
    } else {
      removePartner(message.id);
    }
  }
});

// BAŞKA SUNUCUYA EKLENİRSE
client.on("guildCreate", async guild => {
  if (guild.id !== ALLOWED_GUILD_ID) {
    console.log("İzinsiz sunucu, ayrılıyorum.");
    await guild.leave().catch(console.error);
  }
});

// KOMUTLAR
client.on("interactionCreate", async interaction => {
  if (!interaction.isChatInputCommand()) return;

  if (interaction.guildId !== ALLOWED_GUILD_ID) {
    return interaction.reply({
      content: "Bu bot bu sunucuda kullanılamaz.",
      ephemeral: true
    });
  }

  try {
    // PARTNER TOP
    if (interaction.commandName === "partnertop") {
      const top = getPartnerTop();

      if (top.length === 0) {
        return interaction.reply("Henüz partner mesajı bulunamadı.");
      }

      const medals = ["🥇", "🥈", "🥉"];

      const list = top.map(([userId, count], index) => {
        return `${medals[index] || `**${index + 1}.**`} <@${userId}> — **${count} partner**`;
      });

      return interaction.reply({
        content:
          `🏆 **KILLARNEY PARTNER TOP 10**\n\n` +
          list.join("\n") +
          `\n\n📊 Toplam: **${top.reduce((sum, item) => sum + item[1], 0)}** partner`
      });
    }

    // PARTNER TOP YENİLE
    if (interaction.commandName === "partnertop-yenile") {
      if (!interaction.memberPermissions.has(PermissionFlagsBits.ManageGuild)) {
        return interaction.reply({
          content: "Bu komut için yönetici izni gerekiyor.",
          ephemeral: true
        });
      }

      await interaction.deferReply({ ephemeral: true });

      const guild = interaction.guild;
      const result = await syncPartnerHistory(guild);

      return interaction.editReply(result);
    }

    // SES KANALI
    if (interaction.commandName === "ses-kanal") {
      await interaction.deferReply({ ephemeral: true });

      const channel = interaction.options.getChannel("kanal");

      const connected = connectVoice(interaction.guild, channel.id);

      if (!connected) {
        return interaction.editReply("Ses kanalına bağlanamadım.");
      }

      savedChannels[interaction.guildId] = channel.id;
      saveData();

      return interaction.editReply(
        `${channel} kanalına bağlantı deneniyor.`
      );
    }

    // AYRIL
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

    // DURUM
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

// ENVIRONMENT KONTROLÜ
if (
  !TOKEN ||
  !CLIENT_ID ||
  !ALLOWED_GUILD_ID ||
  !PARTNER_CHANNEL_ID
) {
  console.error(
    "TOKEN, CLIENT_ID, GUILD_ID veya PARTNER_CHANNEL_ID eksik!"
  );
  process.exit(1);
}

client.login(TOKEN);
