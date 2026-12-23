import { initializeApp } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-app.js";
import {
  getDatabase,
  ref,
  onValue,
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-database.js";

const firebaseConfig = {
  apiKey: "AIzaSyBrMu0mjZw1SIh-0KgEVaKoPURdN1PhC0w",
  authDomain: "kk-panthers-39d91.firebaseapp.com",
  databaseURL:
    "https://kk-panthers-39d91-default-rtdb.europe-west1.firebasedatabase.app/",
  projectId: "kk-panthers-39d91",
  storageBucket: "kk-panthers-39d91.appspot.com",
  messagingSenderId: "605710897252",
  appId: "1:605710897252:web:9469a8022065af45748f71",
  measurementId: "G-KL6BJPX04S",
};

const app = initializeApp(firebaseConfig);
const db = getDatabase(app);

// ==============================
// GAME ID
// ==============================

function getQueryParam(param) {
  const urlParams = new URLSearchParams(window.location.search);
  return urlParams.get(param);
}

const gameId = getQueryParam("id");

if (!gameId) {
  document.body.innerHTML = "<p>No game selected.</p>";
  throw new Error("No game ID provided in URL");
}

let orderedTeams = [];
let globalTeams = {};
let gameInfo = null;
let latestEvents = {};

let scoreChart = null;
let leadChart = null;

const TEAM_A_COLOR = "#303030";
const TEAM_B_COLOR = "#a8e52d";
const TIE_COLOR = "#94A3B8";

// ==============================
// GAME TYPE: 3x3 / 5x5
// ==============================

function is3x3Game() {
  if (!gameInfo) return false;

  const type = String(
    gameInfo.gameType ?? gameInfo.format ?? gameInfo.type ?? "",
  )
    .toLowerCase()
    .replace(/[\s_-]/g, "");

  if (type === "3x3" || type === "3v3" || type === "3") {
    return true;
  }

  if (type === "5x5" || type === "5v5" || type === "5") {
    return false;
  }

  if (typeof gameInfo.is3x3Game === "boolean") {
    return gameInfo.is3x3Game;
  }

  return /(?:^|[_-])3x3(?:[_-]|$)/i.test(gameId);
}

function getGameType() {
  return is3x3Game() ? "3x3" : "5x5";
}

function getPointsMap() {
  if (is3x3Game()) {
    return {
      points_1: 1,
      points_2: 1,
      points_3: 2,
    };
  }

  return {
    points_1: 1,
    points_2: 2,
    points_3: 3,
  };
}

// ==============================
// POMOĆNE FUNKCIJE
// ==============================

function num(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function getTeamName(teamId) {
  const team = globalTeams[teamId];

  if (team?.name) return team.name;

  if (teamId === "black_lions") return "Lions";
  if (teamId === "white_dragons") return "Dragons";

  return teamId || "Nepoznata ekipa";
}

function getTeamLogo(teamId) {
  const team = globalTeams[teamId];

  if (team?.logo) return team.logo;

  if (teamId === orderedTeams[0]) {
    return gameInfo?.teamA_logo || "default.png";
  }

  if (teamId === orderedTeams[1]) {
    return gameInfo?.teamB_logo || "default.png";
  }

  return "default.png";
}

function getPlayerPhoto(player) {
  return `team_logo/${player?.photo || "default_player.png"}`;
}

function getPlayerStats(player) {
  const s = player?.stats || {};

  const stats = {
    fg_made: num(s.fg_made),
    fg_attempts: num(s.fg_attempts),

    two_made: num(s.two_made),
    two_attempts: num(s.two_attempts),

    three_made: num(s.three_made),
    three_attempts: num(s.three_attempts),

    ft_made: num(s.ft_made),
    ft_attempts: num(s.ft_attempts),

    rebounds_off: num(s.rebounds_off),
    rebounds_def: num(s.rebounds_def),

    assists: num(s.assists),
    turnovers: num(s.turnovers),
    steals: num(s.steals),
    blocks: num(s.blocks),
    points: num(s.points),
  };

  // Podrška za posebno sačuvane 3x3 šuteve.
  if (is3x3Game()) {
    if (s.one_made != null) {
      stats.two_made = num(s.one_made);
    }

    if (s.one_attempts != null) {
      stats.two_attempts = num(s.one_attempts);
    }

    if (s.two_point_made != null) {
      stats.three_made = num(s.two_point_made);
    }

    if (s.two_point_attempts != null) {
      stats.three_attempts = num(s.two_point_attempts);
    }
  }

  // Ako FG nije posebno sačuvan, računamo ga.
  if (s.fg_made == null) {
    stats.fg_made = stats.two_made + stats.three_made;
  }

  if (s.fg_attempts == null) {
    stats.fg_attempts = stats.two_attempts + stats.three_attempts;
  }

  // Ako points nije sačuvan, računamo poene.
  if (s.points == null) {
    stats.points = is3x3Game()
      ? stats.two_made + stats.three_made * 2 + stats.ft_made
      : stats.two_made * 2 + stats.three_made * 3 + stats.ft_made;
  }

  return stats;
}

function calculateEFF(s) {
  return (
    s.points +
    s.rebounds_off +
    s.rebounds_def +
    s.assists +
    s.steals +
    s.blocks -
    s.turnovers -
    (s.fg_attempts - s.fg_made) -
    (s.ft_attempts - s.ft_made)
  );
}

function percentage(made, attempts) {
  if (!attempts) return "0%";

  return `${Math.round((made / attempts) * 100)}%`;
}

function percentageNumber(made, attempts) {
  if (!attempts) return 0;

  return Number(((made / attempts) * 100).toFixed(1));
}

function getEventTeam(ev) {
  if (!ev) return null;

  if (orderedTeams.includes(ev.team)) {
    return ev.team;
  }

  for (const teamName of orderedTeams) {
    const players = globalTeams[teamName]?.players || {};

    const found = Object.values(players).some((p) => {
      if (ev.playerId != null && p.playerId != null) {
        return String(p.playerId) === String(ev.playerId);
      }

      return p.name === ev.playerName;
    });

    if (found) return teamName;
  }

  return null;
}

function getEventPlayer(ev, teamName) {
  const players = globalTeams[teamName]?.players || {};

  return Object.values(players).find((p) => {
    if (ev.playerId != null && p.playerId != null) {
      return String(p.playerId) === String(ev.playerId);
    }

    return p.name === ev.playerName;
  });
}

function getSortedEvents(events) {
  return Object.values(events || {}).sort(
    (a, b) => num(a.timestamp) - num(b.timestamp),
  );
}

// ==============================
// KOPIRANJE BROADCAST LINKA
// ==============================

window.copyBroadcastLink = async function () {
  if (!gameId) {
    showTemporaryNotification("ID utakmice nije dostupan!");
    return;
  }

  const url = new URL("/LZR_NS/broadcast.html", window.location.origin);

  url.searchParams.set("id", gameId);

  const link = url.toString();

  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(link);
    } else {
      const textarea = document.createElement("textarea");

      textarea.value = link;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";

      document.body.appendChild(textarea);
      textarea.select();

      const success = document.execCommand("copy");
      textarea.remove();

      if (!success) {
        throw new Error("Kopiranje nije uspelo");
      }
    }

    showTemporaryNotification("Broadcast link je kopiran!");
    console.log("Kopiran link:", link);
  } catch (err) {
    console.error("Greška pri kopiranju:", err);
    showTemporaryNotification("Greška pri kopiranju linka!");
  }
};

// ==============================
// YOUTUBE LINK
// ==============================

window.openYoutubeLink = function () {
  const youtubeUrl = gameInfo?.ytLink;

  if (!youtubeUrl) {
    showTemporaryNotification("YouTube link nije dostupan!");
    return;
  }

  try {
    const url = new URL(youtubeUrl);

    if (!["https:", "http:"].includes(url.protocol)) {
      throw new Error("Neispravan YouTube link");
    }

    const newTab = window.open(url.href, "_blank");

    if (!newTab) {
      showTemporaryNotification("Pregledač je blokirao otvaranje linka!");
    }
  } catch (err) {
    console.error("Greška YouTube linka:", err);
    showTemporaryNotification("YouTube link nije ispravan!");
  }
};

