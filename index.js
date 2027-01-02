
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
  MessageFlags,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle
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

  data.partnerMessages[message.id] = {
    userId: message.author.id,
    username: message.member?.displayName || message.author.username
  };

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

  for (const entry of Object.values(data.partnerMessages)) {
    const userId = typeof entry === "string"
      ? entry
      : entry.userId;

    if (!userId) continue;

    if (!scores[userId]) {
      scores[userId] = {
        score: 0,
        username: null
      };
    }

    if (typeof entry === "object" && entry.username) {
      scores[userId].username = entry.username;
    }

    scores[userId].score++;
  }

  return Object.entries(scores)
    .sort((a, b) => b[1].score - a[1].score);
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
    scanned[message.id] = {
      userId: message.author.id,
      username: message.member?.displayName || message.author.username
    };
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

// GÜNCEL SAAT
function getCurrentTime() {
  return new Intl.DateTimeFormat("tr-TR", {
    timeZone: "Europe/Istanbul",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  }).format(new Date());
}

// GRİ SES SİMGESİ
function drawSpeakerIcon(ctx, x, y) {
  ctx.save();

  ctx.strokeStyle = "#77818F";
  ctx.fillStyle = "#77818F";
  ctx.lineWidth = 2;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  ctx.beginPath();
  ctx.moveTo(x, y + 7);
  ctx.lineTo(x + 5, y + 7);
  ctx.lineTo(x + 12, y + 2);
  ctx.lineTo(x + 12, y + 20);
  ctx.lineTo(x + 5, y + 15);
  ctx.lineTo(x, y + 15);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.arc(x + 11, y + 11, 8, -0.85, 0.85);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(x + 11, y + 11, 13, -0.75, 0.75);
  ctx.stroke();

  ctx.restore();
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

  // TASARIM AYARLARI
  const width = 760;
  const avatarSize = 50;
  const columns = 12;

  // Avatarlar yatayda hafif iç içe
  const gapX = -6;
  const gapY = 0;

  // İlk avatarın konumu
  const startX = 90;
  const startY = 124;

  const rows = Math.max(1, Math.ceil(members.length / columns));

  // Fotoğraftaki gibi yükseklik
  const height = 248 + (rows - 1) * 42;

  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d");

  // KOYU TURKUAZ ARKA PLAN
  ctx.fillStyle = "#102127";
  ctx.fillRect(0, 0, width, height);

  // DIŞ ÇERÇEVE
  ctx.strokeStyle = "#294047";
  ctx.lineWidth = 2;
  roundedRect(ctx, 1, 1, width - 2, height - 2, 20);
  ctx.stroke();

  // BAŞLIK
  ctx.fillStyle = "#FFFFFF";
  ctx.font = "bold 38px Arial";
  ctx.textAlign = "left";
  ctx.fillText("Aktiflik:", 38, 67);

  // KİŞİ SAYISI ROZETİ
  const badgeX = 575;
  const badgeY = 28;
  const badgeW = 149;
  const badgeH = 49;

  ctx.fillStyle = "#172D36";
  roundedRect(ctx, badgeX, badgeY, badgeW, badgeH, 24);
  ctx.fill();

  ctx.strokeStyle = "#31515D";
  ctx.lineWidth = 2;
  roundedRect(ctx, badgeX, badgeY, badgeW, badgeH, 24);
  ctx.stroke();

  // YEŞİL NOKTA
  ctx.fillStyle = "#20C875";
  ctx.beginPath();
  ctx.arc(badgeX + 24, badgeY + 24, 6, 0, Math.PI * 2);
  ctx.fill();

  // KİŞİ SAYISI
  ctx.fillStyle = "#FFFFFF";
  ctx.font = "bold 23px Arial";
  ctx.textAlign = "left";
  ctx.fillText(String(members.length), badgeX + 40, badgeY + 32);

  // SESTE YAZISI
  ctx.fillStyle = "#83B5FF";
  ctx.font = "bold 15px Arial";
  ctx.fillText("Seste", badgeX + 77, badgeY + 31);

  // AYIRICI ÇİZGİ
  ctx.strokeStyle = "#293B42";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(38, 98);
  ctx.lineTo(722, 98);
  ctx.stroke();

  // SADECE İLK SATIRDA SES SİMGESİ
  if (members.length > 0) {
    const firstRowY = startY + (avatarSize - 24) / 2;
    drawSpeakerIcon(ctx, 44, firstRowY);
  }

  // PROFİL FOTOĞRAFLARI
  for (let i = 0; i < members.length; i++) {
    const member = members[i];

    const column = i % columns;
    const row = Math.floor(i / columns);

    // Bütün satırlar aynı X hizasından başlar
    const x = startX + column * (avatarSize + gapX);
    const y = startY + row * (avatarSize + gapY);

    try {
      const avatarUrl = member.displayAvatarURL({
        extension: "png",
        size: 128
      });

      const avatar = await loadImage(avatarUrl);

      // DIŞ HALKA
      ctx.fillStyle = "#34464B";
      ctx.beginPath();
      ctx.arc(
        x + avatarSize / 2,
        y + avatarSize / 2,
        avatarSize / 2 + 1.5,
        0,
        Math.PI * 2
      );
      ctx.fill();

      // DAİRESEL AVATAR
      ctx.save();

      ctx.beginPath();
      ctx.arc(
        x + avatarSize / 2,
        y + avatarSize / 2,
        avatarSize / 2,
        0,
        Math.PI * 2
      );

      ctx.clip();
      ctx.drawImage(avatar, x, y, avatarSize, avatarSize);

      ctx.restore();

    } catch (error) {
      console.error("Avatar yüklenemedi:", error);
    }
  }

  // SAĞ ALT SAAT
  ctx.fillStyle = "#91A2BC";
  ctx.font = "15px Arial";
  ctx.textAlign = "right";
  ctx.fillText(`Saat: ${getCurrentTime()}`, 722, height - 18);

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
  await interaction.deferReply();

  const guild = interaction.guild;
  const top = getPartnerTop();

  const perPage = 10;
  const totalPages = Math.max(1, Math.ceil(top.length / perPage));
  let page = 0;

  async function createPage(currentPage) {
    const start = currentPage * perPage;
    const users = top.slice(start, start + perPage);

    const lines = await Promise.all(
      users.map(async ([userId, info], index) => {
        let username = info.username;

        const member = await guild.members.fetch(userId).catch(() => null);

        if (member) {
          username = member.displayName;
        } else {
          const user = await client.users.fetch(userId).catch(() => null);
          if (user) username = user.username;
        }

        username = username || `Kullanıcı (${userId})`;

        return `**${start + index + 1}.** ${username} — **${info.score} partner**`;
      })
    );

    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId("partner_prev")
        .setLabel("Önceki Sayfa")
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(currentPage === 0),

      new ButtonBuilder()
        .setCustomId("partner_next")
        .setLabel("Sonraki Sayfa")
        .setStyle(ButtonStyle.Primary)
        .setDisabled(currentPage >= totalPages - 1)
    );

    return {
      content:
        `🏆 **PARTNER LİDER TABLOSU**\n` +
        `📄 Sayfa **${currentPage + 1}/${totalPages}**\n\n` +
        (lines.length ? lines.join("\n") : "Henüz partner kaydı yok."),
      components: top.length > perPage ? [row] : [],
      allowedMentions: { parse: [] }
    };
  }

  await interaction.editReply(await createPage(page));

  const message = await interaction.fetchReply();

  const collector = message.createMessageComponentCollector({
    time: 10 * 60 * 1000
  });

  collector.on("collect", async button => {
    if (button.user.id !== interaction.user.id) {
      return button.reply({
        content: "Bu butonları yalnızca komutu kullanan kişi kullanabilir.",
        flags: MessageFlags.Ephemeral
      });
    }

    if (button.customId === "partner_next") page++;
    if (button.customId === "partner_prev") page--;

    await button.update(await createPage(page));
  });

  collector.on("end", async () => {
    await interaction.editReply({ components: [] }).catch(() => {});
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
