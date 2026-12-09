(function () {
  const data = window.leagueData;
  const aliases = window.driverAliases || {};
  const races = [...data.races].sort((a, b) => a.round - b.round);
  const columns = races.flatMap((race) => (race.events || []).map((event) => ({ race, event, key: `${race.round}-${event.type}` })));
  const allDrivers = new Map();

  (data.drivers || []).forEach((driver) => {
    const name = canonicalName(driver.driver);
    allDrivers.set(name, { driver: name, team: driver.team, results: [] });
  });

  columns.forEach((column) => {
    column.event.results.forEach((result) => {
      const name = canonicalName(result.driver);
      if (!allDrivers.has(name)) allDrivers.set(name, { driver: name, team: result.team || "", results: [] });
      const driver = allDrivers.get(name);
      driver.team = result.team || driver.team;
      driver.results.push({ ...result, points: numericPoints(result.points), position: inferPosition(result, column.event.type), race: column.race, type: column.event.type, key: column.key });
    });
  });

  const drivers = [...allDrivers.values()].map((driver) => {
    const points = driver.results.reduce((sum, result) => sum + result.points, 0);
    const finishes = driver.results.filter((result) => result.status === "finished" && result.position);
    const raceFinishes = finishes.filter((result) => result.type === "R");
    const sessionStats = {
      R: summarizeSession(driver.results, "R"),
      SR: summarizeSession(driver.results, "SR")
    };
    const wins = raceFinishes.filter((result) => result.position === 1).length;
    const podiums = raceFinishes.filter((result) => result.position <= 3).length;
    const bestFinish = raceFinishes.length ? Math.min(...raceFinishes.map((result) => result.position)) : null;
    const averageFinish = raceFinishes.length ? raceFinishes.reduce((sum, result) => sum + result.position, 0) / raceFinishes.length : null;
    return { ...driver, points, wins, podiums, dnfs: driver.results.filter((result) => result.status === "DNF").length, starts: raceFinishes.length, bestFinish, averageFinish, sessionStats };
  }).sort((a, b) => b.points - a.points || b.wins - a.wins || (a.bestFinish || 99) - (b.bestFinish || 99) || a.driver.localeCompare(b.driver));

  const rankByDriver = new Map(drivers.map((driver, index) => [driver.driver, index + 1]));
  const head = document.querySelector("#standings-head");
  const body = document.querySelector("#standings-body");
  const modal = document.querySelector("#driver-modal");
  const statsTabs = [...document.querySelectorAll("#stats-tabs [data-session-type]")];
  let activeSessionType = "R";
  let activeDriver = null;

  head.innerHTML = `<tr>
    <th scope="col" rowspan="2">Pos</th><th scope="col" rowspan="2" class="driver-head">Driver</th><th scope="col" rowspan="2" class="points-head">Points</th><th class="standings-spacer" rowspan="2" aria-hidden="true"></th>
    ${races.map((race) => `<th scope="col" colspan="${race.events.length}" class="race-group" title="${escapeHtml(race.name)} · ${escapeHtml(race.circuit)}"><img class="flag" src="assets/flags/${race.country}.svg" alt="${escapeHtml(race.countryName)}" /></th>`).join("")}
  </tr><tr>${columns.map((column) => `<th scope="col" class="event-head" title="${escapeHtml(column.race.name)} ${column.event.type}">${column.event.type}</th>`).join("")}</tr>`;

  body.innerHTML = drivers.map((driver) => `<tr>
    <td class="rank">${rankByDriver.get(driver.driver)}</td>
    <td class="driver-cell"><button class="driver-button" type="button" data-driver="${escapeHtml(driver.driver)}"><span class="driver-name">${escapeHtml(driver.driver)}</span><span class="driver-team">${escapeHtml(driver.team)}</span></button></td>
    <td class="points">${driver.points}</td><td class="standings-spacer" aria-hidden="true"></td>
    ${columns.map((column) => renderResultCell(driver, column)).join("")}
  </tr>`).join("");

  document.querySelector("#leader-name").textContent = drivers[0]?.driver || "—";
  document.querySelector("#leader-points").textContent = drivers[0] ? `${drivers[0].points} points` : "— points";
  document.querySelector("#round-count").textContent = races.length;
  document.querySelector("#driver-count").textContent = drivers.length;
  document.querySelector("#updated-note").textContent = data.lastUpdated ? `Last updated · ${data.lastUpdated}` : "";

  document.querySelectorAll("[data-driver]").forEach((button) => button.addEventListener("click", () => openModal(button.dataset.driver)));
  statsTabs.forEach((tab) => tab.addEventListener("click", () => {
    activeSessionType = tab.dataset.sessionType;
    updateStatsTabState();
    if (activeDriver) renderModalStats(activeDriver, activeSessionType);
  }));
  document.querySelector("#modal-close").addEventListener("click", closeModal);
  modal.addEventListener("click", (event) => { if (event.target === modal) closeModal(); });
  document.addEventListener("keydown", (event) => { if (event.key === "Escape" && !modal.hidden) closeModal(); });

  function numericPoints(value) {
    const points = Number(value);
    return Number.isFinite(points) ? points : 0;
  }

  function summarizeSession(results, type) {
    const sessionResults = results.filter((result) => result.type === type);
    const finishes = sessionResults.filter((result) => result.status === "finished" && result.position);
    return {
      points: sessionResults.reduce((sum, result) => sum + result.points, 0),
      wins: finishes.filter((result) => result.position === 1).length,
      podiums: finishes.filter((result) => result.position <= 3).length,
      bestFinish: finishes.length ? Math.min(...finishes.map((result) => result.position)) : null,
      starts: sessionResults.filter((result) => result.status !== "DNS").length,
      dnfs: sessionResults.filter((result) => result.status === "DNF").length,
      averageFinish: finishes.length ? finishes.reduce((sum, result) => sum + result.position, 0) / finishes.length : null
    };
  }

  function canonicalName(name) {
    return aliases[name] || name;
  }

  function inferPosition(result, type) {
    if (Number.isInteger(result.position)) return result.position;
    if (result.status && result.status !== "finished") return null;
    const place = (data.scoring[type] || []).indexOf(numericPoints(result.points));
    return place >= 0 ? place + 1 : null;
  }

  function findResult(driver, column) {
    return driver.results.find((result) => result.key === column.key);
  }

  function renderResultCell(driver, column) {
    const result = findResult(driver, column);
    if (!result) {
      const pending = column.event.placeholder && !(column.event.results || []).length;
      return `<td class="race-cell status" title="${pending ? "Result pending" : "Did not start"}">${pending ? "—" : "DNS"}</td>`;
    }
    if (result.status !== "finished") {
      if (result.position && result.points > 0) {
        return `<td class="race-cell status" title="${escapeHtml(column.race.name)} ${column.event.type}: classified P${result.position} (${escapeHtml(result.status)})">${result.position}</td>`;
      }
      return `<td class="race-cell status" title="Did not finish">${result.status}</td>`;
    }
    const medal = result.position && result.position <= 3 ? ["gold", "silver", "bronze"][result.position - 1] : "";
    const label = result.position ? result.position : "—";
    return `<td class="race-cell ${medal}" title="${escapeHtml(column.race.name)} ${column.event.type}: P${label}">${label}</td>`;
  }

  function openModal(name) {
    const driver = allDrivers.get(name);
    if (!driver) return;
    const computed = drivers.find((item) => item.driver === name);
    activeDriver = computed;
    activeSessionType = "R";
    document.querySelector("#modal-driver-name").textContent = driver.driver;
    document.querySelector("#modal-driver-team").textContent = driver.team;
    updateStatsTabState();
    renderModalStats(computed, activeSessionType);
    document.querySelector("#modal-results").innerHTML = columns.map((column) => {
      const result = findResult(driver, column);
      const medal = result?.position && result.position <= 3 ? ["gold", "silver", "bronze"][result.position - 1] : "";
      const pending = column.event.placeholder && !(column.event.results || []).length;
      const label = !result ? (pending ? "—" : "DNS") : result.status !== "finished" ? result.status : result.position ? `P${result.position}` : "—";
      return `<span class="result-chip ${medal}"><img class="chip-flag" src="assets/flags/${column.race.country}.svg" alt="${escapeHtml(column.race.countryName)}" /><strong>R${column.race.round} ${column.event.type}</strong> ${label}</span>`;
    }).join("");
    drawChart(driver);
    modal.hidden = false;
    document.body.style.overflow = "hidden";
    document.querySelector("#modal-close").focus();
  }

  function updateStatsTabState() {
    statsTabs.forEach((tab) => {
      const selected = tab.dataset.sessionType === activeSessionType;
      tab.setAttribute("aria-selected", String(selected));
    });
    document.querySelector("#modal-stats").setAttribute("aria-labelledby", `${activeSessionType === "R" ? "race" : "sprint"}-stats-tab`);
  }

  function renderModalStats(computed, type) {
    const stats = computed.sessionStats[type];
    document.querySelector("#modal-stats").innerHTML = [
      ["Points", stats.points], ["Wins", stats.wins], ["Podiums", stats.podiums], ["Best finish", stats.bestFinish ? `P${stats.bestFinish}` : "—"],
      ["Starts", stats.starts], ["DNFs", stats.dnfs], ["Avg finish", stats.averageFinish ? stats.averageFinish.toFixed(1) : "—"], ["Championship", `P${rankByDriver.get(computed.driver)}`]
    ].map(([label, value]) => `<div class="driver-stat"><span class="driver-stat-label">${label}</span><strong class="driver-stat-value">${value}</strong></div>`).join("");
  }

  function closeModal() { modal.hidden = true; document.body.style.overflow = ""; }

  function drawChart(driver) {
    const raceColumns = columns;
    const width = 600, height = 178, pad = { top: 20, right: 24, bottom: 29, left: 30 };
    const raceResults = raceColumns.map((column) => ({ column, result: findResult(driver, column) })).filter((item) => item.result?.position);
    const maxPosition = Math.max(10, ...raceResults.map((item) => item.result.position));
    const xFor = (index) => pad.left + (raceColumns.length === 1 ? (width - pad.left - pad.right) / 2 : index * (width - pad.left - pad.right) / (raceColumns.length - 1));
    const yFor = (position) => pad.top + (position - 1) * (height - pad.top - pad.bottom) / (maxPosition - 1);
    const yTicks = [1, Math.ceil(maxPosition / 2), maxPosition].filter((value, index, array) => array.indexOf(value) === index);
    const grid = yTicks.map((value) => `<line x1="${pad.left}" x2="${width - pad.right}" y1="${yFor(value)}" y2="${yFor(value)}" stroke="#303039"/><text x="4" y="${yFor(value) + 4}" fill="#6c6d76" font-size="10">P${value}</text>`).join("");
    const labels = raceColumns.map((column, index) => {
      const x = xFor(index);
      const flag = `assets/flags/${column.race.country}.svg`;
      const session = `${column.race.name} ${column.event.type}`;
      return `<image href="${escapeHtml(flag)}" x="${x - 8}" y="${height - 29}" width="16" height="11" preserveAspectRatio="xMidYMid slice" role="img" aria-label="${escapeHtml(session)}"><title>${escapeHtml(session)}</title></image><text x="${x}" y="${height - 7}" text-anchor="middle" fill="#6c6d76" font-size="10">${column.event.type}</text>`;
    }).join("");
    const path = raceResults.map((item, index) => `${index ? "L" : "M"}${xFor(raceColumns.indexOf(item.column))},${yFor(item.result.position)}`).join(" ");
    const dots = raceResults.map((item) => `<circle cx="${xFor(raceColumns.indexOf(item.column))}" cy="${yFor(item.result.position)}" r="5" fill="#e10600" stroke="#15151a" stroke-width="3"><title>${escapeHtml(item.column.race.name)}: P${item.result.position}</title></circle>`).join("");
    document.querySelector("#position-chart").innerHTML = `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeHtml(driver.driver)} race finishing positions">${grid}${path ? `<path d="${path}" fill="none" stroke="#e10600" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>` : ""}${dots}${labels}</svg>`;
  }

  function escapeHtml(value) { return String(value).replace(/[&<>'"]/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" }[character])); }
})();