// ==============================
// NOTIFIKACIJE
// ==============================

function showTemporaryNotification(message) {
  const notification = document.createElement("div");

  notification.textContent = message;
  notification.style.position = "fixed";
  notification.style.bottom = "20px";
  notification.style.right = "20px";

  notification.style.background =
    "linear-gradient(135deg, #315b80 0%, #172b43 100%)";

  notification.style.color = "#ffffff";
  notification.style.border = "1px solid #315b80";
  notification.style.padding = "12px 18px";
  notification.style.borderRadius = "10px";

  notification.style.boxShadow = "0 4px 12px rgba(23, 43, 67, 0.3)";

  notification.style.fontWeight = "400";
  notification.style.zIndex = 9999;
  notification.style.opacity = "0";
  notification.style.transition = "opacity 0.3s ease";

  document.body.appendChild(notification);

  requestAnimationFrame(() => {
    notification.style.opacity = "1";
  });

  setTimeout(() => {
    notification.style.opacity = "0";

    setTimeout(() => {
      notification.remove();
    }, 300);
  }, 2000);
}

// ==============================
// NAJBOLJI IGRAČI - MVP
// ==============================

function findBestPlayers(team) {
  if (!team) return [];

  const players = team.players || {};

  let bestPlayers = [];
  let maxEff = -Infinity;

  for (const number in players) {
    const p = players[number];
    const s = getPlayerStats(p);

    const eff = calculateEFF(s);

    const player = {
      playerId: p.playerId,
      name: p.name || "",
      number: p.number ?? number,
      photo: p.photo || "default_player.png",

      points: s.points,
      rebounds: s.rebounds_off + s.rebounds_def,
      assists: s.assists,
      steals: s.steals,
      blocks: s.blocks,
      eff,
    };

    if (eff > maxEff) {
      maxEff = eff;
      bestPlayers = [player];
    } else if (eff === maxEff) {
      bestPlayers.push(player);
    }
  }

  return bestPlayers;
}

// ==============================
// MVP PLAYER CARD
// ==============================

function createPlayerCard(player, team, title, type, teamName, teamid) {
  if (!player || !team) return "";

  teamName = teamName || "Nepoznata ekipa";

  return `
    <div class="mvp-block ${type}">

      <div class="mvp-player"
        onclick="window.location.href='playerProfile.html?id=${encodeURIComponent(player.playerId ?? "")}'">

        <div class="mvp-player-info">

          <img
            class="mvp-player-photo"
            src="${escapeHtml(getPlayerPhoto(player))}"
            onerror="this.onerror=null;this.src='team_logo/default_player.png';"
            alt="${escapeHtml(player.name)}"
          >

          <div class="mvp-player-details">

            <div class="mvp-player-name">
              <span class="mvp-number">
                #${escapeHtml(player.number)}
              </span>

              ${escapeHtml(player.name)}
            </div>

            <div class="mvp-player-label">
              ${escapeHtml(title)}
            </div>

          </div>
        </div>

        <div class="mvp-stats">

          <div class="mvp-stat">
            <strong>${player.points}</strong>
            <span>PTS</span>
          </div>

          <div class="mvp-stat">
            <strong>${player.rebounds}</strong>
            <span>REB</span>
          </div>

          <div class="mvp-stat">
            <strong>${player.assists}</strong>
            <span>AST</span>
          </div>

          <div class="mvp-stat">
            <strong>${player.steals}</strong>
            <span>STL</span>
          </div>

          <div class="mvp-stat">
            <strong>${player.blocks}</strong>
            <span>BLK</span>
          </div>

        </div>

        <div class="mvp-team-logo"
          onclick="event.stopPropagation(); window.location.href='teamProfile.html?id=${encodeURIComponent(teamid)}'"
          style="cursor:pointer;">

          <img
            src="team_logo/${escapeHtml(getTeamLogo(teamid))}"
            onerror="this.onerror=null;this.src='team_logo/default.png';"
            alt="Logo ekipe"
          >

          <span class="mvp-team-name">
            ${escapeHtml(teamName)}
          </span>

        </div>

      </div>
    </div>
  `;
}

// ==============================
// GAME HEADER
// ==============================

function renderGameHeader(info) {
  const container = document.getElementById("gameHeader");

  if (!container) return;

  if (window.mvpRotationInterval) {
    clearInterval(window.mvpRotationInterval);
    window.mvpRotationInterval = null;
  }

  if (!info || !info.teamA || !info.teamB) {
    container.innerHTML = "<p>Podaci o utakmici nisu dostupni.</p>";

    return;
  }

  const date = info.date || "";
  const startTime = info.startTime || "";

  const teamA = info.teamA;
  const teamB = info.teamB;

  let mvpHtml = "";

  let winnerPlayers = [];
  let loserPlayers = [];

  let winningTeam = null;
  let losingTeam = null;

  let winnerTeam = "";
  let loserTeam = "";

  let winnerName = "";
  let loserName = "";

  if (info.status === "finished" && globalTeams[teamA] && globalTeams[teamB]) {
    const scoreA = num(info.scoreA);
    const scoreB = num(info.scoreB);

    // Kod nerešenog rezultata ne proglašavamo pobednika.
    if (scoreA !== scoreB) {
      winnerTeam = scoreA > scoreB ? teamA : teamB;
      loserTeam = winnerTeam === teamA ? teamB : teamA;

      winningTeam = globalTeams[winnerTeam];
      losingTeam = globalTeams[loserTeam];

      winnerPlayers = findBestPlayers(winningTeam);
      loserPlayers = findBestPlayers(losingTeam);

      winnerName = getTeamName(winnerTeam);
      loserName = getTeamName(loserTeam);

      mvpHtml = `
        <div id="mvpWinnerSlot">
          ${createPlayerCard(
            winnerPlayers[0],
            winningTeam,
            "IGRAČ UTAKMICE",
            "mvp-winner",
            winnerName,
            winnerTeam,
          )}
        </div>

        <div id="mvpLoserSlot">
          ${createPlayerCard(
            loserPlayers[0],
            losingTeam,
            "ISTAKNUTI IGRAČ",
            "mvp-loser",
            loserName,
            loserTeam,
          )}
        </div>
      `;
    }
  }

  container.innerHTML = `
    <div class="game-header">

      <div class="game-info">

        📍 ${escapeHtml(info.location || "Nepoznato")} •
        📅 ${escapeHtml(date)} •
        🕒 ${escapeHtml(startTime)} •

        <span
          class="live-broadcast"
          onclick="event.stopPropagation(); window.copyBroadcastLink()"
          title="Kopiraj broadcast link"
          style="cursor:pointer"
        >🎦</span>

        ${
          info.ytLink
            ? `
              •
              <span
                class="yt-broadcast"
                onclick="event.stopPropagation(); window.openYoutubeLink()"
                title="Otvori YouTube prenos"
                style="cursor:pointer"
              >📺</span>
            `
            : ""
        }

      </div>

      <div class="teams">

        <div class="team-block">

          <img
            src="team_logo/${escapeHtml(getTeamLogo(teamA))}"
            class="big-logo"
            onerror="this.onerror=null;this.src='team_logo/default.png';"
            onclick="event.stopPropagation(); window.location.href='teamProfile.html?id=${encodeURIComponent(teamA)}'"
          >

          <div class="team-name-large">
            ${escapeHtml(getTeamName(teamA))}
          </div>

        </div>

        <div class="score-big-container">

          ${
            info.status === "finished"
              ? '<div class="final-result-text">Konačni rezultat</div>'
              : ""
          }

          <div class="score-big">
            ${escapeHtml(info.scoreA ?? "-")} :
            ${escapeHtml(info.scoreB ?? "-")}
          </div>

        </div>

        <div class="team-block">

          <img
            src="team_logo/${escapeHtml(getTeamLogo(teamB))}"
            class="big-logo"
            onerror="this.onerror=null;this.src='team_logo/default.png';"
            onclick="event.stopPropagation(); window.location.href='teamProfile.html?id=${encodeURIComponent(teamB)}'"
          >

          <div class="team-name-large">
            ${escapeHtml(getTeamName(teamB))}
          </div>

        </div>

      </div>

      ${mvpHtml}

    </div>
  `;

  // Rotacija izjednačenih igrača na 3 sekunde.

  if (
    info.status === "finished" &&
    (winnerPlayers.length > 1 || loserPlayers.length > 1)
  ) {
    let winnerIndex = 0;
    let loserIndex = 0;

    window.mvpRotationInterval = setInterval(() => {
      if (winnerPlayers.length > 1) {
        winnerIndex = (winnerIndex + 1) % winnerPlayers.length;

        const slot = document.getElementById("mvpWinnerSlot");

        if (slot) {
          slot.innerHTML = createPlayerCard(
            winnerPlayers[winnerIndex],
            winningTeam,
            "IGRAČ UTAKMICE",
            "mvp-winner",
            winnerName,
            winnerTeam,
          );
        }
      }

      if (loserPlayers.length > 1) {
        loserIndex = (loserIndex + 1) % loserPlayers.length;

        const slot = document.getElementById("mvpLoserSlot");

        if (slot) {
          slot.innerHTML = createPlayerCard(
            loserPlayers[loserIndex],
            losingTeam,
            "ISTAKNUTI IGRAČ",
            "mvp-loser",
            loserName,
            loserTeam,
          );
        }
      }
    }, 3000);
  }
}

