
const {
  Client,
  GatewayIntentBits,
  SlashCommandBuilder,
  ChannelType,
  REST,
  Routes,
  PermissionFlagsBits,
  Partials,
  AttachmentBuilder
} = require("discord.js");

const {
  joinVoiceChannel,
  getVoiceConnection,
  VoiceConnectionStatus
} = require("@discordjs/voice");

const { createCanvas, loadImage } = require("@napi-rs/canvas");
const fs = require("fs");
const path = require("path");

// AYARLAR
const TOKEN = process.env.TOKEN || process.env.DISCORD_TOKEN;
const GUILD_ID = process.env.GUILD_ID;
const PARTNER_CHANNEL_ID = process.env.PARTNER_CHANNEL_ID;

const DATA_FILE = path.join(__dirname, "data.json");

if (!TOKEN || !GUILD_ID || !PARTNER_CHANNEL_ID) {
  console.error("TOKEN, GUILD_ID veya PARTNER_CHANNEL_ID eksik!");
  process.exit(1);
}

// VERİLER
let data = {
  savedChannels: {},
  partnerMessages: {}
};

function loadData() {
  try {
    if (fs.existsSync(DATA_FILE)) {
      const saved = JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));

      if (saved.savedChannels || saved.partnerMessages) {
        data.savedChannels = saved.savedChannels || {};
        data.partnerMessages = saved.partnerMessages || {};
      } else {
        data.savedChannels = saved;
      }
    }
  } catch (error) {
    console.error("Veri okunamadı:", error);
  }
}

function saveData() {
  try {
    fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
  } catch (error) {
    console.error("Veri kaydedilemedi:", error);
  }
}

loadData();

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

// PARTNER EKLE
function addPartner(message) {
  if (!message || message.channelId !== PARTNER_CHANNEL_ID) return;
  if (message.author?.bot) return;

  if (data.partnerMessages[message.id]) return;

  data.partnerMessages[message.id] = message.author.id;
  saveData();
}

// PARTNER SİL
function removePartner(messageId) {
  if (!data.partnerMessages[messageId]) return;

  delete data.partnerMessages[messageId];
  saveData();
}

// PARTNER TOP
function getPartnerTop() {
  const scores = {};

  for (const userId of Object.values(data.partnerMessages)) {
    scores[userId] = (scores[userId] || 0) + 1;
  }

  return Object.entries(scores)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10);
}

// PARTNER GEÇMİŞİNİ TARA
async function syncPartnerHistory(guild) {
  console.log("Partner geçmişi taranıyor...");

  const channel = await guild.channels.fetch(PARTNER_CHANNEL_ID);

  if (!channel || channel.type !== ChannelType.GuildText) {
    console.error("Partner kanalı bulunamadı!");
    return;
  }

  let lastId;
  const scanned = {};
  let total = 0;

  try {
    while (true) {
      const options = { limit: 100 };
      if (lastId) options.before = lastId;

      const messages = await channel.messages.fetch(options);

      if (messages.size === 0) break;

      for (const message of messages.values()) {
        if (!message.author.bot) {
          scanned[message.id] = message.author.id;
        }
      }

      total += messages.size;
      lastId = messages.last().id;

      if (messages.size < 100) break;
    }

    data.partnerMessages = scanned;
    saveData();

    console.log("Partner geçmişi tamamlandı. Taranan mesaj:", total);
  } catch (error) {
    console.error("Partner geçmişi taranamadı:", error);
  }
}

// SES BAĞLANTISI
async function connectVoice(guild, channelId) {
  try {
    const channel = await guild.channels.fetch(channelId);

    if (!channel || channel.type !== ChannelType.GuildVoice) {
      console.log("Ses kanalı bulunamadı!");
      return false;
    }

    const existing = getVoiceConnection(guild.id);

    if (existing) existing.destroy();

    const connection = joinVoiceChannel({
      channelId: channel.id,
      guildId: guild.id,
      adapterCreator: guild.voiceAdapterCreator,
      selfDeaf: true
    });

    connection.on(VoiceConnectionStatus.Ready, () => {
      console.log("Ses kanalına bağlandı:", channel.name);
    });

    connection.on(VoiceConnectionStatus.Disconnected, () => {
      console.log("Ses bağlantısı kesildi.");
    });

    return true;
  } catch (error) {
    console.error("Ses bağlantı hatası:", error);
    return false;
  }
}

