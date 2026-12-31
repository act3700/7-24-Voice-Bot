
const {
  Client,
  GatewayIntentBits,
  SlashCommandBuilder,
  ChannelType,
  REST,
  Routes,
  PermissionFlagsBits,
  Partials,
  AttachmentBuilder,
  MessageFlags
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

  try {
    const channel = await guild.channels.fetch(PARTNER_CHANNEL_ID);

    if (!channel || channel.type !== ChannelType.GuildText) {
      console.error("Partner kanalı bulunamadı!");
      return;
    }

    let lastId;
    const scanned = {};
    let total = 0;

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

// YUVARLATILMIŞ KÖŞE
function roundedRect(ctx, x, y, width, height, radius) {
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, radius);
}

// SAAT ARALIĞI
function getTimeRange() {
  const now = new Date();

  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Istanbul",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  }).formatToParts(now);

  const hour = Number(parts.find(p => p.type === "hour").value);
  const minute = Number(parts.find(p => p.type === "minute").value);

  const startMinute = Math.floor(minute / 30) * 30;

  let startHour = hour;
  let endHour = hour;
  let endMinute = startMinute + 30;

  if (endMinute >= 60) {
    endMinute = 0;
    endHour = (hour + 1) % 24;
  }

  const format = (h, m) =>
    `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;

  return `Saat: ${format(startHour, startMinute)} - ${format(endHour, endMinute)}`;
}

// AKTİFLİK GÖRSELİ
async function createActivityImage(guild) {
  const members = [];

  for (const voiceState of guild.voiceStates.cache.values()) {
    if (!voiceState.channelId) continue;
    if (!voiceState.member) continue;
    if (voiceState.member.user.bot) continue;

    members.push(voiceState.member);
  }

  const width = 760;
  const height = 248;

  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d");

  // ARKA PLAN
  ctx.fillStyle = "#111722";
  ctx.fillRect(0, 0, width, height);

  // DIŞ ÇERÇEVE
  ctx.strokeStyle = "#293344";
  ctx.lineWidth = 2;
  roundedRect(ctx, 1, 1, width - 2, height - 2, 20);
  ctx.stroke();

  // BAŞLIK
  ctx.fillStyle = "#FFFFFF";
  ctx.font = "bold 38px Arial";
  ctx.textAlign = "left";
  ctx.fillText("𝑲𝒊𝒍𝒍𝒂𝒓𝒏𝒆𝒚 #1.3K", 38, 66);

  // TOPLAM KİŞİ ROZETİ
  const badgeX = 575;
  const badgeY = 28;
  const badgeW = 148;
  const badgeH = 49;

  ctx.fillStyle = "#172436";
  roundedRect(ctx, badgeX, badgeY, badgeW, badgeH, 24);
  ctx.fill();

  ctx.strokeStyle = "#304B6D";
  ctx.lineWidth = 2;
  roundedRect(ctx, badgeX, badgeY, badgeW, badgeH, 24);
  ctx.stroke();

  // YEŞİL NOKTA
  ctx.fillStyle = "#20C875";
  ctx.beginPath();
  ctx.arc(badgeX + 23, badgeY + 24, 6, 0, Math.PI * 2);
  ctx.fill();

  // KİŞİ SAYISI
  ctx.fillStyle = "#FFFFFF";
  ctx.font = "bold 24px Arial";
  ctx.textAlign = "left";
  ctx.fillText(String(members.length), badgeX + 39, badgeY + 32);

  ctx.fillStyle = "#83B5FF";
  ctx.font = "bold 16px Arial";
  ctx.fillText("Seste", badgeX + 77, badgeY + 31);

  // AYIRICI ÇİZGİ
  ctx.strokeStyle = "#252F40";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(38, 98);
  ctx.lineTo(722, 98);
  ctx.stroke();

  // SES İKONU
  ctx.fillStyle = "#778396";
  ctx.beginPath();
  ctx.moveTo(44, 139);
  ctx.lineTo(53, 139);
  ctx.lineTo(66, 128);
  ctx.lineTo(66, 166);
  ctx.lineTo(53, 155);
  ctx.lineTo(44, 155);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = "#778396";
  ctx.lineWidth = 3;

  ctx.beginPath();
  ctx.arc(64, 147, 15, -0.8, 0.8);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(64, 147, 23, -0.65, 0.65);
  ctx.stroke();

  // PROFİL FOTOĞRAFLARI
  const avatarSize = 51;
  const overlap = 14;
  const startX = 91;
  const avatarY = 123;
  const maxAvatars = 14;
  const shown = members.slice(0, maxAvatars);

  for (let i = 0; i < shown.length; i++) {
    const member = shown[i];

    const x = startX + i * (avatarSize - overlap);

    try {
      const avatarUrl = member.displayAvatarURL({
        extension: "png",
        size: 128
      });

      const avatar = await loadImage(avatarUrl);

      // HAFİF DIŞ ÇERÇEVE
      ctx.fillStyle = "#303B4D";
      ctx.beginPath();
      ctx.arc(
        x + avatarSize / 2,
        avatarY + avatarSize / 2,
        avatarSize / 2 + 2,
        0,
        Math.PI * 2
      );
      ctx.fill();

      // DAİRESEL AVATAR
      ctx.save();
      ctx.beginPath();
      ctx.arc(
        x + avatarSize / 2,
        avatarY + avatarSize / 2,
        avatarSize / 2,
        0,
        Math.PI * 2
      );
      ctx.clip();

      ctx.drawImage(avatar, x, avatarY, avatarSize, avatarSize);
      ctx.restore();

    } catch (error) {
      console.error("Avatar yüklenemedi:", error);
    }
  }

  // FAZLA KİŞİLER +N
  const remaining = members.length - maxAvatars;

  if (remaining > 0) {
    const x = startX + maxAvatars * (avatarSize - overlap);

    ctx.fillStyle = "#263750";
    ctx.beginPath();
    ctx.arc(
      x + avatarSize / 2,
      avatarY + avatarSize / 2,
      avatarSize / 2,
      0,
      Math.PI * 2
    );
    ctx.fill();

    ctx.strokeStyle = "#526987";
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = "#FFFFFF";
    ctx.font = "bold 17px Arial";
    ctx.textAlign = "center";
    ctx.fillText(
      `+${remaining}`,
      x + avatarSize / 2,
      avatarY + 30
    );
  }

  // SAAT
  ctx.fillStyle = "#91A2BC";
  ctx.font = "15px Arial";
  ctx.textAlign = "right";
  ctx.fillText(getTimeRange(), 721, 229);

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
    .setDescription("Sunucunun anlık ses aktifliğini göster.")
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
        flags: MessageFlags.Ephemeral
      });

      await connectVoice(guild, channel.id);
    }

    // AYRIL
    else if (interaction.commandName === "ayril") {
      const connection = getVoiceConnection(guild.id);

      if (!connection) {
        return interaction.reply({
          content: "Bot zaten ses kanalında değil.",
          flags: MessageFlags.Ephemeral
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
          flags: MessageFlags.Ephemeral
        });
      }

      await interaction.deferReply({
        flags: MessageFlags.Ephemeral
      });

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
          flags: MessageFlags.Ephemeral
        });
      }

      data.partnerMessages = {};
      saveData();

      await interaction.reply({
        content: "Tüm partner puanları sıfırlandı!",
        flags: MessageFlags.Ephemeral
      });
    }

    // AKTİFLİK
    else if (interaction.commandName === "aktiflik") {
      if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
        return interaction.reply({
          content: "Bu komut için Sunucuyu Yönet yetkin olmalı.",
          flags: MessageFlags.Ephemeral
        });
      }

      try {
        const imageBuffer = await createActivityImage(guild);

        const attachment = new AttachmentBuilder(imageBuffer, {
          name: "killarney-aktiflik.png"
        });

        // Görsel doğrudan komut yanıtı olarak gönderilir.
        // Böylece interaction.channel.send kaynaklı Missing Access hatası önlenir.
        await interaction.reply({
          files: [attachment]
        });

      } catch (error) {
        console.error("Aktiflik görseli hatası:", error);

        const errorMessage = {
          content: "Aktiflik görseli oluşturulamadı. Konsol hatasını kontrol et.",
          flags: MessageFlags.Ephemeral
        };

        if (interaction.deferred || interaction.replied) {
          await interaction.followUp(errorMessage).catch(() => {});
        } else {
          await interaction.reply(errorMessage).catch(() => {});
        }
      }
    }

  } catch (error) {
    console.error("Komut hatası:", error);

    const response = {
      content: "Komut çalıştırılırken bir hata oluştu.",
      flags: MessageFlags.Ephemeral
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