// ==============================
// FIREBASE RENDER
// ==============================

function tryRenderAll() {
  if (!gameInfo || !orderedTeams[0] || !orderedTeams[1]) {
    return;
  }

  renderGameHeader(gameInfo);

  if (!globalTeams[orderedTeams[0]] || !globalTeams[orderedTeams[1]]) {
    return;
  }

  renderCategoryLeaders(globalTeams);
  renderStats(globalTeams);
  renderTotals(globalTeams);
  renderTimeline(latestEvents);
  renderCharts(latestEvents);
}

// Samo jedan listener za svaku Firebase putanju.

onValue(ref(db, `games/${gameId}/teams`), (snap) => {
  globalTeams = snap.val() || {};
  tryRenderAll();
});

onValue(ref(db, `games/${gameId}/gameInfo`), (snap) => {
  const info = snap.val() || {};

  orderedTeams = [info.teamA, info.teamB];
  gameInfo = info;

  tryRenderAll();
});

onValue(ref(db, `games/${gameId}/events`), (snap) => {
  latestEvents = snap.val() || {};

  if (!gameInfo) return;

  renderTimeline(latestEvents);
  renderCharts(latestEvents);
});

// ==============================
// STATISTIKA IGRAČA
// ==============================

function renderStats(teams) {
  const container = document.getElementById("statsContainer");

  if (!container) return;

  container.innerHTML = "";

  const sortedTeamNames = orderedTeams.filter((t) => teams[t]);

  const firstShotLabel = is3x3Game() ? "1P" : "2P";
  const secondShotLabel = is3x3Game() ? "2P" : "3P";

  for (const teamName of sortedTeamNames) {
    const team = teams[teamName];
    const players = team.players || {};

    const playersArray = Object.entries(players)
      .map(([number, player]) => ({
        ...player,
        number: player.number ?? number,
      }))
      .sort((a, b) => num(a.number) - num(b.number));

    const div = document.createElement("div");
    div.className = "teamStats";

    const table = document.createElement("table");
    table.className = "stats-table";

    // ==============================
    // ŠIRINE KOLONA
    // ==============================

    const colgroup = document.createElement("colgroup");

    const columnWidths = [
      "3.8%",
      "26.5%",
      "5%",
      "7.8%",
      "7.8%",
      "7.8%",
      "7.8%",
      "9.2%",
      "5.2%",
      "4.2%",
      "5%",
      "5%",
      "4.9%",
    ];

    columnWidths.forEach((width) => {
      const col = document.createElement("col");
      col.style.width = width;
      colgroup.appendChild(col);
    });

    table.appendChild(colgroup);

    // ==============================
    // HEADER TABELE
    // ==============================

    const thead = document.createElement("thead");
    const headerRow = document.createElement("tr");

    const headers = [
      "#",
      "Igrač",
      "EFF",
      "FG",
      firstShotLabel,
      secondShotLabel,
      "FT",
      "REB O/D",
      "AST",
      "TO",
      "STL",
      "BLK",
      "PTS",
    ];

    headers.forEach((h, index) => {
      const th = document.createElement("th");

      if (index === 0) th.className = "number-header";
      if (index === 1) th.className = "player-header";

      th.textContent = h;
      headerRow.appendChild(th);
    });

    thead.appendChild(headerRow);
    table.appendChild(thead);

    const tbody = document.createElement("tbody");

    // ==============================
    // UKUPNA STATISTIKA EKIPE
    // ==============================

    const teamTotal = getTeamTotals(team);

    const teamRow = document.createElement("tr");
    teamRow.className = "team-total-row";

    const teamCell = document.createElement("td");
    teamCell.colSpan = 2;
    teamCell.className = "team-total-name";

    const teamWrapper = document.createElement("div");
    teamWrapper.className = "team-total-wrapper";

    const teamLogo = document.createElement("img");

    teamLogo.src = `team_logo/${getTeamLogo(teamName)}`;
    teamLogo.className = "team-total-logo";

    teamLogo.onerror = function () {
      this.onerror = null;
      this.src = "team_logo/default.png";
    };

    teamLogo.style.cursor = "pointer";

    teamLogo.onclick = () => {
      window.location.href = `teamProfile.html?id=${encodeURIComponent(teamName)}`;
    };

    const teamNameSpan = document.createElement("span");
    teamNameSpan.textContent = getTeamName(teamName);

    teamWrapper.appendChild(teamLogo);
    teamWrapper.appendChild(teamNameSpan);

    teamCell.appendChild(teamWrapper);
    teamRow.appendChild(teamCell);

    function addTeamCell(value) {
      const td = document.createElement("td");
      td.textContent = value;
      teamRow.appendChild(td);
    }

    function shootingText(made, attempts) {
      return `${made}/${attempts} ${percentage(made, attempts)}`;
    }

    addTeamCell("-");

    addTeamCell(shootingText(teamTotal.fg_made, teamTotal.fg_attempts));

    addTeamCell(shootingText(teamTotal.two_made, teamTotal.two_attempts));

    addTeamCell(shootingText(teamTotal.three_made, teamTotal.three_attempts));

    addTeamCell(shootingText(teamTotal.ft_made, teamTotal.ft_attempts));

    const totalRebounds = teamTotal.rebounds_off + teamTotal.rebounds_def;

    addTeamCell(
      `${totalRebounds}\n${teamTotal.rebounds_off} / ${teamTotal.rebounds_def}`,
    );

    addTeamCell(teamTotal.assists);
    addTeamCell(teamTotal.turnovers);
    addTeamCell(teamTotal.steals);
    addTeamCell(teamTotal.blocks);
    addTeamCell(teamTotal.points);

    tbody.appendChild(teamRow);

    // ==============================
    // PRIKAZ IGRAČA
    // ==============================

    for (const p of playersArray) {
      const s = getPlayerStats(p);

      const row = document.createElement("tr");

      const tdNumber = document.createElement("td");
      tdNumber.className = "number-cell";
      tdNumber.textContent = p.number ?? "-";

      row.appendChild(tdNumber);

      const tdName = document.createElement("td");
      tdName.className = "player-cell";

      const playerWrapper = document.createElement("div");
      playerWrapper.className = "player-wrapper";
      playerWrapper.style.cursor = "pointer";

      playerWrapper.onclick = () => {
        window.location.href = `playerProfile.html?id=${encodeURIComponent(p.playerId ?? "")}`;
      };

      const playerImg = document.createElement("img");

      playerImg.src = getPlayerPhoto(p);
      playerImg.alt = p.name || "Igrač";
      playerImg.className = "player-img";

      playerImg.onerror = function () {
        this.onerror = null;
        this.src = "team_logo/default_player.png";
      };

      const nameSpan = document.createElement("span");
      nameSpan.className = "player-name";

      const fullName = String(p.name || "").trim();
      const nameParts = fullName.split(/\s+/);

      let shortName = fullName;

      if (nameParts.length >= 2) {
        const firstName = nameParts[0];
        const surname = nameParts.slice(1).join(" ");

        shortName = `${surname} ${firstName.charAt(0).toUpperCase()}.`;
      }

      nameSpan.textContent = fullName;
      nameSpan.dataset.shortName = shortName;
      nameSpan.dataset.fullName = fullName;

      playerWrapper.appendChild(playerImg);
      playerWrapper.appendChild(nameSpan);
      tdName.appendChild(playerWrapper);
      row.appendChild(tdName);

      function addCell(value) {
        const td = document.createElement("td");
        td.textContent = value;
        row.appendChild(td);
      }

      addCell(calculateEFF(s));

      addCell(shootingText(s.fg_made, s.fg_attempts));

      addCell(shootingText(s.two_made, s.two_attempts));

      addCell(shootingText(s.three_made, s.three_attempts));

      addCell(shootingText(s.ft_made, s.ft_attempts));

      addCell(
        `${s.rebounds_off + s.rebounds_def}\n${s.rebounds_off} / ${s.rebounds_def}`,
      );

      addCell(s.assists);
      addCell(s.turnovers);
      addCell(s.steals);
      addCell(s.blocks);
      addCell(s.points);

      tbody.appendChild(row);
    }

    table.appendChild(tbody);
    div.appendChild(table);
    container.appendChild(div);
  }
}

