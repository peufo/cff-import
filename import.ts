import { google } from "googleapis";
import fs from "fs";
import readline from "readline";
import { writeFile } from "fs/promises";

const SCOPES = ["https://www.googleapis.com/auth/gmail.readonly"];
const TOKEN_PATH = "./token.json";
const before = process.argv[1] || "2025/12/1";
const after = process.argv[2] || "2025/10/1";

authorize().then(listMessages).catch(console.error);

async function authorize() {
  const credentials = JSON.parse(fs.readFileSync("credentials.json", "utf-8"));
  const { client_secret, client_id, redirect_uris } = credentials.installed;
  const oAuth2Client = new google.auth.OAuth2(
    client_id,
    client_secret,
    redirect_uris[0]
  );

  // Vérifie si un token existe déjà
  if (fs.existsSync(TOKEN_PATH)) {
    const token = JSON.parse(fs.readFileSync(TOKEN_PATH, "utf-8"));
    oAuth2Client.setCredentials(token);
    return oAuth2Client;
  }

  // Sinon, on génère un nouveau lien d’authentification
  const authUrl = oAuth2Client.generateAuthUrl({
    access_type: "offline",
    scope: SCOPES,
  });

  console.log("Signin here -> ", authUrl);

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  const code: string = await new Promise((resolve) =>
    rl.question("Enter the code -> ", resolve)
  );
  rl.close();

  const { tokens } = await oAuth2Client.getToken(code);
  oAuth2Client.setCredentials(tokens);
  fs.writeFileSync(TOKEN_PATH, JSON.stringify(tokens));
  return oAuth2Client;
}

async function listMessages(auth: any) {
  const gmail = google.gmail({ version: "v1", auth });

  const res = await gmail.users.messages.list({
    userId: "me",
    maxResults: 200,
    //q: `from:sbbclient@order.info.sbb.ch before:${before} after:${after}`,
    q: `from:sbbclient@order.info.sbb.ch after:${after}`,
  });

  const messages = res.data.messages || [];
  const tickets: Ticket[] = [];
  for (const msg of messages) {
    const fullMsg = await gmail.users.messages.get({
      userId: "me",
      id: msg.id!,
    });

    const contentEncoded =
      fullMsg.data.payload?.parts?.[0].parts?.[0].body?.data;
    if (!contentEncoded) {
      console.error("no content");
      return;
    }
    const content = decodeBase64Url(contentEncoded);

    const ticket = parseTicket(content);
    tickets.push(ticket);
  }

  const output = tickets
    .map((t) => [t.id, t.date, t.price, t.tarif, t.route].join("\t"))
    .join("\n");
  await writeFile("./tickets.csv", output);
}

type Ticket = {
  id: string;
  date: string;
  route: string;
  tarif: string;
  price: string;
};

function parseTicket(content: string): Ticket {
  const lines = content.split("\r\n");
  const lineRoute = lines.indexOf("Billet de parcours") + 1;
  const linePrice = lines.findIndex((l) => l.startsWith("CHF "));
  const lineDate = lines.indexOf("Vendu:") + 1;
  const lineId = lines.indexOf("Ticket-ID:") + 1;

  return {
    id: lines[lineId],
    date: lines[lineDate],
    price: lines[linePrice].replace("CHF ", "").replace(".", ","),
    tarif: lines[linePrice - 1],
    route: lines.slice(lineRoute, linePrice - 1).join(" -> "),
  };
}

function decodeBase64Url(data?: string): string {
  if (!data) return "";
  const buff = Buffer.from(data, "base64");
  return buff.toString("utf-8");
}
