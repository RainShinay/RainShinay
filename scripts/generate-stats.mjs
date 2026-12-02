import fs from "node:fs";

const LOGIN = "RainShinay";
const token = process.env.GITHUB_TOKEN;
if (!token) {
  console.error("GITHUB_TOKEN is required");
  process.exit(1);
}

const query = [
  "query($login: String!) {",
  "  user(login: $login) {",
  "    contributionsCollection {",
  "      contributionCalendar {",
  "        totalContributions",
  "        weeks { contributionDays { contributionCount date } }",
  "      }",
  "    }",
  "    repositories(first: 100, ownerAffiliations: OWNER, privacy: PUBLIC) {",
  "      nodes {",
  "        name",
  "        stargazerCount",
  "        languages(first: 10) { edges { size node { name } } }",
  "      }",
  "    }",
  "  }",
  "}"
].join("\n");

const response = await fetch("https://api.github.com/graphql", {
  method: "POST",
  headers: {
    Authorization: "Bearer " + token,
    "Content-Type": "application/json",
    "User-Agent": "rainshinay-profile-stats"
  },
  body: JSON.stringify({ query, variables: { login: LOGIN } })
});
if (!response.ok) throw new Error("GitHub GraphQL HTTP " + response.status);
const payload = await response.json();
if (payload.errors) throw new Error(payload.errors.map((error) => error.message).join("; "));
const user = payload.data.user;
const calendar = user.contributionsCollection.contributionCalendar;
const weeks = calendar.weeks;
const days = weeks.flatMap((week) => week.contributionDays);

const repos = user.repositories.nodes.filter((repo) => repo.name.toLowerCase() !== LOGIN.toLowerCase());
const stars = repos.reduce((sum, repo) => sum + repo.stargazerCount, 0);
const activeDays = days.filter((day) => day.contributionCount > 0).length;
const languages = new Map();
for (const repo of repos) {
  for (const edge of repo.languages.edges) {
    languages.set(edge.node.name, (languages.get(edge.node.name) || 0) + edge.size);
  }
}
const sortedLanguages = [...languages.entries()].sort((a, b) => b[1] - a[1]);
const totalBytes = sortedLanguages.reduce((sum, entry) => sum + entry[1], 0) || 1;
const top = sortedLanguages.slice(0, 4);
const shownBytes = top.reduce((sum, entry) => sum + entry[1], 0);
const otherBytes = Math.max(0, totalBytes - shownBytes);
const palette = ["#b8f36b", "#a8a1ff", "#f0b565", "#7ad9c8"];
const langRows = top.map((entry, index) => ({
  name: entry[0],
  percent: (entry[1] / totalBytes) * 100,
  color: palette[index]
}));
if (otherBytes > 0) {
  langRows.push({ name: "Other", percent: (otherBytes / totalBytes) * 100, color: "#4b584c" });
}

const esc = (value) => String(value)
  .replaceAll("&", "&amp;")
  .replaceAll("<", "&lt;")
  .replaceAll(">", "&gt;")
  .replaceAll('"', "&quot;");
const pad = (value) => String(value).padStart(2, "0");
const number = new Intl.NumberFormat("en-US").format;

const left = 84;
const step = 15;
const cell = 12;
const gridTop = 216;
const heatWidth = weeks.length * step;
const maxCount = Math.max(1, ...days.map((day) => day.contributionCount));
const tint = (count) => (count <= 0 ? "#141a14" : "#b8f36b");
const opacity = (count) => (count <= 0 ? "1" : Math.min(1, 0.3 + (count / maxCount) * 0.7).toFixed(2));

const monthNames = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const monthLabels = [];
let lastMonth = -1;
let lastLabelX = -100;
for (let index = 0; index < weeks.length; index += 1) {
  const date = weeks[index].contributionDays[0] && weeks[index].contributionDays[0].date;
  if (!date) continue;
  const month = Number(date.slice(5, 7)) - 1;
  const x = left + index * step;
  if (month !== lastMonth && x - lastLabelX > 34) {
    monthLabels.push({ x, text: monthNames[month] });
    lastMonth = month;
    lastLabelX = x;
  }
}