// ==============================
// UKUPNA STATISTIKA EKIPE
// ==============================

function getTeamTotals(team) {
  const fields = [
    "fg_made",
    "fg_attempts",
    "two_made",
    "two_attempts",
    "three_made",
    "three_attempts",
    "ft_made",
    "ft_attempts",
    "rebounds_off",
    "rebounds_def",
    "assists",
    "turnovers",
    "steals",
    "blocks",
    "points",
  ];

  const totals = {};

  fields.forEach((field) => {
    totals[field] = 0;
  });

  const players = Object.values(team?.players || {});

  players.forEach((player) => {
    const s = getPlayerStats(player);

    fields.forEach((field) => {
      totals[field] += num(s[field]);
    });
  });

  const saved = team?.team_stats || {};

  fields.forEach((field) => {
    if (saved[field] != null) {
      totals[field] = num(saved[field]);
    }
  });

  if (is3x3Game()) {
    if (saved.one_made != null) {
      totals.two_made = num(saved.one_made);
    }

    if (saved.one_attempts != null) {
      totals.two_attempts = num(saved.one_attempts);
    }

    if (saved.two_point_made != null) {
      totals.three_made = num(saved.two_point_made);
    }

    if (saved.two_point_attempts != null) {
      totals.three_attempts = num(saved.two_point_attempts);
    }

    // FG računamo tek nakon učitavanja 3x3 šuteva.
    totals.fg_made = totals.two_made + totals.three_made;

    totals.fg_attempts = totals.two_attempts + totals.three_attempts;
  }

  return totals;
}

// ==============================
// GAME TIMELINE
// ==============================

function renderTimeline(events) {
  const container = document.getElementById("timelineContainer");

  if (!container) return;

  container.innerHTML = "";

  const sortedEvents = getSortedEvents(events);
  const pointsMap = getPointsMap();

  let scoreA = 0;
  let scoreB = 0;

  const firstValue = is3x3Game() ? 1 : 2;
  const secondValue = is3x3Game() ? 2 : 3;

  sortedEvents.forEach((ev) => {
    const date = new Date(num(ev.timestamp));

    const minutes = String(date.getMinutes()).padStart(2, "0");
    const seconds = String(date.getSeconds()).padStart(2, "0");

    const time = `${minutes}:${seconds}`;

    let text = "";

    const points = pointsMap[ev.type] || 0;

    switch (ev.type) {
      case "points_1":
        text = "pogađa šut za jedan poen";
        break;

      case "points_2":
        text = `pogađa šut za ${firstValue} poena`;
        break;

      case "points_3":
        text = `pogađa šut za ${secondValue} poena`;
        break;

      case "miss_1":
        text = "promašuje šut za jedan poen";
        break;

      case "miss_2":
        text = `promašuje šut za ${firstValue} poena`;
        break;

      case "miss_3":
        text = `promašuje šut za ${secondValue} poena`;
        break;

      case "assists":
        text = "Asistira";
        break;

      case "rebounds_def":
        text = "Skok u odbrani";
        break;

      case "rebounds_off":
        text = "Skok u napadu";
        break;

      case "steals":
        text = "osvaja loptu";
        break;

      case "turnovers":
        text = "gubi loptu";
        break;

      case "blocks":
        text = "Blokada";
        break;

      default:
        text = ev.type || "";
    }

    const teamName = getEventTeam(ev);

    const alignmentClass =
      teamName === orderedTeams[1] ? "event-right" : "event-left";

    const logo = getTeamLogo(teamName);
    const playerData = getEventPlayer(ev, teamName);

    const playerImage = getPlayerPhoto(playerData);

    let bubbleScore = null;

    if (points > 0 && teamName) {
      if (teamName === orderedTeams[0]) {
        scoreA += points;
      } else if (teamName === orderedTeams[1]) {
        scoreB += points;
      }

      bubbleScore = `${scoreA} - ${scoreB}`;
    }

    if (bubbleScore) {
      const scoreBubble = document.createElement("div");

      scoreBubble.className = "timeline-score";
      scoreBubble.textContent = bubbleScore;

      container.appendChild(scoreBubble);
    }

    const div = document.createElement("div");
    div.className = `event-card ${alignmentClass}`;

    div.innerHTML = `
      <img
        src="team_logo/${escapeHtml(logo)}"
        class="event-logo"
        onerror="this.onerror=null;this.src='team_logo/default.png';"
      >

      <img
        src="${escapeHtml(playerImage)}"
        class="event-player-image"
        onerror="this.onerror=null;this.src='team_logo/default_player.png';"
      >

      <div class="event-text">

        <div class="event-player">
          ${escapeHtml(ev.playerName || playerData?.name || "")}
        </div>

        <div class="event-type">
          ${escapeHtml(text)}
        </div>

      </div>
    `;

    container.appendChild(div);
  });
}

// ==============================
// GAME CHARTS
// ==============================