// AKTİFLİK GÖRSELİ
async function createActivityImage(guild) {
  const voiceMembers = [];
  const streamingMembers = [];

  for (const voiceState of guild.voiceStates.cache.values()) {
    if (!voiceState.channelId) continue;
    if (!voiceState.member) continue;
    if (voiceState.member.user.bot) continue;

    voiceMembers.push(voiceState.member);

    if (voiceState.streaming) {
      streamingMembers.push(voiceState.member);
    }
  }

  const width = 1100;
  const height = 370;

  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d");

  // ARKA PLAN
  ctx.fillStyle = "#08152D";
  ctx.fillRect(0, 0, width, height);

  // BAŞLIK
  ctx.fillStyle = "#FFFFFF";
  ctx.font = "bold 30px Arial";
  ctx.fillText("KILLARNEY", 45, 58);

  ctx.fillStyle = "#669EFF";
  ctx.font = "bold 25px Arial";
  ctx.fillText("• AKTİFLİK", 230, 58);

  // TOPLAM KİŞİ
  ctx.fillStyle = "#FFFFFF";
  ctx.font = "bold 42px Arial";
  ctx.textAlign = "right";
  ctx.fillText(String(voiceMembers.length), 1050, 62);
  ctx.textAlign = "left";

  // İNCE ÇİZGİ
  ctx.strokeStyle = "#24436E";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(45, 85);
  ctx.lineTo(1055, 85);
  ctx.stroke();

  // AVATAR SATIRI
  async function drawRow(members, label, y) {
    const maxAvatars = 7;
    const avatarSize = 62;
    const spacing = 77;
    const startX = 370;

    // SATIR ADI
    ctx.fillStyle = "#FFFFFF";
    ctx.font = "bold 21px Arial";
    ctx.fillText(label, 48, y + 25);

    // KİŞİ SAYISI
    ctx.fillStyle = "#76A9FF";
    ctx.font = "bold 18px Arial";
    ctx.fillText(String(members.length), 48, y + 53);

    // AVATARLAR
    const shown = members.slice(0, maxAvatars);

    for (let i = 0; i < shown.length; i++) {
      const member = shown[i];

      try {
        const avatarUrl = member.displayAvatarURL({
          extension: "png",
          size: 128
        });

        const avatar = await loadImage(avatarUrl);
        const x = startX + i * spacing;

        ctx.save();
        ctx.beginPath();
        ctx.arc(
          x + avatarSize / 2,
          y + avatarSize / 2,
          avatarSize / 2,
          0,
          Math.PI * 2
        );
        ctx.closePath();
        ctx.clip();

        ctx.drawImage(avatar, x, y, avatarSize, avatarSize);
        ctx.restore();

      } catch (error) {
        console.error("Avatar yüklenemedi:", error);
      }
    }

    // FAZLA KİŞİ
    const remaining = members.length - maxAvatars;

    if (remaining > 0) {
      const x = startX + maxAvatars * spacing;

      ctx.fillStyle = "#19365F";
      ctx.beginPath();
      ctx.arc(
        x + 30,
        y + 31,
        30,
        0,
        Math.PI * 2
      );
      ctx.fill();

      ctx.fillStyle = "#FFFFFF";
      ctx.font = "bold 19px Arial";
      ctx.textAlign = "center";
      ctx.fillText(`+${remaining}`, x + 30, y + 37);
      ctx.textAlign = "left";
    }
  }

  await drawRow(voiceMembers, "SESTEKİLER", 112);
  await drawRow(streamingMembers, "YAYINDAKİLER", 230);

  // SAAT
  const time = new Intl.DateTimeFormat("tr-TR", {
    timeZone: "Europe/Istanbul",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  }).format(new Date());

  ctx.fillStyle = "#8BA9D4";
  ctx.font = "17px Arial";
  ctx.textAlign = "right";
  ctx.fillText(time, 1050, 350);

  return canvas.toBuffer("image/png");
}

// KOMUTLAR
const commands = [
  new SlashCommandBuilder()
    .setName("ses-kanal")
    .setDescription("Botun bağlanacağı ses kanalını seç.")
    .addChannelOption(option =>
      option
        .setName("kanal")
        .setDescription("Ses kanalı")
        .addChannelTypes(ChannelType.GuildVoice)
        .setRequired(true)
    ),

  new SlashCommandBuilder()
    .setName("ayril")
    .setDescription("Botu ses kanalından çıkar."),

  new SlashCommandBuilder()
    .setName("durum")
    .setDescription("Botun ses bağlantısını göster."),

  new SlashCommandBuilder()
    .setName("partnertop")
    .setDescription("En çok partner yapanları göster."),

  new SlashCommandBuilder()
    .setName("partnertop-yenile")
    .setDescription("Partner geçmişini yeniden tara.")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),

  new SlashCommandBuilder()
    .setName("partnertop-sifirla")
    .setDescription("Tüm partner puanlarını sıfırla.")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),

  new SlashCommandBuilder()
    .setName("aktiflik")
    .setDescription("Anlık ses ve yayın durumunu gör.")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
];

// KOMUTLARI KAYDET
async function registerCommands() {
  const rest = new REST({ version: "10" }).setToken(TOKEN);

  const result = await rest.put(
    Routes.applicationGuildCommands(client.user.id, GUILD_ID),
    {
      body: commands.map(command => command.toJSON())
    }
  );

  console.log(
    "Discord'a kaydedilen komutlar:",
    result.map(command => command.name).join(", ")
  );
}

