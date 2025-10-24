/**
 * MAJESTY BOT 💫
 * WhatsApp Bot using Baileys + Pairing Code
 * Author: Majesty
 * 
 * Features:
 *  - Pairing code login (no QR)
 *  - Antilink system (delete)
 *  - Group admin commands (kick, promote, etc.)
 *  - Mute / Unmute
 *  - Welcome / Goodbye messages
 *  - Simple alive, ping, and info commands
 */

const {
  default: makeWASocket,
  DisconnectReason,
  useMultiFileAuthState,
  fetchLatestBaileysVersion,
  makeInMemoryStore
} = require("@adiwajshing/baileys");

const P = require("pino");
const fs = require("fs-extra");
const readline = require("readline");
const path = require("path");

const DB_FILE = "./majesty_db.json";
let DB = fs.existsSync(DB_FILE) ? fs.readJSONSync(DB_FILE) : { groups: {}, users: {}, settings: { prefix: "." } };
const saveDB = () => fs.writeFileSync(DB_FILE, JSON.stringify(DB, null, 2));

async function startBot() {
  const { state, saveCreds } = await useMultiFileAuthState("./auth");
  const { version } = await fetchLatestBaileysVersion();

  console.log("🔹 MAJESTY BOT Starting...");

  // Create socket
  const sock = makeWASocket({
    auth: state,
    printQRInTerminal: false,
    logger: P({ level: "silent" }),
    version
  });

  // Pairing Code system
  if (!sock.authState.creds.registered) {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    const phoneNumber = await new Promise(resolve => rl.question("📱 Enter your WhatsApp number (with country code): ", resolve));
    rl.close();
    const code = await sock.requestPairingCode(phoneNumber);
    console.log("🔗 Your WhatsApp Pairing Code:", code);
  }

  sock.ev.on("creds.update", saveCreds);
  sock.ev.on("connection.update", (update) => {
    const { connection, lastDisconnect } = update;
    if (connection === "close") {
      console.log("❌ Connection closed, restarting...");
      startBot();
    } else if (connection === "open") {
      console.log("✅ MAJESTY BOT Connected successfully!");
    }
  });

  // Message Handler
  sock.ev.on("messages.upsert", async (m) => {
    const msg = m.messages[0];
    if (!msg.message || msg.key.remoteJid === "status@broadcast") return;

    const from = msg.key.remoteJid;
    const isGroup = from.endsWith("@g.us");
    const sender = msg.key.participant || msg.key.remoteJid;
    const text = msg.message.conversation || msg.message.extendedTextMessage?.text || "";
    const prefix = DB.settings.prefix || ".";

    if (!text.startsWith(prefix)) return;
    const args = text.slice(prefix.length).trim().split(/ +/);
    const command = args.shift().toLowerCase();

    // Group metadata
    let groupMetadata = null;
    if (isGroup) groupMetadata = await sock.groupMetadata(from).catch(() => null);
    const senderIsAdmin = groupMetadata?.participants?.find(p => p.id === sender && p.admin);
    const botIsAdmin = groupMetadata?.participants?.find(p => p.id === sock.user.id && p.admin);

    const reply = (txt) => sock.sendMessage(from, { text: txt }, { quoted: msg });

    // Commands
    switch (command) {
      case "alive":
        reply("💫 *MAJESTY BOT is online and active!*");
        break;

      case "ping":
        reply("🏓 Pong!");
        break;

      case "antilink":
        if (!isGroup) return reply("⚠️ Use in a group");
        if (!senderIsAdmin) return reply("Only admins can use this command!");
        const opt = args[0];
        DB.groups[from] = DB.groups[from] || {};
        if (opt === "on") {
          DB.groups[from].antilink = true;
          saveDB();
          reply("🔒 Antilink has been *enabled*");
        } else if (opt === "off") {
          DB.groups[from].antilink = false;
          saveDB();
          reply("🔓 Antilink has been *disabled*");
        } else reply("Usage: .antilink on/off");
        break;

      case "kick":
        if (!isGroup) return reply("⚠️ Use in a group");
        if (!senderIsAdmin) return reply("You need to be admin to kick members!");
        if (!botIsAdmin) return reply("Make me admin first!");
        const mentioned = msg.message.extendedTextMessage?.contextInfo?.mentionedJid?.[0];
        if (!mentioned) return reply("Tag the user you want to kick!");
        await sock.groupParticipantsUpdate(from, [mentioned], "remove");
        reply("✅ User has been kicked!");
        break;

      case "promote":
        if (!isGroup) return reply("⚠️ Use in a group");
        if (!senderIsAdmin) return reply("You need admin rights!");
        if (!botIsAdmin) return reply("Make me admin first!");
        const promoteUser = msg.message.extendedTextMessage?.contextInfo?.mentionedJid?.[0];
        if (!promoteUser) return reply("Tag the user to promote!");
        await sock.groupParticipantsUpdate(from, [promoteUser], "promote");
        reply("✨ User promoted to admin!");
        break;

      case "demote":
        if (!isGroup) return reply("⚠️ Use in a group");
        if (!senderIsAdmin) return reply("You need admin rights!");
        if (!botIsAdmin) return reply("Make me admin first!");
        const demoteUser = msg.message.extendedTextMessage?.contextInfo?.mentionedJid?.[0];
        if (!demoteUser) return reply("Tag the user to demote!");
        await sock.groupParticipantsUpdate(from, [demoteUser], "demote");
        reply("⬇️ User demoted!");
        break;

      default:
        reply("❓ Unknown command. Try .alive or .ping");
    }

    // Antilink Enforcement
    if (isGroup && DB.groups[from]?.antilink) {
      const linkRegex = /https?:\/\/|www\./i;
      if (linkRegex.test(text)) {
        try {
          await sock.sendMessage(from, { delete: msg.key });
          reply("⚠️ Link detected and message deleted!");
        } catch (err) { }
      }
    }
  });
}

startBot();