function renderCharts(events) {
  if (typeof Chart === "undefined") {
    console.error("Chart.js nije učitan!");
    return;
  }

  const teamA = orderedTeams[0];
  const teamB = orderedTeams[1];

  if (!teamA || !teamB) return;

  const sortedEvents = getSortedEvents(events);
  const pointsMap = getPointsMap();

  let scoreA = 0;
  let scoreB = 0;

  const labels = ["Početak"];
  const scoresA = [0];
  const scoresB = [0];
  const leadData = [0];

  const isMobile = window.innerWidth <= 480;

  // ==============================
  // NAJDUŽI NIZ POENA
  // ==============================

  let currentRunTeam = null;
  let currentRunPoints = 0;
  let currentRunStart = 0;
  let currentRunEnd = 0;

  let currentRunStartScoreA = 0;
  let currentRunStartScoreB = 0;
  let currentRunEndScoreA = 0;
  let currentRunEndScoreB = 0;

  const longestRuns = {
    A: {
      points: 0,
      start: 0,
      end: 0,
      startScoreA: 0,
      startScoreB: 0,
      endScoreA: 0,
      endScoreB: 0,
    },

    B: {
      points: 0,
      start: 0,
      end: 0,
      startScoreA: 0,
      startScoreB: 0,
      endScoreA: 0,
      endScoreB: 0,
    },
  };

  function finishScoringRun() {
    if (!currentRunTeam || currentRunPoints === 0) {
      return;
    }

    const run = longestRuns[currentRunTeam];

    if (currentRunPoints > run.points) {
      run.points = currentRunPoints;
      run.start = currentRunStart;
      run.end = currentRunEnd;

      run.startScoreA = currentRunStartScoreA;
      run.startScoreB = currentRunStartScoreB;

      run.endScoreA = currentRunEndScoreA;
      run.endScoreB = currentRunEndScoreB;
    }
  }

  // ==============================
  // OBRADA DOGAĐAJA
  // ==============================

  sortedEvents.forEach((ev, index) => {
    const points = pointsMap[ev.type] || 0;

    if (points > 0) {
      const team = getEventTeam(ev);

      let scoringTeam = null;

      if (team === teamA) scoringTeam = "A";
      if (team === teamB) scoringTeam = "B";

      if (scoringTeam) {
        if (currentRunTeam !== scoringTeam) {
          finishScoringRun();

          currentRunTeam = scoringTeam;
          currentRunPoints = 0;

          currentRunStart = index;
          currentRunEnd = index + 1;

          currentRunStartScoreA = scoreA;
          currentRunStartScoreB = scoreB;
        }

        if (scoringTeam === "A") {
          scoreA += points;
        } else {
          scoreB += points;
        }

        currentRunPoints += points;
        currentRunEnd = index + 1;

        currentRunEndScoreA = scoreA;
        currentRunEndScoreB = scoreB;
      }
    }

    labels.push("");
    scoresA.push(scoreA);
    scoresB.push(scoreB);
    leadData.push(scoreA - scoreB);
  });

  finishScoringRun();

  // ==============================
  // NAJVEĆA PREDNOST
  // ==============================

  let maxLeadA = {
    value: 0,
    index: 0,
    scoreA: 0,
    scoreB: 0,
  };

  let maxLeadB = {
    value: 0,
    index: 0,
    scoreA: 0,
    scoreB: 0,
  };

  leadData.forEach((value, index) => {
    if (value > maxLeadA.value) {
      maxLeadA = {
        value,
        index,
        scoreA: scoresA[index],
        scoreB: scoresB[index],
      };
    }

    if (value < 0 && Math.abs(value) > maxLeadB.value) {
      maxLeadB = {
        value: Math.abs(value),
        index,
        scoreA: scoresA[index],
        scoreB: scoresB[index],
      };
    }
  });

  // ==============================
  // UNIŠTAVANJE STARIH GRAFIKONA
  // ==============================

  scoreChart?.destroy();
  leadChart?.destroy();

  scoreChart = null;
  leadChart = null;

  const scoreCanvas = document.getElementById("scoreChart");
  const leadCanvas = document.getElementById("leadChart");

  // ==============================
  // 1. KRETANJE REZULTATA
  // ==============================

  if (scoreCanvas) {
    scoreChart = new Chart(scoreCanvas, {
      type: "line",

      data: {
        labels,

        datasets: [
          {
            label: getTeamName(teamA),
            data: scoresA,

            backgroundColor: TEAM_A_COLOR,
            borderColor: TEAM_A_COLOR,
            borderWidth: 2.5,

            stepped: "after",
            borderCapStyle: "round",
            borderJoinStyle: "round",

            pointRadius: 2,
            pointHoverRadius: 5,
            pointHitRadius: 10,
            pointBorderWidth: 0,

            pointBackgroundColor: scoresA.map((value, index) =>
              scoresA[index] === scoresB[index] ? TIE_COLOR : TEAM_A_COLOR,
            ),

            pointBorderColor: scoresA.map((value, index) =>
              scoresA[index] === scoresB[index] ? TIE_COLOR : TEAM_A_COLOR,
            ),

            fill: false,
          },

          {
            label: getTeamName(teamB),
            data: scoresB,

            backgroundColor: TEAM_B_COLOR,
            borderColor: TEAM_B_COLOR,
            borderWidth: 2.5,

            stepped: "after",
            borderCapStyle: "round",
            borderJoinStyle: "round",

            pointRadius: 2,
            pointHoverRadius: 5,
            pointHitRadius: 10,
            pointBorderWidth: 0,

            pointBackgroundColor: scoresB.map((value, index) =>
              scoresA[index] === scoresB[index] ? TIE_COLOR : TEAM_B_COLOR,
            ),

            pointBorderColor: scoresB.map((value, index) =>
              scoresA[index] === scoresB[index] ? TIE_COLOR : TEAM_B_COLOR,
            ),

            fill: false,
          },
        ],
      },

      options: {
        responsive: true,
        maintainAspectRatio: false,

        interaction: {
          mode: "index",
          intersect: false,
        },

        animation: {
          duration: 500,
        },

        plugins: {
          legend: {
            display: true,
            position: isMobile ? "bottom" : "top",

            labels: {
              usePointStyle: true,
              pointStyle: "rect",
              boxWidth: 11,
              boxHeight: 11,
              padding: isMobile ? 12 : 20,

              font: {
                size: isMobile ? 11 : 13,
                weight: "bold",
              },

              generateLabels: () => [
                {
                  text: getTeamName(teamA),
                  fillStyle: TEAM_A_COLOR,
                  strokeStyle: TEAM_A_COLOR,
                  lineWidth: 0,
                  pointStyle: "circle",
                },
                {
                  text: getTeamName(teamB),
                  fillStyle: TEAM_B_COLOR,
                  strokeStyle: TEAM_B_COLOR,
                  lineWidth: 0,
                  pointStyle: "circle",
                },
                {
                  text: "Nerešeno",
                  fillStyle: TIE_COLOR,
                  strokeStyle: TIE_COLOR,
                  lineWidth: 0,
                  pointStyle: "circle",
                },
              ],
            },
          },

          tooltip: {
            backgroundColor: "#172b43",
            titleColor: "#ffffff",
            bodyColor: "#ffffff",
            padding: 12,
            displayColors: true,

            callbacks: {
              title: () => "Rezultat utakmice",

              label: (context) =>
                `${context.dataset.label}: ${context.parsed.y} poena`,

              labelColor: (context) => {
                const teamColor =
                  context.datasetIndex === 0 ? TEAM_A_COLOR : TEAM_B_COLOR;

                return {
                  backgroundColor: teamColor,
                  borderColor: teamColor,
                  borderWidth: 0,
                  borderRadius: 2,
                };
              },
            },
          },
        },

        scales: {
          x: {
            ticks: {
              display: false,
            },

            grid: {
              display: false,
            },

            border: {
              display: false,
            },
          },

          y: {
            beginAtZero: true,
            suggestedMax: is3x3Game() ? 21 : 100,

            title: {
              display: true,
              text: "Poeni",
            },

            ticks: {
              stepSize: is3x3Game() ? 2 : 10,
              precision: 0,
            },

            grid: {
              color: "#e5e7eb",
              lineWidth: 1,
              drawTicks: false,
            },

            border: {
              display: false,
            },
          },
        },
      },
    });
  }

  // ==============================
  // 2. OZNAKE GRAFIKONA PREDNOSTI
  // ==============================

  const leadHighlightsPlugin = {
    id: "leadHighlights",

    beforeDatasetsDraw(chart) {
      const { ctx, chartArea, scales } = chart;

      if (!chartArea) return;

      const runs = [
        {
          run: longestRuns.A,
          background: "rgba(48, 48, 48, 0.09)",
        },
        {
          run: longestRuns.B,
          background: "rgba(168, 229, 45, 0.14)",
        },
      ];

      runs.forEach(({ run, background }) => {
        if (!run.points) return;

        const startX = scales.x.getPixelForValue(run.start);
        const endX = scales.x.getPixelForValue(run.end);

        const left = Math.max(chartArea.left, startX);
        const right = Math.min(chartArea.right, endX);

        ctx.save();
        ctx.fillStyle = background;

        ctx.fillRect(
          left,
          chartArea.top,
          Math.max(right - left, 5),
          chartArea.bottom - chartArea.top,
        );

        ctx.restore();
      });
    },

    afterDatasetsDraw(chart) {
      const { ctx, scales, chartArea } = chart;

      if (!chartArea) return;

      function drawPin(index, value, color, text) {
        const x = scales.x.getPixelForValue(index);
        const pointY = scales.y.getPixelForValue(value);

        const radius = 14;
        const placeBelow = pointY < chartArea.top + 55;
        const centerY = placeBelow ? pointY + 29 : pointY - 29;

        ctx.save();
        ctx.fillStyle = color;

        ctx.beginPath();
        ctx.arc(x, centerY, radius, 0, Math.PI * 2);
        ctx.fill();

        ctx.beginPath();

        if (placeBelow) {
          ctx.moveTo(x - 8, centerY - 9);
          ctx.lineTo(x, pointY);
          ctx.lineTo(x + 8, centerY - 9);
        } else {
          ctx.moveTo(x - 8, centerY + 9);
          ctx.lineTo(x, pointY);
          ctx.lineTo(x + 8, centerY + 9);
        }

        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = color === TEAM_B_COLOR ? "#172b43" : "#ffffff";

        ctx.font = "bold 12px Arial";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";

        ctx.fillText(text, x, centerY);
        ctx.restore();
      }

      function drawRunNumber(run, color) {
        if (!run.points) return;

        const startX = scales.x.getPixelForValue(run.start);
        const endX = scales.x.getPixelForValue(run.end);
        const centerX = (startX + endX) / 2;

        ctx.save();
        ctx.fillStyle = color;
        ctx.font = "bold 16px Arial";
        ctx.textAlign = "center";
        ctx.textBaseline = "top";

        ctx.fillText(String(run.points), centerX, chartArea.top + 12);

        ctx.restore();
      }

      if (maxLeadA.value > 0) {
        drawPin(
          maxLeadA.index,
          leadData[maxLeadA.index],
          TEAM_A_COLOR,
          `+${maxLeadA.value}`,
        );
      }

      if (maxLeadB.value > 0) {
        drawPin(
          maxLeadB.index,
          leadData[maxLeadB.index],
          TEAM_B_COLOR,
          `+${maxLeadB.value}`,
        );
      }

      drawRunNumber(longestRuns.A, TEAM_A_COLOR);
      drawRunNumber(longestRuns.B, TEAM_B_COLOR);
    },

    // ==============================
    // STATISTIČKE LABELE
    // ==============================

    afterDraw(chart) {
      const { ctx, chartArea } = chart;

      if (!chartArea) return;

      const items = [
        {
          color: TEAM_A_COLOR,
          title: `Najveća prednost: +${maxLeadA.value}`,

          score: maxLeadA.value > 0 ? [maxLeadA.scoreA, maxLeadA.scoreB] : null,

          fallback: "Nije ostvarena prednost",
        },

        {
          color: TEAM_B_COLOR,
          title: `Najveća prednost: +${maxLeadB.value}`,

          score: maxLeadB.value > 0 ? [maxLeadB.scoreA, maxLeadB.scoreB] : null,

          fallback: "Nije ostvarena prednost",
        },

        {
          color: TEAM_A_COLOR,
          title: `Najduži niz poena: ${longestRuns.A.points}`,

          scoreStart:
            longestRuns.A.points > 0
              ? [longestRuns.A.startScoreA, longestRuns.A.startScoreB]
              : null,

          scoreEnd:
            longestRuns.A.points > 0
              ? [longestRuns.A.endScoreA, longestRuns.A.endScoreB]
              : null,

          fallback: "Nema niza",
        },

        {
          color: TEAM_B_COLOR,
          title: `Najduži niz poena: ${longestRuns.B.points}`,

          scoreStart:
            longestRuns.B.points > 0
              ? [longestRuns.B.startScoreA, longestRuns.B.startScoreB]
              : null,

          scoreEnd:
            longestRuns.B.points > 0
              ? [longestRuns.B.endScoreA, longestRuns.B.endScoreB]
              : null,

          fallback: "Nema niza",
        },
      ];

      ctx.save();

      const columns = isMobile ? 1 : 2;
      const columnWidth = chartArea.width / columns;
      const rowHeight = isMobile ? 39 : 43;
      const startY = chartArea.bottom + 18;

      const dotRadius = 3.5;
      const textOffset = 17;
      const MIDNIGHT_BLUE = "#172b43";

      function drawScore(scoreA, scoreB, x, y) {
        ctx.save();

        ctx.font = `700 ${isMobile ? 13 : 16}px Arial`;
        ctx.textBaseline = "middle";
        ctx.textAlign = "left";

        const scoreText = `${scoreA} - ${scoreB}`;
        const textWidth = ctx.measureText(scoreText).width;

        const dotGap = 6;

        ctx.beginPath();
        ctx.arc(x + dotRadius, y, dotRadius, 0, Math.PI * 2);
        ctx.fillStyle = TEAM_A_COLOR;
        ctx.fill();

        const textX = x + dotRadius * 2 + dotGap;

        ctx.fillStyle = MIDNIGHT_BLUE;
        ctx.fillText(scoreText, textX, y);

        const secondDotX = textX + textWidth + dotGap + dotRadius;

        ctx.beginPath();
        ctx.arc(secondDotX, y, dotRadius, 0, Math.PI * 2);

        ctx.fillStyle = TEAM_B_COLOR;
        ctx.fill();

        ctx.restore();

        return secondDotX + dotRadius - x;
      }

      items.forEach((item, index) => {
        const column = isMobile ? 0 : index % 2;
        const row = isMobile ? index : Math.floor(index / 2);

        const x = chartArea.left + column * columnWidth;
        const y = startY + row * rowHeight;

        ctx.beginPath();

        ctx.arc(x + dotRadius, y + 7, dotRadius, 0, Math.PI * 2);

        ctx.fillStyle = item.color;
        ctx.fill();

        ctx.fillStyle = MIDNIGHT_BLUE;
        ctx.font = `700 ${isMobile ? 13 : 16}px Arial`;
        ctx.textAlign = "left";
        ctx.textBaseline = "top";

        ctx.fillText(
          item.title,
          x + textOffset,
          y,
          Math.max(columnWidth - textOffset - 8, 40),
        );

        const detailX = x + textOffset;
        const detailY = y + 25;

        if (item.score) {
          drawScore(item.score[0], item.score[1], detailX, detailY);
        } else if (item.scoreStart && item.scoreEnd) {
          const firstWidth = drawScore(
            item.scoreStart[0],
            item.scoreStart[1],
            detailX,
            detailY,
          );

          ctx.font = `700 ${isMobile ? 13 : 16}px Arial`;
          ctx.fillStyle = MIDNIGHT_BLUE;
          ctx.textAlign = "left";
          ctx.textBaseline = "middle";

          const arrowX = detailX + firstWidth + 5;

          ctx.fillText("→", arrowX, detailY);

          drawScore(item.scoreEnd[0], item.scoreEnd[1], arrowX + 15, detailY);
        } else {
          ctx.fillStyle = MIDNIGHT_BLUE;
          ctx.font = `700 ${isMobile ? 13 : 16}px Arial`;
          ctx.textAlign = "left";
          ctx.textBaseline = "middle";

          ctx.fillText(item.fallback, detailX, detailY);
        }
      });

      ctx.restore();
    },
  };

  // ==============================
  // 3. PRAĆENJE PREDNOSTI
  // ==============================

  if (!leadCanvas) return;

  leadChart = new Chart(leadCanvas, {
    type: "line",

    plugins: [leadHighlightsPlugin],

    data: {
      labels,

      datasets: [
        {
          label: "Prednost",
          data: leadData,

          borderWidth: 2.5,
          borderColor: TIE_COLOR,

          pointRadius: 2,
          pointHoverRadius: 4,
          pointBorderWidth: 0,

          pointBackgroundColor: leadData.map((value) => {
            if (value > 0) return TEAM_A_COLOR;
            if (value < 0) return TEAM_B_COLOR;
            return TIE_COLOR;
          }),

          pointBorderColor: leadData.map((value) => {
            if (value > 0) return TEAM_A_COLOR;
            if (value < 0) return TEAM_B_COLOR;
            return TIE_COLOR;
          }),

          tension: 0.2,
          fill: false,

          segment: {
            borderColor: (context) => {
              const start = context.p0.parsed.y;
              const end = context.p1.parsed.y;

              if ((start > 0 && end < 0) || (start < 0 && end > 0)) {
                return TIE_COLOR;
              }

              if (end > 0) return TEAM_A_COLOR;
              if (end < 0) return TEAM_B_COLOR;

              return TIE_COLOR;
            },
          },
        },
      ],
    },

    options: {
      responsive: true,
      maintainAspectRatio: false,

      layout: {
        padding: {
          top: 38,
          bottom: isMobile ? 185 : 105,
          left: 4,
          right: 4,
        },
      },

      interaction: {
        mode: "index",
        intersect: false,
      },

      plugins: {
        legend: {
          display: true,
          position: "top",

          labels: {
            usePointStyle: true,
            pointStyle: "circle",
            padding: isMobile ? 10 : 18,

            font: {
              size: isMobile ? 10 : 13,
              weight: "bold",
            },

            generateLabels: () => [
              {
                text: getTeamName(teamA),
                fillStyle: TEAM_A_COLOR,
                strokeStyle: TEAM_A_COLOR,
                pointStyle: "circle",
              },
              {
                text: getTeamName(teamB),
                fillStyle: TEAM_B_COLOR,
                strokeStyle: TEAM_B_COLOR,
                pointStyle: "circle",
              },
              {
                text: "Nerešeno",
                fillStyle: TIE_COLOR,
                strokeStyle: TIE_COLOR,
                pointStyle: "circle",
              },
            ],
          },
        },

        tooltip: {
          backgroundColor: "#172b43",
          titleColor: "#ffffff",
          bodyColor: "#ffffff",
          padding: 12,

          callbacks: {
            title: () => "Prednost u utakmici",

            label: (context) => {
              const value = context.parsed.y;

              if (value > 0) {
                return `${getTeamName(teamA)} vodi sa ${value} poena`;
              }

              if (value < 0) {
                return `${getTeamName(teamB)} vodi sa ${Math.abs(value)} poena`;
              }

              return "Rezultat je nerešen";
            },
          },
        },
      },

      scales: {
        x: {
          ticks: {
            display: false,
          },

          grid: {
            display: false,
          },
        },

        y: {
          title: {
            display: true,
            text: "Razlika u poenima",
          },

          ticks: {
            precision: 0,
          },

          grid: {
            color: (context) =>
              context.tick.value === 0 ? "#172b43" : "#e5eaf0",

            lineWidth: (context) => (context.tick.value === 0 ? 2 : 1),
          },
        },
      },
    },
  });
}