// BOT HAZIR
client.once("clientReady", async () => {
  console.log(`${client.user.tag} aktif!`);

  try {
    await registerCommands();

    const guild = await client.guilds.fetch(GUILD_ID);

    await syncPartnerHistory(guild);

    const savedChannel = data.savedChannels[guild.id];

    if (savedChannel) {
      await connectVoice(guild, savedChannel);
    }
  } catch (error) {
    console.error("Başlangıç hatası:", error);
  }
});

// YENİ PARTNER MESAJI
client.on("messageCreate", message => {
  if (message.guildId !== GUILD_ID) return;
  addPartner(message);
});

// MESAJ SİLİNİRSE
client.on("messageDelete", message => {
  if (message.channelId !== PARTNER_CHANNEL_ID) return;
  removePartner(message.id);
});

// TOPLU MESAJ SİLİNİRSE
client.on("messageDeleteBulk", messages => {
  for (const message of messages.values()) {
    removePartner(message.id);
  }
});

// KOMUT İŞLEMLERİ
client.on("interactionCreate", async interaction => {
  if (!interaction.isChatInputCommand()) return;
  if (interaction.guildId !== GUILD_ID) return;

  const guild = interaction.guild;

  try {
    // SES KANALI
    if (interaction.commandName === "ses-kanal") {
      const channel = interaction.options.getChannel("kanal");

      data.savedChannels[guild.id] = channel.id;
      saveData();

      await interaction.reply({
        content: `Ses kanalı kaydedildi: ${channel}`,
        ephemeral: true
      });

      await connectVoice(guild, channel.id);
    }

    // AYRIL
    else if (interaction.commandName === "ayril") {
      const connection = getVoiceConnection(guild.id);

      if (!connection) {
        return interaction.reply({
          content: "Bot zaten ses kanalında değil.",
          ephemeral: true
        });
      }

      connection.destroy();
      delete data.savedChannels[guild.id];
      saveData();

      await interaction.reply("Ses kanalından ayrıldım.");
    }

    // DURUM
    else if (interaction.commandName === "durum") {
      const connection = getVoiceConnection(guild.id);

      await interaction.reply(
        connection
          ? "Bot ses kanalına bağlı."
          : "Bot şu anda ses kanalında değil."
      );
    }

    // PARTNER TOP
    else if (interaction.commandName === "partnertop") {
      const top = getPartnerTop();

      if (top.length === 0) {
        return interaction.reply("Henüz partner kaydı bulunmuyor.");
      }

      const lines = top.map(([userId, score], index) =>
        `**${index + 1}.** <@${userId}> — **${score} partner**`
      );

      await interaction.reply({
        content: `🏆 **PARTNER TOP 10**\n\n${lines.join("\n")}`,
        allowedMentions: { parse: [] }
      });
    }

    // PARTNER TOP YENİLE
    else if (interaction.commandName === "partnertop-yenile") {
      if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
        return interaction.reply({
          content: "Bu komut için Sunucuyu Yönet yetkin olmalı.",
          ephemeral: true
        });
      }

      await interaction.deferReply({ ephemeral: true });

      await syncPartnerHistory(guild);

      await interaction.editReply(
        "Partner geçmişi yeniden tarandı ve puanlar güncellendi."
      );
    }

    // PARTNER TOP SIFIRLA
    else if (interaction.commandName === "partnertop-sifirla") {
      if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
        return interaction.reply({
          content: "Bu komut için Sunucuyu Yönet yetkin olmalı.",
          ephemeral: true
        });
      }

      data.partnerMessages = {};
      saveData();

      await interaction.reply({
        content: "Tüm partner puanları sıfırlandı!",
        ephemeral: true
      });
    }

    // AKTİFLİK
    else if (interaction.commandName === "aktiflik") {
      if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
        return interaction.reply({
          content: "Bu komut için Sunucuyu Yönet yetkin olmalı.",
          ephemeral: true
        });
      }

      await interaction.deferReply({ ephemeral: true });

      try {
        const imageBuffer = await createActivityImage(guild);

        const attachment = new AttachmentBuilder(imageBuffer, {
          name: "killarney-aktiflik.png"
        });

        await interaction.channel.send({
          files: [attachment]
        });

        // Komut yanıtını sil; kanalda yalnızca fotoğraf kalsın.
        await interaction.deleteReply();

      } catch (error) {
        console.error("Aktiflik görseli hatası:", error);

        await interaction.editReply(
          "Aktiflik görseli oluşturulamadı. Konsol hatasını kontrol et."
        );
      }
    }

  } catch (error) {
    console.error("Komut hatası:", error);

    const response = {
      content: "Komut çalıştırılırken bir hata oluştu.",
      ephemeral: true
    };

    if (interaction.deferred || interaction.replied) {
      await interaction.followUp(response).catch(() => {});
    } else {
      await interaction.reply(response).catch(() => {});
    }
  }
});

// HATALAR
client.on("error", error => {
  console.error("Discord istemci hatası:", error);
});

process.on("unhandledRejection", error => {
  console.error("İşlenmeyen hata:", error);
});

// GİRİŞ
client.login(TOKEN);