const heatCells = [];
for (let weekIndex = 0; weekIndex < weeks.length; weekIndex += 1) {
  const week = weeks[weekIndex];
  for (let dayIndex = 0; dayIndex < week.contributionDays.length; dayIndex += 1) {
    const day = week.contributionDays[dayIndex];
    const x = left + weekIndex * step;
    const y = gridTop + dayIndex * step;
    heatCells.push(
      '<rect x="' + x + '" y="' + y + '" width="' + cell + '" height="' + cell + '" rx="2.5" fill="' + tint(day.contributionCount) + '" fill-opacity="' + opacity(day.contributionCount) + '">' +
      "<title>" + esc(day.date) + " - " + day.contributionCount + " contributions</title></rect>"
    );
  }
}

const metrics = [
  ["PUBLIC REPOS", pad(repos.length), "projects outside this profile"],
  ["STARS", pad(stars), "across public repositories"],
  ["CONTRIBUTIONS", number(calendar.totalContributions), "public activity, last 365 days"],
  ["ACTIVE DAYS", pad(activeDays), "days with at least one contribution"]
];
const tileSvg = metrics.map((entry, index) => {
  const label = entry[0];
  const value = entry[1];
  const note = entry[2];
  const x = 60 + index * 280;
  return '<g transform="translate(' + x + ' 94)">' +
    '<rect width="252" height="72" rx="12" fill="#0c110c" stroke="#232d24"/>' +
    '<rect width="3" height="72" rx="1.5" fill="#b8f36b" fill-opacity="' + (index === 0 ? "0.9" : "0.28") + '"/>' +
    '<text x="18" y="23" fill="#6f7972" font-family="Consolas,monospace" font-size="8" letter-spacing="1.3">' + label + '</text>' +
    '<text x="18" y="54" fill="' + (index === 0 ? "#b8f36b" : "#eef3ea") + '" font-family="Inter,Arial,sans-serif" font-size="27" font-weight="700">' + value + '</text>' +
    '<text x="234" y="23" text-anchor="end" fill="#3f4a41" font-family="Consolas,monospace" font-size="7.5">' + pad(index + 1) + '</text>' +
    '<text x="18" y="66" fill="#4f5a51" font-family="Inter,Arial,sans-serif" font-size="8">' + note + '</text>' +
    '</g>';
}).join("");

const langBarWidth = 218;
let cursor = 0;
const segments = langRows.map((row) => {
  const width = (row.percent / 100) * langBarWidth;
  const segment = '<rect x="' + cursor.toFixed(2) + '" y="0" width="' + Math.max(0, width).toFixed(2) + '" height="8" fill="' + row.color + '"/>';
  cursor += width;
  return segment;
}).join("");
const langRowsSvg = langRows.map((row, index) => {
  const y = 48 + index * 23;
  return '<g transform="translate(0 ' + y + ')">' +
    '<circle cx="4" cy="-3" r="3" fill="' + row.color + '"/>' +
    '<text x="15" y="0" fill="#c9d1c7" font-family="Inter,Arial,sans-serif" font-size="9.5">' + esc(row.name) + '</text>' +
    '<text x="218" y="0" text-anchor="end" fill="#6f7972" font-family="Consolas,monospace" font-size="8.5">' + row.percent.toFixed(1) + '%</text>' +
    '</g>';
}).join("");