// ==============================
// FULL TEAMS TOTALS
// ==============================

function renderTotals(teams) {
  const container = document.getElementById("teamTotals");

  if (!container) return;

  container.innerHTML = "";

  const [A, B] = orderedTeams;

  if (!A || !B || !teams[A] || !teams[B]) return;

  const tA = getTeamTotals(teams[A]);
  const tB = getTeamTotals(teams[B]);

  const firstShotLabel = is3x3Game() ? "1 poen" : "2 poena";
  const secondShotLabel = is3x3Game() ? "2 poena" : "3 poena";

  function pct(made, att) {
    return percentageNumber(made, att);
  }

  function row(label, a, b, max) {
    const showPercent = label.includes("%");

    const valA = num(a);
    const valB = num(b);

    const MAX_BAR_WIDTH = 30;
    const maxVal = Math.max(valA, valB, 1);

    const widthA = (valA / maxVal) * MAX_BAR_WIDTH;
    const widthB = (valB / maxVal) * MAX_BAR_WIDTH;

    const classA = valA >= valB ? "bar-primary" : "bar-secondary";

    const classB = valB > valA ? "bar-primary" : "bar-secondary";

    return `
      <div class="stat-row">

        <div style="width:60px">
          ${valA}${showPercent ? "%" : ""}
        </div>

        <div class="bar-container">
          <div
            class="${classA}"
            style="width:${widthA}%"
          ></div>
        </div>

        <strong>${escapeHtml(label)}</strong>

        <div class="bar-container">
          <div
            class="${classB}"
            style="width:${widthB}%"
          ></div>
        </div>

        <div style="width:60px;text-align:right">
          ${valB}${showPercent ? "%" : ""}
        </div>

      </div>
    `;
  }

  container.innerHTML = `
    ${row("Poeni", tA.points, tB.points, 150)}

    ${row("Šut iz igre pokušaj", tA.fg_attempts, tB.fg_attempts, 120)}

    ${row("Šut iz igre pogodak", tA.fg_made, tB.fg_made, 80)}

    ${row(
      "Šut iz igre %",
      pct(tA.fg_made, tA.fg_attempts),
      pct(tB.fg_made, tB.fg_attempts),
      100,
    )}

    ${row(`${firstShotLabel} šut`, tA.two_attempts, tB.two_attempts, 80)}

    ${row(`${firstShotLabel} pogodak`, tA.two_made, tB.two_made, 50)}

    ${row(
      `${firstShotLabel} %`,
      pct(tA.two_made, tA.two_attempts),
      pct(tB.two_made, tB.two_attempts),
      100,
    )}

    ${row(`${secondShotLabel} šut`, tA.three_attempts, tB.three_attempts, 60)}

    ${row(`${secondShotLabel} pogodak`, tA.three_made, tB.three_made, 30)}

    ${row(
      `${secondShotLabel} %`,
      pct(tA.three_made, tA.three_attempts),
      pct(tB.three_made, tB.three_attempts),
      100,
    )}

    ${row("Slobodna bacanja pokušaj", tA.ft_attempts, tB.ft_attempts, 50)}

    ${row("Slobodna bacanja pogodak", tA.ft_made, tB.ft_made, 40)}

    ${row(
      "Slobodna bacanja %",
      pct(tA.ft_made, tA.ft_attempts),
      pct(tB.ft_made, tB.ft_attempts),
      100,
    )}

    ${row("Ofanzivni skok", tA.rebounds_off, tB.rebounds_off, 30)}

    ${row("Defanzivni skok", tA.rebounds_def, tB.rebounds_def, 40)}

    ${row(
      "Skok",
      tA.rebounds_off + tA.rebounds_def,
      tB.rebounds_off + tB.rebounds_def,
      70,
    )}

    ${row("Asistencije", tA.assists, tB.assists, 40)}

    ${row("Izgubljene lopte", tA.turnovers, tB.turnovers, 30)}

    ${row("Ukradene lopte", tA.steals, tB.steals, 25)}

    ${row("Blokade", tA.blocks, tB.blocks, 20)}
  `;
}

