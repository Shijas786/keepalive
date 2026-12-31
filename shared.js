export const kinds = ["Infrastructure", "AI & ML", "Developer tools", "Apps"];
export const categories = ["Hosting", "Database", "AI & APIs", "Other"];
export const money = (cents) =>
  "$" +
  (cents / 100).toLocaleString("en-US", {
    minimumFractionDigits: cents % 100 ? 2 : 0,
    maximumFractionDigits: 2,
  });
export const days = (balance, monthly) => Math.floor((balance * 30) / monthly);
export const emergency = (project) => project.days < 7;
export function runwayDate(remaining, today = new Date()) {
  const end = new Date(today);
  end.setDate(end.getDate() + remaining);
  return Number.isFinite(end.getTime()) ? end : null;
}
export function coverage(amount, monthly) {
  const count = days(amount, monthly);
  if (!count) return "less than a day";
  return count === 1 ? "1 day" : `${count.toLocaleString("en-US")} days`;
}
export const calcFees = (cents, issue) =>
  Math.round(cents * 0.038) + 10 + (issue ? 1005 : 0);
export const repoPattern =
  /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,38})\/[a-zA-Z0-9_][A-Za-z0-9_.-]{0,99}$/;
export const examples = [
  [
    "relay",
    "RelayKit",
    "relay-labs/relaykit",
    0,
    "Open-source RPC gateway for fast, reliable access to the Solana network.",
    [60, 35, 25, 0],
    28,
    18,
    0,
  ],
  [
    "quill",
    "Quill AI",
    "quill-ai/quill",
    1,
    "A local-first AI writing assistant that lives inside your favorite editor.",
    [20, 10, 30, 0],
    92,
    42,
    1,
  ],
  [
    "forge",
    "DevForge",
    "devforge-dev/forge",
    2,
    "Preview deployments for every pull request, built for small teams.",
    [90, 40, 0, 20],
    85,
    29,
    2,
  ],
  [
    "pulse",
    "Pulseboard",
    "pulse-labs/pulseboard",
    3,
    "Lightweight uptime checks and public status pages for indie projects.",
    [20, 10, 0, 0],
    4,
    11,
    3,
  ],
  [
    "atlas",
    "AtlasDB",
    "atlas-dev/atlasdb",
    0,
    "A distributed vector database for search and retrieval at the edge.",
    [50, 90, 10, 0],
    275,
    63,
    4,
  ],
  [
    "pixel",
    "Pixelpress",
    "pixelpress/studio",
    2,
    "A browser-based toolkit for building and exporting pixel art sprites.",
    [30, 10, 0, 5],
    30,
    17,
    5,
  ],
  [
    "orbit",
    "Orbit Chat",
    "orbit-tools/chat",
    3,
    "Real-time, self-hosted chat for open-source communities.",
    [35, 15, 0, 10],
    14,
    26,
    6,
  ],
  [
    "lens",
    "Lens OCR",
    "openlens/ocr",
    1,
    "Extract tables and text from scanned documents with a simple API.",
    [25, 15, 60, 0],
    180,
    38,
    7,
  ],
  [
    "stream",
    "Streamline",
    "stream-kit/cli",
    2,
    "A terminal dashboard for collecting and exploring application logs.",
    [40, 10, 0, 0],
    22,
    14,
    8,
  ],
];