const svg = [
  '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="392" viewBox="0 0 1200 392" role="img" aria-labelledby="title desc">',
  '<title id="title">RainShinay - public GitHub activity</title>',
  '<desc id="desc">A live dashboard of public repositories, stars, contributions and language bytes.</desc>',
  '<defs>',
  '<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#080b08"/><stop offset="1" stop-color="#0b0f0b"/></linearGradient>',
  '<radialGradient id="glow"><stop offset="0" stop-color="#b8f36b" stop-opacity=".10"/><stop offset="1" stop-color="#b8f36b" stop-opacity="0"/></radialGradient>',
  '<pattern id="grid" width="32" height="32" patternUnits="userSpaceOnUse"><path d="M32 0H0V32" fill="none" stroke="#fff" stroke-opacity=".025"/></pattern>',
  '<clipPath id="bar"><rect width="' + langBarWidth + '" height="8" rx="4"/></clipPath>',
  '</defs>',
  '<rect width="1200" height="392" rx="22" fill="url(#bg)" stroke="#232d24"/>',
  '<rect width="1200" height="392" rx="22" fill="url(#grid)"/>',
  '<ellipse cx="1120" cy="24" rx="300" ry="210" fill="url(#glow)"/>',
  '<text x="60" y="42" fill="#b8f36b" font-family="Consolas,monospace" font-size="9" letter-spacing="2.2">GITHUB / PUBLIC SIGNAL</text>',
  '<text x="60" y="70" fill="#eef3ea" font-family="Inter,Arial,sans-serif" font-size="25" font-weight="700" letter-spacing="-.6">Activity, in public.</text>',
  '<circle cx="1042" cy="36" r="3" fill="#b8f36b"><animate attributeName="opacity" values="1;.2;1" dur="2.4s" repeatCount="indefinite"/></circle>',
  '<text x="1052" y="39" fill="#6f7972" font-family="Consolas,monospace" font-size="7.5" letter-spacing="1.1">AUTO-SYNC / DAILY</text>',
  '<text x="1140" y="66" text-anchor="end" fill="#3f4a41" font-family="Consolas,monospace" font-size="7.5" letter-spacing="1.1">PUBLIC DATA ONLY</text>',
  tileSvg,
  '<text x="60" y="194" fill="#6f7972" font-family="Consolas,monospace" font-size="8" letter-spacing="1.3">CONTRIBUTION MAP / 52 WEEKS</text>',
  '<g font-family="Consolas,monospace" font-size="7.5" fill="#4f5a51">',
  monthLabels.map((label) => '<text x="' + label.x + '" y="208">' + label.text + '</text>').join(""),
  '<text x="62" y="228">MON</text>',
  '<text x="62" y="258">WED</text>',
  '<text x="62" y="288">FRI</text>',
  '</g>',
  '<g>' + heatCells.join("") + '</g>',
  '<g font-family="Consolas,monospace" font-size="7" fill="#4f5a51">',
  '<text x="' + left + '" y="334">LESS</text>',
  '<rect x="' + (left + 30) + '" y="326" width="9" height="9" rx="2" fill="#141a14"/>',
  '<rect x="' + (left + 43) + '" y="326" width="9" height="9" rx="2" fill="#b8f36b" fill-opacity=".3"/>',
  '<rect x="' + (left + 56) + '" y="326" width="9" height="9" rx="2" fill="#b8f36b" fill-opacity=".55"/>',
  '<rect x="' + (left + 69) + '" y="326" width="9" height="9" rx="2" fill="#b8f36b" fill-opacity=".8"/>',
  '<rect x="' + (left + 82) + '" y="326" width="9" height="9" rx="2" fill="#b8f36b"/>',
  '<text x="' + (left + 97) + '" y="334">MORE</text>',
  '</g>',
  '<g transform="translate(920 190)">',
  '<text x="0" y="0" fill="#6f7972" font-family="Consolas,monospace" font-size="8" letter-spacing="1.3">LANGUAGES / BYTES</text>',
  '<g transform="translate(0 18)" clip-path="url(#bar)">' + segments + '</g>',
  langRowsSvg,
  '</g>',
  '<rect x="60" y="352" width="1080" height="1" fill="#232d24"/>',
  '<text x="60" y="374" fill="#3f4a41" font-family="Consolas,monospace" font-size="7.5" letter-spacing="1">EXCLUDES PRIVATE WORK · DATA: GITHUB GRAPHQL</text>',
  '<text x="1140" y="374" text-anchor="end" fill="#4f5a51" font-family="Consolas,monospace" font-size="7.5" letter-spacing="1">GITHUB.COM/RAINSHINAY</text>',
  '</svg>'
].join("\n");

fs.mkdirSync("assets", { recursive: true });
fs.writeFileSync("assets/stats.svg", svg, "utf8");
console.log("stats.svg written: " + weeks.length + " weeks, " + repos.length + " repos, " + calendar.totalContributions + " contributions");
