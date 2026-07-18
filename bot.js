/**
 * Ticket welcome bot for Discord (works alongside Ticket Tool)
 *
 * Flow:
 *   1. Ticket Tool creates a ticket channel.
 *   2. This bot detects that new channel (in the configured category) and posts
 *      an embed with 4 buttons: Ask a question / Connect with partnered broker
 *      or prop firm / Need guidance / Something else.
 *   3. When a button is clicked, the bot routes accordingly (pings a role,
 *      shows info, or opens a short form).
 *
 * Requires an always-on host (Railway / Fly.io / VPS). See README.
 *
 * Config comes from environment variables (see .env.example):
 *   DISCORD_TOKEN        (required) bot token
 *   TICKET_CATEGORY_IDS  (required) comma-separated category ID(s) Ticket Tool creates tickets in
 *   STAFF_ROLE_ID        role pinged for questions / "something else"
 *   BROKER_ROLE_ID       role pinged for broker/prop-firm requests
 *   BROKER_INFO_URL      link shown in the broker response
 *   GUIDANCE_URL         link shown in the guidance response
 */

const {
  Client, GatewayIntentBits, Events, ChannelType,
  EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle,
  ModalBuilder, TextInputBuilder, TextInputStyle,
} = require("discord.js");

// -- Config --------------------------------------------------------
const TOKEN = process.env.DISCORD_TOKEN;
const CATEGORY_IDS = (process.env.TICKET_CATEGORY_IDS || "").split(",").map(function (s) { return s.trim(); }).filter(Boolean);
const STAFF_ROLE_ID = process.env.STAFF_ROLE_ID || "";
const BROKER_ROLE_ID = process.env.BROKER_ROLE_ID || "";
const BROKER_INFO_URL = process.env.BROKER_INFO_URL || "";
const GUIDANCE_URL = process.env.GUIDANCE_URL || "";

const roleMention = function (id) { return id ? ("<@&" + id + ">") : "our team"; };

if (!TOKEN) { console.error("DISCORD_TOKEN is required."); process.exit(1); }
if (!CATEGORY_IDS.length) console.warn("No TICKET_CATEGORY_IDS set - the bot will post in ALL new text channels. Set this!");

// Guilds intent is enough for channelCreate + button interactions (no privileged intents needed).
const client = new Client({ intents: [GatewayIntentBits.Guilds] });

// -- The welcome menu ----------------------------------------------
function welcomeMessage() {
  const embed = new EmbedBuilder()
    .setColor(0x1e63ff)
    .setTitle("Welcome - how can we help?")
    .setDescription(
      "Thanks for opening a ticket! Pick the option that fits best and we'll take it from there:\n\n" +
      ":grey_question: **Ask a question** - general questions\n" +
      ":handshake: **Connect with our partnered broker / prop firm**\n" +
      ":compass: **Need guidance** - getting started / next steps\n" +
      ":pencil2: **Something else** - tell us in your own words"
    );

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId("tk_question").setLabel("Ask a question").setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId("tk_broker").setLabel("Broker / Prop firm").setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId("tk_guidance").setLabel("Need guidance").setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId("tk_other").setLabel("Something else").setStyle(ButtonStyle.Secondary)
  );

  return { embeds: [embed], components: [row] };
}

// -- Detect a newly-opened ticket channel --------------------------
client.on(Events.ChannelCreate, async function (channel) {
  try {
    if (channel.type !== ChannelType.GuildText) return;
    if (CATEGORY_IDS.length && !CATEGORY_IDS.includes(channel.parentId)) return;

    // Give Ticket Tool a moment to post its own opening message first.
    await new Promise(function (r) { setTimeout(r, 2500); });
    await channel.send(welcomeMessage());
    console.log("Posted welcome menu in #" + channel.name + " (" + channel.id + ")");
  } catch (err) {
    console.error("channelCreate handler error:", err.message);
  }
});

// -- Handle button clicks (and the "something else" form) ----------
client.on(Events.InteractionCreate, async function (interaction) {
  try {
    if (interaction.isButton()) {
      switch (interaction.customId) {
        case "tk_question":
          await interaction.reply({
            content: "Thanks! A member of " + roleMention(STAFF_ROLE_ID) + " will answer your question shortly. " +
                     "Go ahead and type your question here so they have the details.",
          });
          break;

        case "tk_broker":
          await interaction.reply({
            content: "Great - connecting you with our partnered broker / prop firm. " +
                     roleMention(BROKER_ROLE_ID) + " will reach out in this ticket." +
                     (BROKER_INFO_URL ? ("\n\nIn the meantime, here's the info: " + BROKER_INFO_URL) : ""),
          });
          break;

        case "tk_guidance":
          await interaction.reply({
            content: "Happy to guide you." +
                     (GUIDANCE_URL ? (" Start here: " + GUIDANCE_URL + "\n\n") : " ") +
                     "Tell us where you are in the process and " + roleMention(STAFF_ROLE_ID) + " will point you the right way.",
          });
          break;

        case "tk_other": {
          // Open a short form so the user can describe their request.
          const modal = new ModalBuilder().setCustomId("tk_other_modal").setTitle("How can we help?");
          const input = new TextInputBuilder()
            .setCustomId("tk_other_text")
            .setLabel("Tell us what you need")
            .setStyle(TextInputStyle.Paragraph)
            .setPlaceholder("Describe your request...")
            .setRequired(true)
            .setMaxLength(1000);
          modal.addComponents(new ActionRowBuilder().addComponents(input));
          await interaction.showModal(modal);
          break;
        }
      }
      return;
    }

    if (interaction.isModalSubmit() && interaction.customId === "tk_other_modal") {
      const text = interaction.fields.getTextInputValue("tk_other_text");
      await interaction.reply({
        content: "Got it - thank you! " + roleMention(STAFF_ROLE_ID) + " will follow up.\n\n> " + text.replace(/\n/g, "\n> "),
      });
      return;
    }
  } catch (err) {
    console.error("interaction handler error:", err.message);
    if (interaction.isRepliable && interaction.isRepliable() && !interaction.replied) {
      interaction.reply({ content: "Something went wrong - a team member will help you shortly.", ephemeral: true }).catch(function () {});
    }
  }
});

client.once(Events.ClientReady, function (c) { console.log("Logged in as " + c.user.tag + ". Watching for new tickets."); });
client.login(TOKEN);