// ==============================
// NAJBOLJI IGRAČI PO KATEGORIJAMA
// ==============================

function renderCategoryLeaders(teams) {
  const container = document.getElementById("categoryLeaders");

  if (!container || !orderedTeams.length) return;

  if (container._leaderRotationIntervals) {
    container._leaderRotationIntervals.forEach(clearInterval);
  }

  container._leaderRotationIntervals = [];

  const [teamAName, teamBName] = orderedTeams;

  const teamA = teams[teamAName];
  const teamB = teams[teamBName];

  if (!teamA || !teamB) {
    container.innerHTML = "";
    return;
  }

  const categories = [
    {
      label: "POENI",
      getValue: (s) => s.points,
    },

    {
      label: "SKOKOVI",
      getValue: (s) => s.rebounds_off + s.rebounds_def,
    },

    {
      label: "ASISTENCIJE",
      getValue: (s) => s.assists,
    },

    {
      label: "UKRADENE LOPTE",
      getValue: (s) => s.steals,
    },

    {
      label: "BLOKADE",
      getValue: (s) => s.blocks,
    },
  ];

  // ==============================
  // NAJBOLJI IGRAČI EKIPE
  // ==============================

  function getBestPlayers(team, category) {
    const players = Object.entries(team.players || {});

    if (!players.length) return [];

    let bestValue = 0;
    let bestPlayers = [];

    players.forEach(([number, player]) => {
      const stats = getPlayerStats(player);
      const value = category.getValue(stats);

      if (value > bestValue) {
        bestValue = value;
        bestPlayers = [];
      }

      if (value > 0 && value === bestValue) {
        bestPlayers.push({
          ...player,
          number: player.number ?? number,
          value,
        });
      }
    });

    return bestPlayers;
  }

  // ==============================
  // PRIKAZ IGRAČA
  // ==============================

  function createLeaderPlayer(player) {
    if (!player) {
      return `
        <div class="leader-player empty">

          <img
            src="team_logo/default_player.png"
            class="leader-player-photo"
            alt="Nepoznat igrač"
          >

          <div class="leader-player-info">
            <span class="leader-player-name">-</span>
          </div>

        </div>
      `;
    }

    return `
      <div
        class="leader-player"
        onclick="window.location.href='playerProfile.html?id=${encodeURIComponent(player.playerId ?? "")}'"
      >

        <img
          src="${escapeHtml(getPlayerPhoto(player))}"
          class="leader-player-photo"
          onerror="this.onerror=null;this.src='team_logo/default_player.png';"
          alt="${escapeHtml(player.name || "Igrač")}"
        >

        <div class="leader-player-info">

          <span class="leader-player-name">
            ${escapeHtml(player.name || "Nepoznat igrač")}
          </span>

          <span class="leader-player-number">
            #${escapeHtml(player.number)}
          </span>

        </div>

      </div>
    `;
  }

  // ==============================
  // HEADER KATEGORIJA
  // ==============================

  function createTeamHeader(team, teamName) {
    const logo = getTeamLogo(teamName);

    return `
      <div
        class="leader-team"
        onclick="window.location.href='teamProfile.html?id=${encodeURIComponent(teamName)}'"
      >

        <img
          src="team_logo/${escapeHtml(logo)}"
          class="leader-team-logo"
          onerror="this.onerror=null;this.src='team_logo/default.png';"
          alt="${escapeHtml(getTeamName(teamName))}"
        >

        <span class="leader-team-name">
          ${escapeHtml(getTeamName(teamName))}
        </span>

      </div>
    `;
  }

  let html = `
    <div class="category-leaders-card">

      <div class="category-leaders-header">

        ${createTeamHeader(teamA, teamAName)}

        <div class="category-leaders-title">
          NAJBOLJI IGRAČI
        </div>

        ${createTeamHeader(teamB, teamBName)}

      </div>

      <div class="category-leaders-list">
  `;

  const rotationGroups = [];

  categories.forEach((category, index) => {
    const playersA = getBestPlayers(teamA, category);
    const playersB = getBestPlayers(teamB, category);

    const playerA = playersA[0] || null;
    const playerB = playersB[0] || null;

    const valueA = playerA ? playerA.value : 0;
    const valueB = playerB ? playerB.value : 0;

    const winnerA = valueA >= valueB && valueA > 0;
    const winnerB = valueB >= valueA && valueB > 0;

    if (playersA.length > 1) {
      rotationGroups.push({
        key: `leader-${index}-left`,
        players: playersA,
      });
    }

    if (playersB.length > 1) {
      rotationGroups.push({
        key: `leader-${index}-right`,
        players: playersB,
      });
    }

    html += `
      <div class="category-leader-row">

        <div
          class="category-leader-side left"
          data-rotation-key="leader-${index}-left"
        >
          ${createLeaderPlayer(playerA)}
        </div>

        <div class="category-leader-center">

          <div class="category-leader-scores">

            <div class="category-leader-score ${winnerA ? "winner" : ""}">
              ${valueA}
            </div>

            <div class="category-leader-score ${winnerB ? "winner" : ""}">
              ${valueB}
            </div>

          </div>

          <div class="category-leader-label">
            ${category.label}
          </div>

        </div>

        <div
          class="category-leader-side right"
          data-rotation-key="leader-${index}-right"
        >
          ${createLeaderPlayer(playerB)}
        </div>

      </div>
    `;
  });

  html += `
      </div>
    </div>
  `;

  container.innerHTML = html;

  // ==============================
  // ROTACIJA IZJEDNAČENIH IGRAČA
  // ==============================

  rotationGroups.forEach((group) => {
    const side = container.querySelector(`[data-rotation-key="${group.key}"]`);

    if (!side) return;

    let currentIndex = 0;

    const interval = setInterval(() => {
      currentIndex = (currentIndex + 1) % group.players.length;

      side.innerHTML = createLeaderPlayer(group.players[currentIndex]);
    }, 3000);

    container._leaderRotationIntervals.push(interval);
  });
}

// ==============================
// NAVIGACIJA IZMEĐU TABOVA
// ==============================

const btnT = document.getElementById("btnTotals");
const btnP = document.getElementById("btnPlayers");
const btnTimeline = document.getElementById("btnTimeline");
const btnCharts = document.getElementById("btnCharts");

function setTab(tab) {
  const buttons = [btnT, btnP, btnTimeline, btnCharts];

  buttons.forEach((button) => {
    button?.classList.remove("active");
  });

  const categoryLeaders = document.getElementById("categoryLeaders");

  const teamTotals = document.getElementById("teamTotals");

  const statsContainer = document.getElementById("statsContainer");

  const timelineContainer = document.getElementById("timelineContainer");

  const chartsContainer = document.getElementById("chartsContainer");

  if (categoryLeaders) categoryLeaders.style.display = "none";
  if (teamTotals) teamTotals.style.display = "none";
  if (statsContainer) statsContainer.style.display = "none";
  if (timelineContainer) timelineContainer.style.display = "none";
  if (chartsContainer) chartsContainer.style.display = "none";

  if (tab === "totals") {
    btnT?.classList.add("active");

    if (categoryLeaders) {
      categoryLeaders.style.display = "block";
    }

    if (teamTotals) {
      teamTotals.style.display = "block";
    }
  }

  if (tab === "players") {
    btnP?.classList.add("active");

    if (statsContainer) {
      statsContainer.style.display = "block";
    }
  }

  if (tab === "timeline") {
    btnTimeline?.classList.add("active");

    if (timelineContainer) {
      timelineContainer.style.display = "block";
    }
  }

  if (tab === "charts") {
    btnCharts?.classList.add("active");

    if (chartsContainer) {
      chartsContainer.style.display = "flex";
    }

    requestAnimationFrame(() => {
      scoreChart?.resize();
      leadChart?.resize();
    });
  }
}

if (btnT) {
  btnT.onclick = () => setTab("totals");
}

if (btnP) {
  btnP.onclick = () => setTab("players");
}

if (btnTimeline) {
  btnTimeline.onclick = () => setTab("timeline");
}

if (btnCharts) {
  btnCharts.onclick = () => setTab("charts");
}

// ==============================
// RESIZE
// ==============================

window.addEventListener("resize", () => {
  scoreChart?.resize();
  leadChart?.resize();
});
